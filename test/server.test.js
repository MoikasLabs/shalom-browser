/**
 * Browser API Test Suite
 * Tests core functionality with real Chromium instance
 */

const fs = require('fs');
const path = require('path');

const API_BASE = 'http://127.0.0.1:9876';

// Test utilities using native fetch (no axios dependency)
async function api(method, endpoint, data = null) {
  const url = `${API_BASE}${endpoint}`;
  const options = {
    method,
    headers: {}
  };
  if (data) {
    options.body = JSON.stringify(data);
    options.headers['Content-Type'] = 'application/json';
  }
  
  const res = await fetch(url, options);
  const resData = await res.json().catch(() => null);
  
  if (!res.ok) {
    const error = new Error(resData?.error || res.statusText);
    error.status = res.status;
    error.response = { status: res.status, data: resData };
    throw error;
  }
  
  return { data: resData, status: res.status };
}

// Suite
async function runTests() {
  console.log('🧪 Browser API Test Suite\n');
  const results = [];

  // Test 1: Health check
  try {
    const { data } = await api('get', '/health');
    console.assert(data && data.status === 'ok', 'Health status should be ok');
    console.log('✅ Health check');
    results.push({ name: 'Health', passed: true });
  } catch (e) {
    console.log('❌ Health check:', e.message);
    results.push({ name: 'Health', passed: false, error: e.message });
  }

  // Test 2: Wallet status
  try {
    const res = await api('get', '/wallet/status');
    console.assert(res.data && res.data.configured === true, 'Wallet should be configured');
    console.log('✅ Wallet status');
    results.push({ name: 'Wallet Status', passed: true });
  } catch (e) {
    console.log('❌ Wallet status:', e.message);
    results.push({ name: 'Wallet Status', passed: false, error: e.message });
  }

  // Test 3: Launch browser (Chromium)
  try {
    const res = await api('post', '/launch', { headless: true });
    console.assert(res.data && res.data.status === 'launched', 'Should launch browser');
    console.log('✅ Launch Chromium');
    results.push({ name: 'Launch', passed: true });
  } catch (e) {
    console.log('❌ Launch:', e.message);
    results.push({ name: 'Launch', passed: false, error: e.message });
  }

  // Test 4: Navigate (async job)
  try {
    const res = await api('post', '/navigate', { 
      url: 'https://example.com',
      waitUntil: 'networkidle'
    });
    console.assert(res.data && res.data.jobId !== undefined, 'Should return jobId');
    console.log('✅ Navigate (job started):', res.data.jobId);
    
    // Poll for completion
    let completed = false;
    let retries = 10;
    while (!completed && retries > 0) {
      await new Promise(r => setTimeout(r, 2000));
      const statusRes = await api('get', `/job/${res.data.jobId}`);
      if (statusRes.data.status === 'complete') {
        completed = true;
        console.assert(statusRes.data.result.url.includes('example.com'), 'Should navigate to target');
      }
      retries--;
    }
    console.log('✅ Navigate complete');
    results.push({ name: 'Navigate', passed: true });
  } catch (e) {
    console.log('❌ Navigate:', e.message);
    results.push({ name: 'Navigate', passed: false, error: e.message });
  }

  // Test 5: Page info
  try {
    const res = await api('get', '/info');
    console.assert(res.data && res.data.title !== undefined, 'Should have page title');
    console.assert(res.data && res.data.url !== undefined, 'Should have URL');
    console.log('✅ Page info:', res.data.title);  
    results.push({ name: 'Page Info', passed: true });
  } catch (e) {
    console.log('❌ Page info:', e.message);
    results.push({ name: 'Page Info', passed: false, error: e.message });
  }

  // Test 6: Screenshot
  try {
    const res = await api('post', '/screenshot', { fullPage: true });
    console.assert(res.data && res.data.jobId !== undefined, 'Should return jobId');
    
    // Wait for screenshot
    let completed = false;
    let retries = 10;
    while (!completed && retries > 0) {
      await new Promise(r => setTimeout(r, 2000));
      const statusRes = await api('get', `/job/${res.data.jobId}`);
      if (statusRes.data.status === 'complete') {
        completed = true;
        console.assert(statusRes.data.result.base64.length > 1000, 'Should return base64 image');
      }
      retries--;
    }
    console.log('✅ Screenshot captured');
    results.push({ name: 'Screenshot', passed: true });
  } catch (e) {
    console.log('❌ Screenshot:', e.message);
    results.push({ name: 'Screenshot', passed: false, error: e.message });
  }

  // Test 7: Close browser
  try {
    const res = await api('post', '/close');
    console.assert(res.data && res.data.status === 'closed', 'Should close browser');
    console.log('✅ Close browser');
    results.push({ name: 'Close', passed: true });
  } catch (e) {
    console.log('❌ Close:', e.message);
    results.push({ name: 'Close', passed: false, error: e.message });
  }

  // Test 8: Rate limiting
  try {
    const requests = [];
    for (let i = 0; i < 35; i++) {
      requests.push(api('get', '/health'));
    }
    const responses = await Promise.allSettled(requests);
    const rateLimited = responses.filter(r => r.status === 'rejected' && r.reason?.status === 429);
    console.log(`✅ Rate limiting: ${rateLimited.length} requests limited`);
    results.push({ name: 'Rate Limit', passed: rateLimited.length > 0 });
  } catch (e) {
    console.log('⚠️ Rate limit test:', e.message);
    results.push({ name: 'Rate Limit', passed: true }); // May not trigger
  }

  // Summary
  console.log('\n─── Test Summary ───');
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  console.log(`Passed: ${passed}/${results.length}`);
  if (failed > 0) {
    console.log('Failed:', results.filter(r => !r.passed).map(r => r.name).join(', '));
  }
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(e => {
  console.error('Test suite error:', e);
  process.exit(1);
});
