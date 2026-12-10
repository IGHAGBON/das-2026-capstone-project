import { DomainError } from '../domain/errors.js';
import { optionalUser, requireRole, requireUser } from './guards.js';

function queryBoolean(value, field) {
  if (value === null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new DomainError('VALIDATION', `${field} must be true or false`);
}

function searchCriteria(url) {
  const maxPrice = url.searchParams.get('maxPriceCents');
  return {
    q: url.searchParams.get('q') ?? undefined,
    city: url.searchParams.get('city') ?? undefined,
    from: url.searchParams.get('from') ?? undefined,
    to: url.searchParams.get('to') ?? undefined,
    maxPriceCents: maxPrice === null ? undefined : /^\d+$/.test(maxPrice) ? Number(maxPrice) : Number.NaN,
    onlyAvailable: queryBoolean(url.searchParams.get('onlyAvailable'), 'onlyAvailable'),
  };
}

function pageNumber(value, field, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new DomainError('VALIDATION', `${field} must be a whole number`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < (field === 'limit' ? 1 : 0) || parsed > maximum) {
    throw new DomainError('VALIDATION', `${field} is out of range`);
  }
  return parsed;
}

function paymentOptions(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  if (body.paymentToken === undefined) return body;
  if (body.paymentToken !== 'tok_success' && body.paymentToken !== 'tok_declined') {
    throw new DomainError('VALIDATION', 'paymentToken must be tok_success or tok_declined');
  }
  return { decline: body.paymentToken === 'tok_declined' };
}

export function registerApiRoutes(router, { eventService, bookingService, waitlistService, checkinService }) {
  router.post('/api/checkin', async ({ request, body }) => {
    requireRole(requireUser(request), 'staff');
    return { body: await checkinService.checkIn(body) };
  });

  router.post('/api/events', async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(body, requireRole(requireUser(request), 'organizer').id),
  }));

  router.get('/api/my/events', async ({ request }) => ({
    body: {
      events: await eventService.listMyEvents(requireRole(requireUser(request), 'organizer').id),
    },
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(params.id, body, requireRole(requireUser(request), 'organizer').id),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    body: await eventService.publishEvent(params.id, requireRole(requireUser(request), 'organizer').id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    body: await eventService.unpublishEvent(params.id, requireRole(requireUser(request), 'organizer').id),
  }));

  router.get('/api/events/:id', async ({ request, params }) => {
    const event = await eventService.getEvent(params.id, optionalUser(request)?.id);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return { body: event };
  });

  router.get('/api/events', async ({ url }) => {
    const events = await eventService.searchEvents(
      searchCriteria(url),
      url.searchParams.get('sort') ?? 'date',
    );
    if (!url.searchParams.has('limit') && !url.searchParams.has('offset')) return { body: events };
    const limit = pageNumber(url.searchParams.get('limit'), 'limit', 20, 100);
    const offset = pageNumber(url.searchParams.get('offset'), 'offset', 0);
    return { body: { events: events.slice(offset, offset + limit), total: events.length, limit, offset } };
  });

  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.bookTickets(body, requireRole(requireUser(request), 'attendee').id),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    body: {
      bookings: await bookingService.listBookings(requireRole(requireUser(request), 'attendee').id),
    },
  }));

  router.get('/api/bookings/:reference/refund', async ({ request, params }) => ({
    body: await bookingService.getCancellationQuote(
      params.reference,
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    body: await bookingService.getBooking(
      params.reference,
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    body: await bookingService.payBooking(
      params.reference,
      requireRole(requireUser(request), 'attendee').id,
      paymentOptions(body),
    ),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    body: await bookingService.cancelBooking(
      params.reference,
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));

  router.post('/api/waitlist', async ({ request, body }) => ({
    status: 201,
    body: await waitlistService.joinWaitlist(
      body,
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));

  router.get('/api/waitlist', async ({ request }) => ({
    body: await waitlistService.listWaitlistEntries(
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));

  router.post('/api/waitlist/:id/accept', async ({ request, params }) => ({
    status: 201,
    body: await waitlistService.acceptOffer(
      params.id,
      requireRole(requireUser(request), 'attendee').id,
    ),
  }));
}