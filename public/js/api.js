import { events } from './mockData.js';

const bookings = new Map();
let nextBookingNumber = 1;
const SORT_OPTIONS = ['date', 'price', 'availability'];

function apiError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function eventSummaries() {
  return events
    .filter((event) => event.status === 'published')
    .map((event) => ({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      startsAt: event.startsAt,
      status: event.status,
      tierCount: event.tiers.length,
      minPriceCents: event.tiers.length ? Math.min(...event.tiers.map((tier) => tier.priceCents)) : null,
      seatsLeft: event.tiers.reduce((sum, tier) => sum + (tier.capacity - tier.sold), 0),
    }));
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareTitle(left, right) {
  return compareText(left.title.toLowerCase(), right.title.toLowerCase())
    || compareText(left.id, right.id);
}

function filterEvents(summaries, { q, city, maxPriceCents, onlyAvailable } = {}) {
  const query = q?.trim().toLowerCase();
  const wantedCity = city?.trim().toLowerCase();
  if (maxPriceCents !== undefined && (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)) {
    throw apiError('VALIDATION', 'maxPriceCents must be a whole number of cents');
  }
  return summaries.filter((event) => {
    if (query && !`${event.title} ${event.venue}`.toLowerCase().includes(query)) return false;
    if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;
    if (maxPriceCents !== undefined && (event.minPriceCents === null || event.minPriceCents > maxPriceCents)) {
      return false;
    }
    if (onlyAvailable && event.seatsLeft <= 0) return false;
    return true;
  });
}

function sortEvents(summaries, sortBy) {
  if (!SORT_OPTIONS.includes(sortBy)) {
    throw apiError('VALIDATION', `sort must be one of: ${SORT_OPTIONS.join(', ')}`);
  }
  const compare = {
    date: (left, right) => compareText(left.startsAt, right.startsAt) || compareTitle(left, right),
    price: (left, right) =>
      (left.minPriceCents ?? Infinity) - (right.minPriceCents ?? Infinity) || compareTitle(left, right),
    availability: (left, right) => right.seatsLeft - left.seatsLeft || compareTitle(left, right),
  }[sortBy];
  return [...summaries].sort(compare);
}

export async function listEvents(criteria = {}) {
  const { sort = 'date', ...filters } = criteria;
  return sortEvents(filterEvents(eventSummaries(), filters), sort);
}

export async function getEvent(eventId) {
  const event = events.find((item) => item.id === eventId && item.status === 'published');
  if (!event) return undefined;
  const { tiers, ...details } = event;
  return { ...details, tierIds: tiers.map((tier) => tier.id), tiers: tiers.map((tier) => ({ ...tier })) };
}

export async function createBooking({ tierId, quantity } = {}) {
  const event = events.find((item) => item.tiers.some((tier) => tier.id === tierId));
  const tier = event?.tiers.find((item) => item.id === tierId);
  if (!tier) throw apiError('NOT_FOUND', 'Ticket tier not found');
  if (event.status !== 'published') throw apiError('INVALID_STATE', 'Event is not published');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw apiError('VALIDATION', 'quantity must be between 1 and 10');
  }

  const seatsLeft = tier.capacity - tier.sold;
  if (seatsLeft < quantity) {
    throw apiError('SOLD_OUT', `${seatsLeft} ticket(s) left in ${tier.name}`);
  }

  const amountCents = tier.priceCents * quantity;
  if (!Number.isSafeInteger(amountCents)) {
    throw apiError('VALIDATION', 'Booking amount must be a whole number of cents');
  }

  const bookingNumber = nextBookingNumber;
  nextBookingNumber += 1;
  const booking = {
    id: `mock-booking-${bookingNumber}`,
    reference: `MOCK-${String(bookingNumber).padStart(6, '0')}`,
    userId: 'mock-attendee',
    tierId: tier.id,
    quantity,
    amountCents,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  tier.sold += quantity;
  bookings.set(booking.reference, booking);
  return { ...booking };
}

export async function pay(reference, { decline = false } = {}) {
  const booking = bookings.get(reference);
  if (!booking) throw apiError('NOT_FOUND', 'Booking not found');
  if (booking.status !== 'pending') throw apiError('INVALID_TRANSITION', `A ${booking.status} booking cannot be paid`);
  if (decline === true) throw apiError('PAYMENT_DECLINED', 'Mock payment was declined');

  booking.status = 'paid';
  return { ...booking };
}
