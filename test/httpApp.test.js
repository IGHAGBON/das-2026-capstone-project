import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';

describe('HTTP app', () => {
  const server = createAppServer({ repository: new MemoryRepository() });
  let baseUrl;

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('answers a real GET /health request with JSON', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('uses the shared JSON error shape for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/missing`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });

  it('rejects malformed JSON without exposing a stack trace', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    const payload = await response.json();
    assert.equal(response.status, 400);
    assert.deepEqual(Object.keys(payload), ['error']);
    assert.deepEqual(Object.keys(payload.error), ['code', 'message']);
    assert.equal(payload.error.code, 'INVALID_JSON');
    assert.equal('stack' in payload, false);
  });

  it('serves the public index', async () => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.match(await response.text(), /Explore events/);
  });

  it('serves an extensionless path as its .html page', async () => {
    const response = await fetch(`${baseUrl}/docs`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /API documentation/);
    assert.match(html, /type="module" src="\/js\/pages\/docs.js"/);
    assert.doesNotMatch(html, /<script>([\s\S]*?)<\/script>/);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
  });

  it('serves the live OpenAPI document', async () => {
    const response = await fetch(`${baseUrl}/openapi.json`);
    const document = await response.json();
    assert.equal(response.status, 200);
    assert.ok(document.paths['/api/checkin']);
    assert.ok(document.paths['/api/my/events']);
  });

  it('does not serve files outside public', async () => {
    const response = await fetch(`${baseUrl}/%2e%2e%2fREADME.md`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: 'NOT_FOUND', message: 'File not found' },
    });
  });
});
