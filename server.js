#!/usr/bin/env node
/**
 * Browser Control API
 * Local Playwright-based browser automation for OpenClaw
 */

const express = require('express');
const { chromium } = require('playwright');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(cors({ origin: '*' }));

// Serve static files (screenshots)
app.use('/screenshots', express.static(path.join(__dirname, 'screenshots')));

let browser = null;
let page = null;
let currentContext = null;

// Ensure screenshots directory exists
const screenshotsDir = path.join(__dirname, 'screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    browser: browser ? 'running' : 'stopped',
    page: page ? 'active' : 'none',
    timestamp: Date.now()
  });
});

// Launch browser
app.post('/launch', async (req, res) => {
  try {
    if (browser) {
      return res.json({ status: 'already-running', message: 'Browser already active' });
    }
    
    const { headless = true, viewport = { width: 1280, height: 720 } } = req.body || {};
    
    browser = await chromium.launch({ headless });
    currentContext = await browser.newContext({ viewport });
    page = await currentContext.newPage();
    
    console.log(`[Browser] Launched (${headless ? 'headless' : 'headed'})`);
    res.json({ status: 'launched', headless, viewport });
  } catch (error) {
    console.error('[Browser] Launch error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Navigate to URL
app.post('/navigate', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched. POST /launch first.' });
    }
    
    const { url, waitUntil = 'networkidle' } = req.body;
    if (!url) {
      return res.status(400).json({ error: 'URL required' });
    }
    
    console.log(`[Browser] Navigating to: ${url}`);
    await page.goto(url, { waitUntil, timeout: 30000 });
    
    const title = await page.title().catch(() => 'No title');
    const currentUrl = page.url();
    const html = await page.content();
    
    // Extract text content (simplified)
    const text = await page.evaluate(() => {
      return document.body.innerText.substring(0, 5000);
    }).catch(() => '');
    
    res.json({
      url: currentUrl,
      title,
      html: html.substring(0, 10000), // Truncate for response
      text: text.substring(0, 5000),
      status: 'loaded'
    });
  } catch (error) {
    console.error('[Browser] Navigate error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Take screenshot
app.post('/screenshot', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched' });
    }
    
    const { fullPage = true, selector, filename } = req.body || {};
    const timestamp = Date.now();
    const screenshotName = filename || `screenshot-${timestamp}.png`;
    const screenshotPath = path.join(screenshotsDir, screenshotName);
    
    let buffer;
    if (selector) {
      const element = await page.locator(selector).first();
      buffer = await element.screenshot({ path: screenshotPath });
    } else {
      buffer = await page.screenshot({ fullPage, path: screenshotPath });
    }
    
    const base64 = fs.readFileSync(screenshotPath).toString('base64');
    
    console.log(`[Browser] Screenshot saved: ${screenshotName}`);
    res.json({
      screenshot: base64,
      filename: screenshotName,
      path: `/screenshots/${screenshotName}`,
      fullPage,
      selector: selector || null
    });
  } catch (error) {
    console.error('[Browser] Screenshot error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Click element
app.post('/click', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched' });
    }
    
    const { selector, text, xpath } = req.body;
    
    let locator;
    if (selector) {
      locator = page.locator(selector).first();
    } else if (text) {
      locator = page.getByText(text).first();
    } else if (xpath) {
      locator = page.locator(`xpath=${xpath}`).first();
    } else {
      return res.status(400).json({ error: 'selector, text, or xpath required' });
    }
    
    await locator.click({ timeout: 5000 });
    await page.waitForTimeout(500); // Small delay for navigation/render
    
    console.log(`[Browser] Clicked: ${selector || text || xpath}`);
    res.json({ clicked: selector || text || xpath, url: page.url() });
  } catch (error) {
    console.error('[Browser] Click error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Type text
app.post('/type', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched' });
    }
    
    const { selector, text, clear = true } = req.body;
    if (!selector || !text) {
      return res.status(400).json({ error: 'selector and text required' });
    }
    
    if (clear) {
      await page.locator(selector).first().fill(text);
    } else {
      await page.locator(selector).first().pressSequentially(text);
    }
    
    console.log(`[Browser] Typed into: ${selector}`);
    res.json({ selector, text, clear });
  } catch (error) {
    console.error('[Browser] Type error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Get page info
app.get('/info', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched' });
    }
    
    const title = await page.title().catch(() => 'No title');
    const url = page.url();
    
    // Get clickable elements
    const elements = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button, a, input[type="submit"], [role="button"]'));
      return buttons.slice(0, 20).map((el, i) => ({
        index: i,
        tag: el.tagName.toLowerCase(),
        text: el.innerText?.substring(0, 50) || el.value || '',
        href: el.href || null,
        id: el.id || null,
        class: el.className?.substring(0, 50) || ''
      }));
    });
    
    res.json({ title, url, clickableElements: elements });
  } catch (error) {
    console.error('[Browser] Info error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Evaluate JavaScript
app.post('/eval', async (req, res) => {
  try {
    if (!page) {
      return res.status(400).json({ error: 'Browser not launched' });
    }
    
    const { script } = req.body;
    if (!script) {
      return res.status(400).json({ error: 'script required' });
    }
    
    const result = await page.evaluate(new Function(script));
    res.json({ result });
  } catch (error) {
    console.error('[Browser] Eval error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Close browser
app.post('/close', async (req, res) => {
  try {
    if (browser) {
      await browser.close();
      browser = null;
      page = null;
      currentContext = null;
      console.log('[Browser] Closed');
    }
    res.json({ status: 'closed' });
  } catch (error) {
    console.error('[Browser] Close error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// List screenshots
app.get('/screenshots', (req, res) => {
  const files = fs.readdirSync(screenshotsDir)
    .filter(f => f.endsWith('.png'))
    .map(f => ({
      filename: f,
      path: `/screenshots/${f}`,
      url: `http://localhost:${PORT}/screenshots/${f}`
    }));
  res.json({ screenshots: files });
});

const PORT = process.env.BROWSER_PORT || 9876;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`🐉 Browser Control API running on http://127.0.0.1:${PORT}`);
  console.log(`   POST /launch    - Start browser`);
  console.log(`   POST /navigate  - Go to URL`);
  console.log(`   POST /click     - Click element`);
  console.log(`   POST /type      - Type text`);
  console.log(`   POST /screenshot - Capture page`);
  console.log(`   GET  /info      - Page details`);
  console.log(`   POST /close     - Shutdown browser`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  if (browser) await browser.close();
  process.exit(0);
});
