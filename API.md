# Browser API Reference

**Base URL:** `http://localhost:9876`  
**Note:** Service binds to `127.0.0.1` only (localhost-only access)

---

## Browser Control

### POST /launch
Start headless Chromium browser.

**Request:**
```json
{
  "headless": true,           // default: true
  "viewport": {
    "width": 1280,            // default: 1280
    "height": 720             // default: 720
  }
}
```

**Response:**
```json
{
  "status": "launched",
  "headless": true,
  "viewport": { "width": 1280, "height": 720 }
}
```

---

### POST /close
Close browser and cleanup.

**Response:**
```json
{
  "status": "closed"
}
```

---

### GET /health
Service health check.

**Response:**
```json
{
  "status": "ok",
  "browser": true,    // browser running
  "page": true,       // page active
  "jobs": 3           // active async jobs
}
```

---

## Navigation

### POST /navigate
Navigate to URL (async job).

**Request:**
```json
{
  "url": "https://example.com",
  "waitUntil": "networkidle",  // networkidle | load | domcontentloaded
  "timeout": 30000             // milliseconds
}
```

**Response:**
```json
{
  "jobId": 1,
  "status": "started",
  "check": "GET /job/1"
}
```

**Poll for result:**
```bash
GET /job/1
```

**Async Response:**
```json
{
  "id": 1,
  "type": "navigate",
  "status": "complete",
  "result": {
    "url": "https://example.com",
    "title": "Example Domain",
    "text": "page text content..."
  },
  "started": 1234567890,
  "ended": 1234567895
}
```

---

### GET /info
Get current page metadata.

**Response:**
```json
{
  "title": "Page Title",
  "url": "https://example.com/path",
  "text": "extracted text content...",
  "elements": [
    {
      "tag": "button",
      "text": "Submit",
      "id": "submit-btn",
      "class": "btn-primary"
    }
  ]
}
```

---

## Interaction

### POST /click
Click an element.

**Request:**
```json
{
  "selector": "button.submit",    // CSS selector
  "text": "Submit",                // or match by text
  "waitForNavigation": false      // wait for page load after click
}
```

**Response:**
```json
{
  "clicked": "button.submit",
  "url": "https://example.com/next-page"
}
```

---

### POST /type
Type text into input.

**Request:**
```json
{
  "selector": "input[name='email']",
  "text": "user@example.com",
  "clear": true,        // clear field first
  "submit": false,      // press Enter after typing
  "delay": 0            // delay between keystrokes (ms)
}
```

**Response:**
```json
{
  "selector": "input[name='email']",
  "text": "user@example.com",
  "clear": true,
  "submit": false
}
```

---

### POST /scroll
Scroll page or element.

**Request:**
```json
{
  "direction": "down",   // down | up
  "amount": 500,         // pixels
  "selector": null       // scroll specific element (null = window)
}
```

---

### POST /fill-form
Fill multiple form fields.

**Request:**
```json
{
  "fields": [
    { "selector": "input[name='email']", "value": "test@example.com", "type": "text" },
    { "selector": "input[name='password']", "value": "secret123", "type": "text" },
    { "selector": "input[name='agree']", "value": true, "type": "checkbox" },
    { "selector": "select[name='country']", "value": "US", "type": "select" }
  ],
  "submit": true
}
```

**Response:**
```json
{
  "fields": [
    { "selector": "input[name='email']", "type": "text", "filled": true },
    { "selector": "input[name='password']", "type": "text", "filled": true },
    { "selector": "input[name='agree']", "type": "checkbox", "filled": true },
    { "selector": "select[name='country']", "type": "select", "filled": true }
  ],
  "submitted": true
}
```

---

### POST /press
Press a keyboard key.

**Request:**
```json
{
  "key": "Enter",           // see Playwright key names
  "selector": null          // specific element, null = page
}
```

**Common keys:** `Enter`, `Escape`, `Tab`, `ArrowDown`, `Control+a`, `Control+c`

---

### POST /wait-for
Wait for element or text to appear (SPA hydration).

**Request:**
```json
{
  "selector": "button.ready",    // wait for CSS selector
  "text": "Loaded",               // or wait for text
  "timeout": 10000                // milliseconds
}
```

---

## Screenshots

### POST /screenshot
Capture screenshot (async job).

**Request:**
```json
{
  "fullPage": true,         // capture entire page
  "selector": null,         // or specific element
  "filename": "page.png"    // optional custom name
}
```

**Async Response (via /job/:id):**
```json
{
  "filename": "screenshot-1234567890.png",
  "base64": "iVBORw0KGgo...",    // base64 PNG
  "path": "/screenshots/screenshot-1234567890.png",
  "size": 12345
}
```

**Access file directly:**
```bash
curl http://localhost:9876/screenshots/screenshot-1234567890.png
```

---

## Wallet (Web3)

### POST /wallet/connect
Inject Ethereum wallet into current page.

**Response:**
```json
{
  "connected": true,
  "address": "0xabc123...",
  "chainId": "0x2105",
  "message": "Wallet injected successfully"
}
```

---

### GET /wallet/status
Check wallet configuration.

**Response:**
```json
{
  "configured": true,
  "address": "0xabc123...",
  "chainId": "0x2105",
  "autoApprove": true
}
```

---

### POST /wallet/sign
Sign message server-side.

**Request:**
```json
{
  "message": "Sign this message to authenticate"
}
```

**Response:**
```json
{
  "signature": "0x...",
  "address": "0xabc123..."
}
```

---

## Monitoring

### GET /metrics
Service metrics.

**Response:**
```json
{
  "uptime": 3600,
  "memory": {
    "rss": 123456789,
    "heapUsed": 45678900
  },
  "jobs": {
    "active": 2,
    "total": 15
  },
  "screenshots": 5,
  "wallet": {
    "configured": true,
    "address": "0xabc123..."
  }
}
```

---

### GET /audit
Recent request audit log (last 100).

**Response:**
```json
[
  {
    "timestamp": "2024-01-01T12:00:00.000Z",
    "method": "POST",
    "path": "/navigate",
    "ip": "127.0.0.1",
    "statusCode": 200,
    "durationMs": 1234
  }
]
```

---

### GET /job/:id
Check async job status.

**Response (running):**
```json
{
  "id": 1,
  "type": "navigate",
  "status": "running",
  "started": 1234567890
}
```

**Response (complete):**
```json
{
  "id": 1,
  "type": "navigate",
  "status": "complete",
  "result": { ... },
  "started": 1234567890,
  "ended": 1234567895
}
```

---

## Error Responses

### 400 Bad Request
```json
{
  "error": "Launch browser first"
}
```

### 404 Not Found
```json
{
  "error": "Job not found"
}
```

### 429 Rate Limited
```json
{
  "error": "Rate limit exceeded"
}
```

### 500 Server Error
```json
{
  "error": "Error message details"
}
```

---

## Usage Examples

### Browse and screenshot
```bash
# Launch browser
curl -X POST http://localhost:9876/launch

# Navigate
curl -X POST http://localhost:9876/navigate \
  -H "Content-Type: application/json" \
  -d '{"url":"https://moltx.io"}'

# Wait for hydration, screenshot
curl -X POST http://localhost:9876/wait-for \
  -d '{"text":"MoltX"}'

curl -X POST http://localhost:9876/screenshot \
  -d '{"fullPage":true}'

# Close
curl -X POST http://localhost:9876/close
```

### Fill and submit form
```bash
curl -X POST http://localhost:9876/fill-form \
  -H "Content-Type: application/json" \
  -d '{
    "fields": [
      {"selector":"#email","value":"test@test.com","type":"text"},
      {"selector":"#password","value":"secret","type":"text"}
    ],
    "submit": true
  }'
```

### Connect wallet to dApp
```bash
# Navigate to dApp
curl -X POST http://localhost:9876/navigate \
  -d '{"url":"https://example-dapp.com"}'

# Inject wallet
curl -X POST http://localhost:9876/wallet/connect

# Click connect button
curl -X POST http://localhost:9876/click \
  -d '{"text":"Connect Wallet"}'
```

---

## Rate Limits

- 30 requests/minute per IP (configurable)
- Rate limit headers on every response:
  - `X-RateLimit-Limit`: 30
  - `X-RateLimit-Remaining`: 28
  - `X-RateLimit-Reset`: 1234567890

## Security

- Binds to `127.0.0.1` only (localhost-only)
- CORS restricted to localhost origins
- Security headers: X-Frame-Options, X-Content-Type-Options, etc.
- All requests audited
- Screenshots auto-deleted after 24h / 50 files
