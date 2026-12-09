import { DomainError } from '../domain/errors.js';
import { requireRole, requireUser } from './guards.js';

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

export function registerApiRoutes(router, { eventService, bookingService, waitlistService, checkinService }) {
  router.post('/api/checkin', async ({ request, body }) => {
    requireRole(requireUser(request), 'staff');
    return { body: await checkinService.checkIn(body) };
  });

  router.post('/api/events', async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(body, requireRole(requireUser(request), 'organizer').id),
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

  router.get('/api/events/:id', async ({ params }) => {
    const event = await eventService.getEvent(params.id);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return { body: event };
  });

  router.get('/api/events', async ({ url }) => ({
    body: await eventService.searchEvents(searchCriteria(url), url.searchParams.get('sort') ?? 'date'),
  }));

  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.bookTickets(body, requireRole(requireUser(request), 'attendee').id),
  }));

  router.get('/api/bookings', async ({ request }) => ({
    body: await bookingService.listBookings(requireRole(requireUser(request), 'attendee').id),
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
      body,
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