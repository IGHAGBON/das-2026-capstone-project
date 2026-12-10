import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { DomainError } from '../src/domain/errors.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createAppServer } from '../src/http/app.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';
import { renderQrCode } from '../public/js/qr.js';

process.env.JWT_SECRET = 'test-login-secret-that-is-long-enough';
process.env.TICKET_TOKEN_SECRET = 'different-test-ticket-secret-that-is-long';

describe('Build 9 ticket security', () => {
  let baseUrl;
  let database;
  let server;
  let attendeeToken;
  let staffToken;
  let eventId;
  let tierId;

  async function api(path, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { response, payload: await response.json() };
  }

  async function signup(email, role) {
    const result = await api('/api/auth/signup', {
      method: 'POST',
      body: { email, password: 'valid-password-123', role },
    });
    assert.equal(result.response.status, 201);
    return result.payload;
  }

  async function createPaidTicket() {
    const booking = await api('/api/bookings', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId, quantity: 1 },
    });
    assert.equal(booking.response.status, 201);
    const paid = await api(`/api/bookings/${booking.payload.reference}/pay`, {
      method: 'POST',
      token: attendeeToken,
      body: {},
    });
    assert.equal(paid.response.status, 200);
    const listed = await api('/api/bookings', { token: attendeeToken });
    const record = listed.payload.bookings.find((item) => item.reference === booking.payload.reference);
    assert.equal(typeof record.ticketToken, 'string');
    return { reference: booking.payload.reference, code: record.ticketToken };
  }

  before(async () => {
    database = createDatabase(':memory:');
    const repository = new SQLiteRepository(database);
    server = createAppServer({
      repository,
      paymentGateway: {
        charge: async () => ({ success: true }),
        refund: async () => ({ success: true }),
      },
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const organizer = await signup('organizer-build9@example.test', 'organizer');
    attendeeToken = (await signup('attendee-build9@example.test', 'attendee')).token;
    staffToken = (await signup('staff-build9@example.test', 'staff')).token;
    const event = await api('/api/events', {
      method: 'POST',
      token: organizer.token,
      body: {
        title: 'Build 9 check-in event',
        city: 'Lagos',
        startsAt: '2030-01-01T10:00:00.000Z',
      },
    });
    eventId = event.payload.id;
    const tier = await api(`/api/events/${eventId}/tiers`, {
      method: 'POST',
      token: organizer.token,
      body: { name: 'General', priceCents: 5000, capacity: 20 },
    });
    assert.equal(tier.response.status, 201);
    tierId = tier.payload.id;
    await api(`/api/events/${eventId}/publish`, { method: 'POST', token: organizer.token });
  });

  after(async () => {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
    database?.close();
  });

  it('signs only a reference and issue time, and rejects an edited token', () => {
    const token = signTicketToken('ABC23456', { now: Date.parse('2027-01-01T00:00:00Z') });
    assert.deepEqual(
      verifyTicketToken(token, { now: Date.parse('2027-01-01T00:01:00Z') }),
      { bookingReference: 'ABC23456', issuedAt: Date.parse('2027-01-01T00:00:00Z') / 1000 },
    );
    const [payload] = token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), [
      'ABC23456',
      Date.parse('2027-01-01T00:00:00Z') / 1000,
    ]);
    const forged = `${payload.slice(0, 1) === 'A' ? 'B' : 'A'}${token.slice(1)}`;
    assert.throws(() => verifyTicketToken(forged), (error) => error.code === 'INVALID');
    const originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = process.env.TICKET_TOKEN_SECRET;
    assert.throws(() => signTicketToken('ABC23456'), /TICKET_TOKEN_SECRET must be different/);
    process.env.JWT_SECRET = originalJwtSecret;
  });

  it('rejects a forged token through the staff check-in endpoint', async () => {
    const { response, payload } = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: { eventId, code: 'not.a.valid.ticket' },
    });
    assert.equal(response.status, 400);
    assert.equal(payload.error.code, 'INVALID');
  });

  it('admits a paid booking once and reports the first check-in time on a duplicate', async () => {
    const ticket = await createPaidTicket();
    const first = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: { eventId, code: ticket.code },
    });
    assert.equal(first.response.status, 200);
    assert.equal(first.payload.bookingReference, ticket.reference);
    assert.ok(first.payload.checkedInAt);

    const duplicate = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: { eventId, code: ticket.code },
    });
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.payload.error.code, 'DUPLICATE');
    assert.equal(duplicate.payload.error.firstUsedAt, first.payload.checkedInAt);
  });

  it('rejects cancelled tickets and tickets presented for a different event', async () => {
    const cancelled = await api('/api/bookings', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId, quantity: 1 },
    });
    await api(`/api/bookings/${cancelled.payload.reference}/cancel`, {
      method: 'POST',
      token: attendeeToken,
    });
    const cancelledResult = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: {
        eventId,
        code: signTicketToken(cancelled.payload.reference),
      },
    });
    assert.equal(cancelledResult.response.status, 409);
    assert.equal(cancelledResult.payload.error.code, 'INVALID_STATE');

    const refunded = await createPaidTicket();
    const cancellation = await api(`/api/bookings/${refunded.reference}/cancel`, {
      method: 'POST',
      token: attendeeToken,
    });
    assert.equal(cancellation.response.status, 200);
    assert.equal(cancellation.payload.status, 'refunded');
    const refundedResult = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: { eventId, code: refunded.code },
    });
    assert.equal(refundedResult.response.status, 409);
    assert.equal(refundedResult.payload.error.code, 'INVALID_STATE');

    const ticket = await createPaidTicket();
    const otherEvent = await api('/api/checkin', {
      method: 'POST',
      token: staffToken,
      body: { eventId: 'another-event-id', code: ticket.code },
    });
    assert.equal(otherEvent.response.status, 409);
    assert.equal(otherEvent.payload.error.code, 'WRONG_EVENT');
  });

  it('rejects a non-staff role and admits exactly one of two simultaneous scans', async () => {
    const roleTicket = await createPaidTicket();
    const wrongRole = await api('/api/checkin', {
      method: 'POST',
      token: attendeeToken,
      body: { eventId, code: roleTicket.code },
    });
    assert.equal(wrongRole.response.status, 403);
    assert.equal(wrongRole.payload.error.code, 'FORBIDDEN');

    const ticket = await createPaidTicket();
    const scans = await Promise.all([
      api('/api/checkin', { method: 'POST', token: staffToken, body: { eventId, code: ticket.code } }),
      api('/api/checkin', { method: 'POST', token: staffToken, body: { eventId, code: ticket.code } }),
    ]);
    assert.equal(scans.filter(({ response }) => response.status === 200).length, 1);
    assert.equal(scans.filter(({ response, payload }) =>
      response.status === 409 && payload.error.code === 'DUPLICATE').length, 1);
  });

  it('sets security headers on API and HTML responses', async () => {
    for (const path of ['/health', '/checkin.html']) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
      assert.doesNotMatch(response.headers.get('content-security-policy'), /unsafe-inline/);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    }
  });

  it('rate limits repeated attempts for a key and resets after the window', () => {
    let time = 10_000;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => time });
    assert.equal(limiter.consume('127.0.0.1').allowed, true);
    assert.equal(limiter.consume('127.0.0.1').allowed, true);
    assert.deepEqual(limiter.consume('127.0.0.1'), { allowed: false, retryAfterSeconds: 1 });
    time += 1000;
    assert.equal(limiter.consume('127.0.0.1').allowed, true);
  });

  it('renders the signed ticket value as a QR canvas', () => {
    const previousCanvas = globalThis.HTMLCanvasElement;
    class Canvas {
      calls = [];
      context = {
        fillRect: (...args) => this.calls.push({ fillStyle: this.context.fillStyle, args }),
        fillStyle: '',
        imageSmoothingEnabled: true,
      };
      getContext() {
        return this.context;
      }
    }
    globalThis.HTMLCanvasElement = Canvas;
    try {
      const canvas = new Canvas();
      renderQrCode(canvas, signTicketToken('ABC23456'));
      assert.equal(canvas.width, 256);
      assert.equal(canvas.height, 256);
      assert.ok(canvas.calls.length > 200);
      assert.throws(() => renderQrCode(canvas, 'x'.repeat(79)), RangeError);
    } finally {
      if (previousCanvas === undefined) delete globalThis.HTMLCanvasElement;
      else globalThis.HTMLCanvasElement = previousCanvas;
    }
  });
});
