import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../src/http/app.js';
import { createClock } from '../src/lib/clock.js';
import { MemoryRepository } from '../src/repositories/memory.js';

process.env.JWT_SECRET = 'test-secret-with-more-than-32-characters';

describe('waitlist API', () => {
  const clock = createClock('2027-01-01T00:00:00.000Z');
  const server = createAppServer({
    repository: new MemoryRepository(),
    clock,
    paymentGateway: {
      charge: async () => ({ success: true }),
      refund: async () => ({ success: true }),
    },
  });
  let baseUrl;
  let organizerToken;
  let attendeeToken;
  let nextAttendeeToken;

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
    const { response, payload } = await api('/api/auth/signup', {
      method: 'POST',
      body: { email, password: 'valid-password-123', role },
    });
    assert.equal(response.status, 201);
    return payload.token;
  }

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    organizerToken = await signup('waitlist-organizer@example.test', 'organizer');
    attendeeToken = await signup('waitlist-attendee@example.test', 'attendee');
    nextAttendeeToken = await signup('next-attendee@example.test', 'attendee');
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('rejects joining before sellout, queues attendees, and lets only the offered attendee accept', async () => {
    const eventResponse = await api('/api/events', {
      method: 'POST',
      token: organizerToken,
      body: { title: 'Waitlist Event', city: 'Lagos', startsAt: '2027-02-01T00:00:00.000Z' },
    });
    const tierResponse = await api(`/api/events/${eventResponse.payload.id}/tiers`, {
      method: 'POST',
      token: organizerToken,
      body: { name: 'General', priceCents: 5000, capacity: 1 },
    });
    await api(`/api/events/${eventResponse.payload.id}/publish`, {
      method: 'POST',
      token: organizerToken,
    });
    const tierId = tierResponse.payload.id;

    const notSoldOut = await api('/api/waitlist', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId },
    });
    assert.equal(notSoldOut.response.status, 409);
    assert.equal(notSoldOut.payload.error.code, 'NOT_SOLD_OUT');

    const booking = await api('/api/bookings', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId, quantity: 1 },
    });
    const first = await api('/api/waitlist', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId },
    });
    const second = await api('/api/waitlist', {
      method: 'POST',
      token: nextAttendeeToken,
      body: { tierId },
    });
    assert.equal(first.response.status, 201);
    assert.equal(second.response.status, 201);

    const duplicate = await api('/api/waitlist', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId },
    });
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.payload.error.code, 'ALREADY_ON_WAITLIST');

    const cancellation = await api(`/api/bookings/${booking.payload.reference}/cancel`, {
      method: 'POST',
      token: attendeeToken,
    });
    assert.equal(cancellation.response.status, 200);
    const firstEntries = await api('/api/waitlist', { token: attendeeToken });
    const secondEntries = await api('/api/waitlist', { token: nextAttendeeToken });
    assert.equal(firstEntries.payload[0].id, first.payload.id);
    assert.equal(firstEntries.payload[0].status, 'offered');
    assert.equal(secondEntries.payload[0].id, second.payload.id);
    assert.equal(secondEntries.payload[0].status, 'queued');

    const outOfTurn = await api(`/api/waitlist/${second.payload.id}/accept`, {
      method: 'POST',
      token: nextAttendeeToken,
    });
    assert.equal(outOfTurn.response.status, 409);
    assert.equal(outOfTurn.payload.error.code, 'INVALID_STATE');

    const accepted = await api(`/api/waitlist/${first.payload.id}/accept`, {
      method: 'POST',
      token: attendeeToken,
    });
    assert.equal(accepted.response.status, 201);
    assert.equal(accepted.payload.status, 'pending');
    assert.equal(accepted.payload.tierId, tierId);

    await api(`/api/bookings/${accepted.payload.reference}/pay`, {
      method: 'POST',
      token: attendeeToken,
      body: {},
    });
    const refundQuote = await api(`/api/bookings/${accepted.payload.reference}/refund`, {
      token: attendeeToken,
    });
    assert.equal(refundQuote.response.status, 200);
    assert.equal(refundQuote.payload.refundAmountCents, 5000);
    const refunded = await api(`/api/bookings/${accepted.payload.reference}/cancel`, {
      method: 'POST',
      token: attendeeToken,
    });
    assert.equal(refunded.payload.status, 'refunded');
    assert.equal(refunded.payload.refundAmountCents, 5000);
    const offeredNext = await api('/api/waitlist', { token: nextAttendeeToken });
    assert.equal(offeredNext.payload[0].status, 'offered');
  });
});
