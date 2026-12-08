import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';

describe('REST API', () => {
  let baseUrl;
  let charges = 0;
  const paymentGateway = {
    async charge(details) {
      assert.deepEqual(Object.keys(details).sort(), ['amountCents', 'decline']);
      charges += 1;
      return { success: details.decline !== true };
    },
  };
  const server = createAppServer({ paymentGateway, repository: new MemoryRepository() });

  async function api(path, { method = 'GET', userId, body } = {}) {
    const headers = {};
    if (userId) headers['x-user-id'] = userId;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { response, payload: await response.json() };
  }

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

  it('creates, searches, books, pays and cancels while enforcing the API rules', async () => {
    charges = 0;
    const { response: createResponse, payload: event } = await api('/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: { title: 'Lagos Concert', city: 'Lagos', venue: 'Civic Hall', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(createResponse.status, 201);
    assert.equal(event.status, 'draft');
    assert.equal((await api('/api/events')).payload.length, 0);

    const { response: tierResponse, payload: tier } = await api(`/api/events/${event.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 12500, capacity: 3 },
    });
    assert.equal(tierResponse.status, 201);
    assert.equal(tier.sold, 0);

    const { response: publishResponse, payload: published } = await api(`/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(publishResponse.status, 200);
    assert.equal(published.status, 'published');
    const search = await api('/api/events?q=CONCERT&city=lagos&maxPriceCents=12500&sort=price');
    assert.equal(search.response.status, 200);
    assert.equal(search.payload.length, 1);
    assert.equal(search.payload[0].id, event.id);

    const { response: bookingResponse, payload: booking } = await api('/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { tierId: tier.id, quantity: 2 },
    });
    assert.equal(bookingResponse.status, 201);
    assert.equal(booking.amountCents, 25000);
    assert.equal(booking.status, 'pending');

    const forbidden = await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-2',
      body: {},
    });
    assert.equal(forbidden.response.status, 403);
    assert.equal(forbidden.payload.error.code, 'FORBIDDEN');
    assert.equal(charges, 0);

    const declined = await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { decline: true, cardNumber: 'never-forward-this' },
    });
    assert.equal(declined.response.status, 402);
    assert.equal(declined.payload.error.code, 'PAYMENT_DECLINED');
    assert.equal((await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST', userId: 'attendee-1', body: {},
    })).payload.status, 'paid');
    assert.equal(charges, 2);

    const repeatPayment = await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST', userId: 'attendee-1', body: {},
    });
    assert.equal(repeatPayment.response.status, 409);
    assert.equal(repeatPayment.payload.error.code, 'INVALID_TRANSITION');
    assert.equal(charges, 2);

    const soldOut = await api('/api/bookings', {
      method: 'POST', userId: 'attendee-2', body: { tierId: tier.id, quantity: 2 },
    });
    assert.equal(soldOut.response.status, 409);
    assert.equal(soldOut.payload.error.code, 'SOLD_OUT');

    const { payload: finalSeat } = await api('/api/bookings', {
      method: 'POST', userId: 'attendee-2', body: { tierId: tier.id, quantity: 1 },
    });
    const { response: cancelResponse, payload: cancelled } = await api(
      `/api/bookings/${finalSeat.reference}/cancel`,
      { method: 'POST', userId: 'attendee-2' },
    );
    assert.equal(cancelResponse.status, 200);
    assert.equal(cancelled.status, 'cancelled');

    const cancelledPayment = await api(`/api/bookings/${finalSeat.reference}/pay`, {
      method: 'POST', userId: 'attendee-2', body: {},
    });
    assert.equal(cancelledPayment.response.status, 409);
    assert.equal(cancelledPayment.payload.error.code, 'INVALID_TRANSITION');
    assert.equal(charges, 2);

    const unpublished = await api(`/api/events/${event.id}/unpublish`, {
      method: 'POST', userId: 'organizer-1',
    });
    assert.equal(unpublished.payload.status, 'draft');
    assert.equal((await api('/api/events')).payload.length, 0);
  });

  it('returns the shared error shape when a caller omits x-user-id', async () => {
    const { response, payload } = await api('/api/events', {
      method: 'POST',
      body: { title: 'No owner', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(response.status, 400);
    assert.deepEqual(Object.keys(payload.error).sort(), ['code', 'message']);
    assert.equal(payload.error.code, 'VALIDATION');
  });

  it('rejects non-object JSON request bodies with a validation error', async () => {
    const { response, payload } = await api('/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: null,
    });
    assert.equal(response.status, 400);
    assert.equal(payload.error.code, 'VALIDATION');
  });
});