#!/usr/bin/env node
/**
 * Browser Control API v2 - Robust + Async Jobs
 */

const express = require('express');
const { chromium } = require('playwright');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

// Wallet support
const { WalletProvider } = require('./wallet-provider');
let walletProvider = null;

// Load wallet from Moltlaunch config
const walletPath = path.join(process.env.HOME || '/root', '.moltlaunch/wallet.json');
if (fs.existsSync(walletPath)) {
  try {
    const walletData = JSON.parse(fs.readFileSync(walletPath, 'utf8'));
    walletProvider = new WalletProvider(walletData.privateKey, walletData.address);
    console.log(`[Wallet] Loaded: ${walletData.address}`);
  } catch (e) {
    console.error('[Wallet] Failed to load:', e.message);
  }
}

const app = express();
app.use(express.json({ limit: '50mb' }));

// CORS - restricted to localhost only for security
app.use(cors({ 
  origin: function(origin, callback) {
    // Allow requests with no origin (mobile apps, curl, etc)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = ['http://localhost', 'https://localhost', 
      'http://127.0.0.1', 'https://127.0.0.1'];
    
    if (allowedOrigins.includes(origin) || origin.startsWith('http://localhost:')) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  }
}));

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Audit logging
const auditLog = [];
const MAX_AUDIT_LOG = 1000;

function logAudit(req, res, startTime) {
  const log = {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.path,
    ip: req.ip || 'unknown',
    statusCode: res.statusCode,
    durationMs: Date.now() - startTime,
    userAgent: req.get('User-Agent') || 'unknown'
  };
  
  auditLog.unshift(log);
  if (auditLog.length > MAX_AUDIT_LOG) {
    auditLog.pop();
  }
  
  console.log(`[Audit] ${log.method} ${log.path} ${log.statusCode} ${log.durationMs}ms`);
}

app.use((req, res, next) => {
  const startTime = Date.now();
  res.on('finish', () => logAudit(req, res, startTime));
  next();
});

// Rate limiting for sensitive endpoints
const rateLimits = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute
const RATE_LIMIT_MAX = 30; // requests per window

function checkRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW;
  
  const requests = rateLimits.get(ip) || [];
  const recentRequests = requests.filter(t => t > windowStart);
  
  if (recentRequests.length >= RATE_LIMIT_MAX) {
    return false;
  }
  
  recentRequests.push(now);
  rateLimits.set(ip, recentRequests);
  
  // Cleanup old entries periodically
  if (Math.random() < 0.01) {
    for (const [key, times] of rateLimits.entries()) {
      if (times[times.length - 1] < windowStart) {
        rateLimits.delete(key);
      }
    }
  }
  
  return true;
}

app.use((req, res, next) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(ip)) {
    console.warn(`[Security] Rate limit exceeded for ${ip}`);
    return res.status(429).json({ error: 'Rate limit exceeded' });
  }
  next();
});

// Job queue for long operations
const jobs = new Map();
let jobId = 0;

let browser = null;
let page = null;
const screenshotsDir = path.join(__dirname, 'screenshots');
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });

// Screenshot cleanup configuration
const SCREENSHOT_MAX_AGE_HOURS = 24; // Delete screenshots older than 24 hours
const SCREENSHOT_MAX_COUNT = 50; // Or keep only last 50 screenshots

// Cleanup old screenshots
function cleanupScreenshots() {
  try {
    const files = fs.readdirSync(screenshotsDir)
      .filter(f => f.endsWith('.png'))
      .map(f => {
        const filepath = path.join(screenshotsDir, f);
        const stats = fs.statSync(filepath);
        return { name: f, path: filepath, mtime: stats.mtime, age: (Date.now() - stats.mtime.getTime()) / 1000 / 60 / 60 };
      })
      .sort((a, b) => b.mtime - a.mtime); // Newest first

    // Delete old screenshots by age
    let deleted = 0;
    files.forEach(file => {
      if (file.age > SCREENSHOT_MAX_AGE_HOURS) {
        fs.unlinkSync(file.path);
        deleted++;
      }
    });

    // Or enforce max count (keep most recent)
    if (files.length > SCREENSHOT_MAX_COUNT) {
      files.slice(SCREENSHOT_MAX_COUNT).forEach(file => {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
          deleted++;
        }
      });
    }

    if (deleted > 0) {
      console.log(`[Cleanup] Deleted ${deleted} old screenshot(s)`);
    }
  } catch (error) {
    console.error('[Cleanup] Error:', error.message);
  }
}

// Run cleanup every hour
setInterval(cleanupScreenshots, 60 * 60 * 1000);
// Also run on startup
cleanupScreenshots();

// Create async job
function createJob(type, promise) {
  const id = ++jobId;
  jobs.set(id, { id, type, status: 'running', result: null, error: null, started: Date.now() });
  
  promise
    .then(result => jobs.set(id, { ...jobs.get(id), status: 'complete', result, ended: Date.now() }))
    .catch(error => jobs.set(id, { ...jobs.get(id), status: 'error', error: error.message, ended: Date.now() }));
  
  return id;
}

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', browser: !!browser, page: !!page, jobs: jobs.size });
});

// Launch browser (sync — fast)
app.post('/launch', async (req, res) => {
  try {
    if (browser) return res.json({ status: 'already-running' });
    
    const { headless = true, viewport = { width: 1280, height: 720 } } = req.body || {};
    browser = await chromium.launch({ headless });
    const context = await browser.newContext({ viewport });
    page = await context.newPage();
    
    // Set default timeout
    page.setDefaultTimeout(30000);
    
    res.json({ status: 'launched', headless, viewport });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Navigate (async job — can take 10-30s)
app.post('/navigate', (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  
  const { url, waitUntil = 'networkidle', timeout = 30000 } = req.body;
  if (!url) return res.status(400).json({ error: 'URL required' });
  
  const id = createJob('navigate', (async () => {
    await page.goto(url, { waitUntil, timeout });
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2000); // Let React hydrate
    
    return {
      url: page.url(),
      title: await page.title().catch(() => ''),
      text: await page.evaluate(() => document.body.innerText.substring(0, 5000))
    };
  })());
  
  res.json({ jobId: id, status: 'started', check: `GET /job/${id}` });
});

// Get job status
app.get('/job/:id', (req, res) => {
  const job = jobs.get(parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// Wait for element (critical for SPAs)
app.post('/wait-for', async (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  
  const { selector, text, timeout = 10000 } = req.body;
  try {
    if (selector) {
      await page.waitForSelector(selector, { timeout });
    } else if (text) {
      await page.getByText(text).first().waitFor({ timeout });
    }
    res.json({ found: selector || text });
  } catch (error) {
    res.status(404).json({ error: 'Element not found', message: error.message });
  }
});

// Screenshot (async)
app.post('/screenshot', (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  
  const { fullPage = true, filename } = req.body || {};
  const screenshotName = filename || `screenshot-${Date.now()}.png`;
  const screenshotPath = path.join(screenshotsDir, screenshotName);
  
  const id = createJob('screenshot', (async () => {
    await page.screenshot({ fullPage, path: screenshotPath });
    const base64 = fs.readFileSync(screenshotPath).toString('base64');
    return { filename: screenshotName, base64, size: base64.length };
  })());
  
  res.json({ jobId: id, filename: screenshotName });
});

// Click with retry
app.post('/click', async (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  
  const { selector, text, waitForNavigation = false } = req.body;
  
  try {
    let locator;
    if (selector) locator = page.locator(selector).first();
    else if (text) locator = page.getByText(text).first();
    else return res.status(400).json({ error: 'selector or text required' });
    
    await locator.waitFor({ timeout: 10000 });
    
    if (waitForNavigation) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle' }),
        locator.click()
      ]);
    } else {
      await locator.click();
      await page.waitForTimeout(500);
    }
    
    res.json({ clicked: selector || text, url: page.url() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get page info with retry
app.get('/info', async (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  
  try {
    const title = await page.title().catch(() => 'No title');
    const url = page.url();
    
    // Retry eval if page is still loading
    let text = '';
    let elements = [];
    
    for (let i = 0; i < 3; i++) {
      try {
        text = await page.evaluate(() => document.body?.innerText?.substring(0, 2000) || '');
        elements = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('button, a, input, [role="button"]'))
            .slice(0, 10)
            .map(el => ({
              tag: el.tagName.toLowerCase(),
              text: el.innerText?.substring(0, 30) || '',
              id: el.id || '',
              class: el.className?.substring(0, 30) || ''
            }));
        });
        break;
      } catch (e) {
        await page.waitForTimeout(1000);
      }
    }
    
    res.json({ title, url, text: text.substring(0, 1000), elements });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Close browser
app.post('/close', async (req, res) => {
  if (browser) {
    await browser.close();
    browser = null;
    page = null;
  }
  res.json({ status: 'closed' });
});

// WALLET ENDPOINTS

// Inject wallet provider into current page
app.post('/wallet/connect', async (req, res) => {
  if (!page) return res.status(400).json({ error: 'Launch browser first' });
  if (!walletProvider) return res.status(500).json({ error: 'No wallet configured' });
  
  try {
    const script = walletProvider.getInjectScript();
    await page.evaluate(script);
    
    // Wait a moment for injection to complete
    await page.waitForTimeout(500);
    
    // Verify injection worked
    const hasEthereum = await page.evaluate(() => !!window.ethereum);
    
    res.json({ 
      connected: hasEthereum, 
      address: walletProvider.address,
      chainId: walletProvider.chainId,
      message: hasEthereum ? 'Wallet injected successfully' : 'Injection failed'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get wallet status
app.get('/wallet/status', (req, res) => {
  if (!walletProvider) {
    return res.json({ configured: false });
  }
  res.json({
    configured: true,
    address: walletProvider.address,
    chainId: walletProvider.chainId,
    autoApprove: walletProvider.autoApprove
  });
});

// Sign a message (server-side)
app.post('/wallet/sign', async (req, res) => {
  if (!walletProvider) return res.status(500).json({ error: 'No wallet configured' });
  
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });
  
  try {
    const signature = await walletProvider.signMessage(message);
    res.json({ signature, address: walletProvider.address });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// AUDIT ENDPOINTS

// Get audit log (last 100 entries)
app.get('/audit', (req, res) => {
  res.json(auditLog.slice(0, 100));
});

// Metrics for monitoring
app.get('/metrics', (req, res) => {
  res.json({
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    jobs: {
      active: Array.from(jobs.values()).filter(j => j.status === 'running').length,
      total: jobs.size
    },
    screenshots: fs.readdirSync(screenshotsDir).filter(f => f.endsWith('.png')).length,
    wallet: walletProvider ? { configured: true, address: walletProvider.address } : { configured: false }
  });
});

const PORT = process.env.BROWSER_PORT || 9876;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`🐉 Browser API v2 on http://127.0.0.1:${PORT}`);
  console.log(`   Secure defaults, audit logging, rate limiting enabled`);
  console.log(`   POST /navigate  → Returns jobId, poll GET /job/:id`);
  console.log(`   POST /wait-for  → Wait for SPA hydration`);
  console.log(`   POST /click     → With auto-retry`);
  console.log(`   POST /wallet    → EIP-1193 injection`);
  console.log(`   GET  /metrics   → Service metrics`);
});

// Keep alive
setInterval(() => {}, 60000);
