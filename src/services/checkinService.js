import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

function requireInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  if (typeof input.eventId !== 'string' || !input.eventId.trim()) {
    throw new DomainError('VALIDATION', 'eventId is required');
  }
  if (typeof input.code !== 'string' || !input.code.trim()) {
    throw new DomainError('VALIDATION', 'Ticket code is required');
  }
  return { eventId: input.eventId.trim(), code: input.code.trim() };
}

export function createCheckinService(repository, { clock = systemClock } = {}) {
  return {
    async checkIn(input) {
      const { eventId, code } = requireInput(input);
      const { bookingReference } = verifyTicketToken(code, { now: clock.now() });
      const checkedInAt = new Date(clock.now()).toISOString();

      if (await repository.checkInPaidBooking(bookingReference, eventId, checkedInAt)) {
        return { bookingReference, eventId, checkedInAt };
      }

      const booking = await repository.getBookingByReference(bookingReference);
      if (!booking) throw new DomainError('INVALID', 'Ticket code is invalid');
      const tier = await repository.getTier(booking.tierId);
      if (!tier || tier.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'Ticket is not valid for this event');
      }
      if (booking.status === 'checked_in') {
        throw new DomainError('DUPLICATE', 'Ticket was already checked in', {
          firstUsedAt: booking.checkedInAt,
        });
      }
      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('INVALID_STATE', 'Cancelled or refunded tickets cannot be checked in');
      }
      throw new DomainError('INVALID_STATE', 'Only paid tickets can be checked in');
    },
  };
}
