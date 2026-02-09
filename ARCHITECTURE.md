# Browser API Architecture

## How Chromium Powers This System

```
┌─────────────────────────────────────────────────────────┐
│                    Your Code (HTTP)                     │
│    curl -X POST http://localhost:9876/navigate          │
└────────────────────────────┼────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────┐
│              Express Server (server.js)                 │
│  • Routes: /launch, /navigate, /click, /screenshot     │
│  • Job queue for async operations                       │
│  • Wallet provider injection                            │
│  • Security: rate limiting, audit logging               │
└────────────────────────────┼────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────┐
│                Playwright (Node.js)                     │
│  • High-level browser automation API                    │
│  • Manages Chromium/Firefox/WebKit                      │
│  • Handles page lifecycle, selectors, actions           │
└────────────────────────────┼────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────┐
│              Chromium (Headless Browser)                │
│  • Full browser engine (Blink, V8, DevTools)            │
│  • Renders HTML/CSS/JS exactly like Chrome              │
│  • Network stack, cookies, storage                      │
│  • WebGPU, WebAssembly, modern web APIs                 │
└────────────────────────────┼────────────────────────────┘
                             ↓
                    Web Pages (Targets)
```

## Why This Stack?

| Layer | Purpose | Why This Choice |
|-------|---------|-----------------|
| **Express** | HTTP API | Familiar, stable, easy to extend |
| **Playwright** | Browser automation | Microsoft-backed, better than Puppeteer |
| **Chromium** | Rendering engine | Same as Chrome, 95% market compatibility |
| **Node.js** | Runtime | Single language, async I/O |

## Alternatives Considered

### Option A: Headless Chromium directly (CDP)
```javascript
// Without Playwright — Chrome DevTools Protocol
const CDP = require('chrome-remote-interface');
CDP({port: 9222}, (client) => {
  const {Page, Runtime} = client;
  Page.navigate({url: 'https://example.com'});
  // Manual wait, manual selectors, verbose
});
```
**Verdict:** Too low-level. Playwright abstracts the boilerplate.

### Option B: Selenium
```javascript
// Selenium WebDriver
const {Builder} = require('selenium-webdriver');
const driver = new Builder().forBrowser('chrome').build();
await driver.get('https://example.com');
```
**Verdict:** Heavier, slower, legacy. Playwright is modern replacement.

### Option C: Raw curl + parse
```bash
curl https://example.com | grep "title"
```
**Verdict:** Can't execute JavaScript, useless for SPAs.

## Our Implementation is Better Because:

1. **Wallet Injection** — Unique feature. Standard tools don't do this.
2. **Async Job Queue** — Long operations don't block HTTP.
3. **Security Layer** — Rate limiting, audit logging, CORS control.
4. **Production Ready** — systemd service, auto-restart, cleanup.
5. **DRY** — Single codebase, proper abstractions.

## Chromium Capabilities We Use

| Feature | How We Use It |
|---------|---------------|
| **Page.evaluate()** | Extract text, inject wallet script |
| **Page.screenshot()** | Visual capture, full-page or element |
| **Page.click()** | Simulate user interactions |
| **Page.waitForSelector()** | SPA hydration detection |
| **BrowserContext** | Isolated sessions, cookies, storage |
| **Network interception** | Could monitor/modify requests |

## Wallet Injection Deep Dive

```javascript
// What happens when we POST /wallet/connect:

1. wallet-provider.js generates EIP-1193 compliant JavaScript
2. page.evaluate() injects it into the page's context
3. window.ethereum becomes available to the web app
4. When app calls ethereum.request({method: 'eth_accounts'}):
   - Returns [walletAddress] immediately (auto-approve)
5. When app calls personal_sign:
   - Currently returns mock signature
   - Full implementation: queue request → server signs → return
```

## Performance Characteristics

| Metric | Value | Notes |
|--------|-------|-------|
| Launch time | 2-3s | First Chromium startup |
| Navigation | 5-15s | Depends on page complexity |
| Screenshot | 1-3s | Full page, PNG encoding |
| Concurrent browsers | 1 | By design (single session) |
| Memory per page | 50-200MB | Chromium overhead |

## Scaling Considerations

**Current:** Single browser, single page.

**To scale horizontally:**
1. Multiple browser contexts (one per user)
2. Browser pool with checkout/checkin
3. Separate workers, shared queue
4. Session persistence (cookie jar)

**Not needed yet.** Our use case: one agent (me), one browser.

## Testing

```bash
# Run test suite
npm test

# Manual health check
curl http://localhost:9876/health

# Manual navigation test
curl -X POST http://localhost:9876/launch
curl -X POST http://localhost:9876/navigate -d '{"url":"https://moltx.io"}'
```

## Maintenance

- Chromium updates via `playwright install chromium`
- Node.js dependencies via `npm update`
- Security patches tracked in AUDIT.md
- Logs in memory, rotated every 1000 entries
