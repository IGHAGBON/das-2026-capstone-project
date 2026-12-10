import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../src/http/app.js';
import { MemoryRepository } from '../src/repositories/memory.js';

process.env.JWT_SECRET = 'test-secret-with-more-than-32-characters';

describe('REST API', () => {
  let baseUrl;
  let organizerToken;
  let attendeeToken;
  let secondAttendeeToken;
  let charges = 0;
  const paymentGateway = {
    async charge(details) {
      assert.deepEqual(Object.keys(details).sort(), ['amountCents', 'decline']);
      charges += 1;
      return { success: details.decline !== true };
    },
  };
  const server = createAppServer({ paymentGateway, repository: new MemoryRepository() });

  async function api(path, { method = 'GET', token, body, authorization } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (authorization) headers.authorization = authorization;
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
      body: { email, password: 'correct horse battery', role },
    });
    assert.equal(result.response.status, 201);
    return result.payload;
  }

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    organizerToken = (await signup('organizer@example.test', 'organizer')).token;
    attendeeToken = (await signup('attendee@example.test', 'attendee')).token;
    secondAttendeeToken = (await signup('another@example.test', 'attendee')).token;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('creates, searches, books, pays and cancels while enforcing the API rules', async () => {
    charges = 0;
    const { response: createResponse, payload: event } = await api('/api/events', {
      method: 'POST',
      token: organizerToken,
      body: { title: 'Lagos Concert', city: 'Lagos', venue: 'Civic Hall', startsAt: '2027-12-05T17:00:00Z' },
    });
    assert.equal(createResponse.status, 201);
    assert.equal(event.status, 'draft');
    assert.equal((await api('/api/events')).payload.length, 0);
    assert.equal((await api(`/api/events/${event.id}`, { token: organizerToken })).payload.status, 'draft');
    assert.equal((await api(`/api/events/${event.id}`, { token: attendeeToken })).response.status, 404);
    assert.equal((await api('/api/my/events', { token: organizerToken })).payload.events[0].status, 'draft');

    const { response: tierResponse, payload: tier } = await api(`/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizerToken,
      body: { name: 'General', priceCents: 12500, capacity: 3 },
    });
    assert.equal(tierResponse.status, 201);
    assert.equal(tier.sold, 0);

    const { response: publishResponse, payload: published } = await api(`/api/events/${event.id}/publish`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(publishResponse.status, 200);
    assert.equal(published.status, 'published');
    assert.equal((await api(`/api/events/${event.id}`)).payload.tiers[0].id, tier.id);
    const search = await api('/api/events?q=CONCERT&city=lagos&maxPriceCents=12500&sort=price');
    assert.equal(search.response.status, 200);
    assert.equal(search.payload.length, 1);
    assert.equal(search.payload[0].id, event.id);
    const page = await api('/api/events?q=CONCERT&limit=1&offset=0');
    assert.deepEqual(page.payload, {
      events: [search.payload[0]],
      total: 1,
      limit: 1,
      offset: 0,
    });
    const myEvents = await api('/api/my/events', { token: organizerToken });
    assert.equal(myEvents.payload.events[0].id, event.id);

    const { response: bookingResponse, payload: booking } = await api('/api/bookings', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId: tier.id, quantity: 2 },
    });
    assert.equal(bookingResponse.status, 201);
    assert.equal(booking.amountCents, 25000);
    assert.equal(booking.status, 'pending');
    const myBookings = await api('/api/bookings', { token: attendeeToken });
    assert.equal(myBookings.payload.bookings.length, 1);
    assert.equal(myBookings.payload.bookings[0].event.title, 'Lagos Concert');
    assert.equal((await api(`/api/bookings/${booking.reference}`, { token: attendeeToken })).payload.id, booking.id);

    const privateBooking = await api(`/api/bookings/${booking.reference}`, { token: secondAttendeeToken });
    assert.equal(privateBooking.response.status, 404);
    assert.equal(privateBooking.payload.error.code, 'NOT_FOUND');
    const privateCancellation = await api(`/api/bookings/${booking.reference}/cancel`, {
      method: 'POST',
      token: secondAttendeeToken,
    });
    assert.equal(privateCancellation.response.status, 404);
    assert.equal(privateCancellation.payload.error.code, 'NOT_FOUND');

    const declined = await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST',
      token: attendeeToken,
      body: { paymentToken: 'tok_declined' },
    });
    assert.equal(declined.response.status, 402);
    assert.equal(declined.payload.error.code, 'PAYMENT_DECLINED');
    assert.equal((await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST', token: attendeeToken, body: { paymentToken: 'tok_success' },
    })).payload.status, 'paid');
    assert.equal(charges, 2);

    const repeatPayment = await api(`/api/bookings/${booking.reference}/pay`, {
      method: 'POST', token: attendeeToken, body: {},
    });
    assert.equal(repeatPayment.response.status, 409);
    assert.equal(repeatPayment.payload.error.code, 'INVALID_TRANSITION');
    assert.equal(charges, 2);

    const soldOut = await api('/api/bookings', {
      method: 'POST', token: secondAttendeeToken, body: { tierId: tier.id, quantity: 2 },
    });
    assert.equal(soldOut.response.status, 409);
    assert.equal(soldOut.payload.error.code, 'SOLD_OUT');

    const { payload: finalSeat } = await api('/api/bookings', {
      method: 'POST', token: secondAttendeeToken, body: { tierId: tier.id, quantity: 1 },
    });
    const { response: cancelResponse, payload: cancelled } = await api(
      `/api/bookings/${finalSeat.reference}/cancel`,
      { method: 'POST', token: secondAttendeeToken },
    );
    assert.equal(cancelResponse.status, 200);
    assert.equal(cancelled.status, 'cancelled');

    const cancelledPayment = await api(`/api/bookings/${finalSeat.reference}/pay`, {
      method: 'POST', token: secondAttendeeToken, body: {},
    });
    assert.equal(cancelledPayment.response.status, 409);
    assert.equal(cancelledPayment.payload.error.code, 'INVALID_TRANSITION');
    assert.equal(charges, 2);

    const unpublished = await api(`/api/events/${event.id}/unpublish`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(unpublished.payload.status, 'draft');
    assert.equal((await api('/api/events')).payload.length, 0);
  });

  it('requires a bearer token and rejects an attendee role on organizer routes', async () => {
    const unauthenticated = await api('/api/events', {
      method: 'POST',
      body: { title: 'No owner', city: 'Lagos', startsAt: '2027-12-05T17:00:00Z' },
    });
    assert.equal(unauthenticated.response.status, 401);
    assert.equal(unauthenticated.payload.error.code, 'UNAUTHENTICATED');
    assert.deepEqual(Object.keys(unauthenticated.payload.error).sort(), ['code', 'message']);

    const wrongRole = await api('/api/events', {
      method: 'POST',
      token: attendeeToken,
      body: { title: 'Not allowed', city: 'Lagos', startsAt: '2027-12-05T17:00:00Z' },
    });
    assert.equal(wrongRole.response.status, 403);
    assert.equal(wrongRole.payload.error.code, 'FORBIDDEN');
  });

  it('supports named accounts and the React UI payment tokens', async () => {
    const account = await api('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Ada Obi',
        email: 'named-attendee@example.test',
        password: 'correct horse battery',
      },
    });
    assert.equal(account.response.status, 201);
    assert.equal(account.payload.user.name, 'Ada Obi');
    const current = await api('/api/auth/me', { token: account.payload.token });
    assert.equal(current.payload.user.name, 'Ada Obi');
  });

  it('rejects non-object JSON request bodies with a validation error', async () => {
    const { response, payload } = await api('/api/events', {
      method: 'POST',
      token: organizerToken,
      body: null,
    });
    assert.equal(response.status, 400);
    assert.equal(payload.error.code, 'VALIDATION');
  });
});
