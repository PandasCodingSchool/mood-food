import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveProxyTarget } from './proxy-target.js';

const BASE = 'http://intelligence.railway.internal:8000';
const resolve = (url: string, prefix = '/api/swiggy') => resolveProxyTarget(BASE, url, prefix);

describe('resolveProxyTarget', () => {
  it('passes normal paths and queries through unchanged', () => {
    assert.equal(resolve('/api/swiggy/status'), `${BASE}/api/swiggy/status`);
    assert.equal(resolve('/api/swiggy'), `${BASE}/api/swiggy`);
    assert.equal(resolve('/api/swiggy/restaurant/123/menu?page=2&q=dal%20tadka'), `${BASE}/api/swiggy/restaurant/123/menu?page=2&q=dal%20tadka`);
    assert.equal(resolve('/api/instamart/cart', '/api/instamart'), `${BASE}/api/instamart/cart`);
    assert.equal(resolve('/api/recipe/generate', '/api/recipe'), `${BASE}/api/recipe/generate`);
  });

  it('refuses dot-segment traversal, plain and encoded', () => {
    for (const url of [
      '/api/swiggy/../health',
      '/api/swiggy/../../health',
      '/api/swiggy/../kitchen-circle/cart/checkout',
      '/api/swiggy/%2e%2e/lab/health',
      '/api/swiggy/%2E%2E/lab/health',
      '/api/swiggy/.%2e/lab/health',
      '/api/swiggy/..%2flab/health',
      '/api/swiggy/%2e%2e%2flab/health',
      '/api/swiggy/..%5clab',
      '/api/swiggy/..\\lab',
      '/api/swiggy/./status',
      '/api/swiggy/a/../../kitchen-circle',
    ]) {
      assert.equal(resolve(url), null, url);
    }
  });

  it('refuses requests outside the route family or off-host', () => {
    assert.equal(resolve('/api/swiggyfoo'), null);
    assert.equal(resolve('/api/instamart/cart'), null); // wrong prefix for this proxy
    assert.equal(resolve('/health'), null);
    assert.equal(resolve('//evil.example/api/swiggy/x'), null);
    assert.equal(resolve('http://evil.example/api/swiggy/x'), null);
    assert.equal(resolve('/api/swiggy//x'), null);
    assert.equal(resolve('/api/swiggy/x\r\nHost: evil'), null);
    assert.equal(resolve('/api/swiggy/x%00'), null);
  });

  it('does not treat dots inside the query string as traversal', () => {
    assert.equal(resolve('/api/swiggy/search?next=../x'), `${BASE}/api/swiggy/search?next=../x`);
  });
});
