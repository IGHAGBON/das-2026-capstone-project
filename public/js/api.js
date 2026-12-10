import { clearSession, getToken } from './session.js';

async function request(path, { method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = response.status === 204 ? undefined : await response.json();
  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? 'The request could not be completed');
    error.code = payload?.error?.code ?? 'REQUEST_FAILED';
    error.status = response.status;
    error.firstUsedAt = payload?.error?.firstUsedAt;
    if (error.code === 'UNAUTHENTICATED') clearSession();
    throw error;
  }
  return payload;
}

export async function listEvents(criteria = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ''}`);
}

export async function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export async function createBooking(input) {
  return request('/api/bookings', { method: 'POST', body: input });
}

export async function pay(reference, options = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: options,
  });
}

export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export async function getCancellationQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund`);
}

export async function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export async function listBookings() {
  const result = await request('/api/bookings');
  return result.bookings;
}

export async function joinWaitlist(tierId, quantity = 1) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export async function listWaitlistEntries() {
  return request('/api/waitlist');
}

export async function acceptWaitlistOffer(id) {
  return request(`/api/waitlist/${encodeURIComponent(id)}/accept`, { method: 'POST' });
}

export async function signup(input) {
  return request('/api/auth/signup', { method: 'POST', body: input });
}

export async function login(input) {
  return request('/api/auth/login', { method: 'POST', body: input });
}

export async function getCurrentUser() {
  const result = await request('/api/auth/me');
  return result.user;
}

export async function checkIn(code, eventId) {
  return request('/api/checkin', {
    method: 'POST',
    body: { code, eventId },
  });
}

export async function createEvent(input) {
  return request('/api/events', { method: 'POST', body: input });
}

export async function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: input,
  });
}

export async function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export async function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}
