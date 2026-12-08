import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';

export const MAX_TICKETS_PER_BOOKING = 10;

function requireUserId(userId) {
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new DomainError('VALIDATION', 'Authenticated user is required');
  }
  return userId.trim();
}

function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return value;
}

function requireBookingOwner(booking, userId) {
  if (booking.userId !== userId) throw new DomainError('NOT_FOUND', 'Booking not found');
}

export function createBookingService(repository, paymentGateway) {
  return {
    async listBookings(userId) {
      const bookings = await repository.listBookingsForUser(requireUserId(userId));
      return Promise.all(bookings.map(async (booking) => {
        const tier = await repository.getTier(booking.tierId);
        const event = tier ? await repository.getEvent(tier.eventId) : undefined;
        return {
          ...booking,
          tierName: tier?.name,
          eventId: event?.id,
          eventTitle: event?.title,
          startsAt: event?.startsAt,
        };
      }));
    },

    async getBooking(reference, userId) {
      const attendeeId = requireUserId(userId);
      const booking = await repository.getBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireBookingOwner(booking, attendeeId);
      return booking;
    },

    async bookTickets(input = {}, userId) {
      input = requireObject(input);
      const attendeeId = requireUserId(userId);
      const tier = await repository.getTier(input.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.getEvent(tier.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      if (event.status !== 'published') throw new DomainError('INVALID_STATE', 'Event is not published');
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_TICKETS_PER_BOOKING) {
        throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`);
      }

      const amountCents = tier.priceCents * input.quantity;
      if (!Number.isSafeInteger(amountCents)) {
        throw new DomainError('VALIDATION', 'Booking amount must be a whole number of cents');
      }
      if (!await repository.reserveSeats(tier.id, input.quantity)) {
        const currentTier = await repository.getTier(tier.id);
        if (!currentTier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
        const seatsLeft = currentTier.capacity - currentTier.sold;
        const message = seatsLeft === 0
          ? `${currentTier.name} is sold out`
          : `Only ${seatsLeft} ticket(s) left in ${currentTier.name}`;
        throw new DomainError('SOLD_OUT', message, { seatsLeft });
      }

      let reference;
      do {
        reference = referenceCode();
      } while (await repository.getBookingByReference(reference));

      return repository.createBooking({
        id: newId(),
        reference,
        userId: attendeeId,
        tierId: tier.id,
        quantity: input.quantity,
        amountCents,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
    },

    async payBooking(reference, userId, options = {}) {
      const { decline = false } = requireObject(options);
      const attendeeId = requireUserId(userId);
      const booking = await repository.getBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireBookingOwner(booking, attendeeId);
      assertTransition(booking.status, 'paid');

      const result = await paymentGateway.charge({ amountCents: booking.amountCents, decline: decline === true });
      if (!result.success) throw new DomainError('PAYMENT_DECLINED', 'Mock payment was declined');

      booking.status = 'paid';
      return repository.updateBooking(booking);
    },

    async cancelBooking(reference, userId) {
      const attendeeId = requireUserId(userId);
      const booking = await repository.getBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireBookingOwner(booking, attendeeId);
      if (booking.status !== 'pending') {
        assertTransition(booking.status, 'cancelled');
        throw new DomainError('INVALID_TRANSITION', `A ${booking.status} booking cannot be cancelled`);
      }
      assertTransition(booking.status, 'cancelled');

      const tier = await repository.getTier(booking.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      tier.sold -= booking.quantity;
      booking.status = 'cancelled';
      await repository.updateTier(tier);
      return repository.updateBooking(booking);
    },
  };
}