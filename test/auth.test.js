import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../src/http/app.js';
import { signToken } from '../src/lib/token.js';
import { MemoryRepository } from '../src/repositories/memory.js';

process.env.JWT_SECRET = 'test-secret-with-more-than-32-characters';

describe('authentication and authorization', () => {
  let baseUrl;
  let attendeeToken;
  let secondAttendeeToken;
  let organizerToken;
  let secondOrganizerToken;
  let server;

  async function api(path, { method = 'GET', token, authorization, body } = {}) {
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

  async function signup(email, role = 'attendee') {
    return api('/api/auth/signup', {
      method: 'POST',
      body: { email, password: 'valid-password-123', role },
    });
  }

  before(async () => {
    const repository = new MemoryRepository();
    server = createAppServer({ repository });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    attendeeToken = (await signup('attendee-a@example.test')).payload.token;
    secondAttendeeToken = (await signup('attendee-b@example.test')).payload.token;
    organizerToken = (await signup('organizer-a@example.test', 'organizer')).payload.token;
    secondOrganizerToken = (await signup('organizer-b@example.test', 'organizer')).payload.token;
  });

  after(async () => {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });

  it('signs up without returning passwords, normalizes emails and rejects duplicates', async () => {
    const created = await signup('  New.User@Example.Test  ');
    assert.equal(created.response.status, 201);
    assert.deepEqual(created.payload.user, {
      id: created.payload.user.id,
      email: 'new.user@example.test',
      role: 'attendee',
    });
    assert.equal(typeof created.payload.token, 'string');
    assert.equal('password' in created.payload, false);
    assert.equal('passwordHash' in created.payload.user, false);

    const repeated = await signup('NEW.USER@example.test');
    assert.equal(repeated.response.status, 409);
    assert.equal(repeated.payload.error.code, 'EMAIL_TAKEN');

    const shortPassword = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'short@example.test', password: 'short' },
    });
    assert.equal(shortPassword.payload.error.code, 'VALIDATION');

    const invalidRole = await signup('invalid-role@example.test', 'admin');
    assert.equal(invalidRole.response.status, 400);
    assert.equal(invalidRole.payload.error.code, 'VALIDATION');

    const staff = await signup('staff@example.test', 'staff');
    assert.equal(staff.response.status, 201);
    assert.equal(staff.payload.user.role, 'staff');
  });

  it('logs in and gives the same credentials error for unknown email and wrong password', async () => {
    const successfulLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'ATTENDEE-A@example.test', password: 'valid-password-123' },
    });
    assert.equal(successfulLogin.response.status, 200);
    assert.equal(successfulLogin.payload.user.role, 'attendee');
    assert.equal('passwordHash' in successfulLogin.payload.user, false);

    const wrongPassword = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'attendee-a@example.test', password: 'wrong-password' },
    });
    const unknownEmail = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'unknown@example.test', password: 'wrong-password' },
    });
    assert.equal(wrongPassword.payload.error.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.payload.error, unknownEmail.payload.error);

    const currentUser = await api('/api/auth/me', { token: successfulLogin.payload.token });
    assert.equal(currentUser.payload.user.email, 'attendee-a@example.test');
    assert.equal('passwordHash' in currentUser.payload.user, false);
  });

  it('rejects missing, invalid, non-HS256 and expired bearer tokens', async () => {
    const missing = await api('/api/auth/me');
    assert.equal(missing.response.status, 401);
    assert.equal(missing.payload.error.code, 'UNAUTHENTICATED');

    const invalid = await api('/api/auth/me', { authorization: 'Bearer not.a.valid.token' });
    assert.equal(invalid.payload.error.code, 'UNAUTHENTICATED');

    const encodedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const wrongAlgorithm = await api('/api/auth/me', {
      authorization: `Bearer ${encodedHeader}.e30.invalid`,
    });
    assert.equal(wrongAlgorithm.payload.error.code, 'UNAUTHENTICATED');

    const expiredToken = signToken({
      id: 'expired-user',
      email: 'expired@example.test',
      role: 'attendee',
    }, { now: Date.now() - 3_600_000, expiresInSeconds: 60 });
    const expired = await api('/api/auth/me', { token: expiredToken });
    assert.equal(expired.response.status, 401);
    assert.equal(expired.payload.error.code, 'UNAUTHENTICATED');
  });

  it('enforces roles and hides other attendees’ bookings', async () => {
    const forbiddenCreate = await api('/api/events', {
      method: 'POST',
      token: attendeeToken,
      body: { title: 'Attendee event', city: 'Lagos', startsAt: '2027-12-05T17:00:00Z' },
    });
    assert.equal(forbiddenCreate.response.status, 403);
    assert.equal(forbiddenCreate.payload.error.code, 'FORBIDDEN');

    const createdEvent = await api('/api/events', {
      method: 'POST',
      token: organizerToken,
      body: { title: 'Owned event', city: 'Lagos', startsAt: '2027-12-05T17:00:00Z' },
    });
    const eventId = createdEvent.payload.id;
    const tier = await api(`/api/events/${eventId}/tiers`, {
      method: 'POST',
      token: organizerToken,
      body: { name: 'General', priceCents: 5000, capacity: 5 },
    });
    await api(`/api/events/${eventId}/publish`, { method: 'POST', token: organizerToken });

    const otherOrganizer = await api(`/api/events/${eventId}/tiers`, {
      method: 'POST',
      token: secondOrganizerToken,
      body: { name: 'Unauthorized tier', priceCents: 1, capacity: 1 },
    });
    assert.equal(otherOrganizer.response.status, 403);
    assert.equal(otherOrganizer.payload.error.code, 'FORBIDDEN');

    const booking = await api('/api/bookings', {
      method: 'POST',
      token: attendeeToken,
      body: { tierId: tier.payload.id, quantity: 1 },
    });
    assert.equal(booking.response.status, 201);

    const privateRead = await api(`/api/bookings/${booking.payload.reference}`, {
      token: secondAttendeeToken,
    });
    assert.equal(privateRead.response.status, 404);
    assert.equal(privateRead.payload.error.code, 'NOT_FOUND');

    const privateCancel = await api(`/api/bookings/${booking.payload.reference}/cancel`, {
      method: 'POST',
      token: secondAttendeeToken,
    });
    assert.equal(privateCancel.response.status, 404);
    assert.equal(privateCancel.payload.error.code, 'NOT_FOUND');

    const ownBookings = await api('/api/bookings', { token: secondAttendeeToken });
    assert.deepEqual(ownBookings.payload.bookings, []);
  });
});
