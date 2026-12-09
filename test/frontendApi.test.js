import assert from 'node:assert/strict';
import { it } from 'node:test';
import { checkIn, listEvents } from '../public/js/api.js';
import { saveToken } from '../public/js/session.js';

function installBrowserStorage() {
  const originalWindow = globalThis.window;
  const values = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  };
  return () => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  };
}

it('sends the stored bearer token and query filters to the API', async () => {
  const restoreWindow = installBrowserStorage();
  saveToken('signed-test-token');
  const originalFetch = globalThis.fetch;
  let observedRequest;
  globalThis.fetch = async (path, options) => {
    observedRequest = { path, options };
    return { ok: true, status: 200, json: async () => [] };
  };

  try {
    assert.deepEqual(await listEvents({ q: 'Jazz', city: 'Abuja', sort: 'price' }), []);
    assert.equal(observedRequest.path, '/api/events?q=Jazz&city=Abuja&sort=price');
    assert.equal(observedRequest.options.headers.authorization, 'Bearer signed-test-token');
  } finally {
    globalThis.fetch = originalFetch;
    restoreWindow();
  }
});

it('preserves the first check-in time from a duplicate response', async () => {
  const restoreWindow = installBrowserStorage();
  const originalFetch = globalThis.fetch;
  const firstUsedAt = '2027-01-01T10:00:00.000Z';
  globalThis.fetch = async () => ({
    ok: false,
    status: 409,
    json: async () => ({
      error: { code: 'DUPLICATE', message: 'Ticket was already checked in', firstUsedAt },
    }),
  });

  try {
    await assert.rejects(
      checkIn('ticket-code', 'event-id'),
      (error) => error.code === 'DUPLICATE' && error.firstUsedAt === firstUsedAt,
    );
  } finally {
    globalThis.fetch = originalFetch;
    restoreWindow();
  }
});
