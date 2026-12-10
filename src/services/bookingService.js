import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { newId, referenceCode } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { createSeatService } from './seatService.js';
import { createWaitlistService } from './waitlistService.js';

export const MAX_TICKETS_PER_BOOKING = 10;
export const BOOKING_HOLD_MS = 10 * 60 * 1000;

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

export function createBookingService(
  repository,
  paymentGateway,
  { clock = systemClock, seatService, waitlistService, bookingHoldMs = BOOKING_HOLD_MS } = {},
) {
  const seats = seatService ?? createSeatService(repository);
  const waitlist = waitlistService ?? createWaitlistService(repository, { seatService: seats, clock });

  async function getCancellationQuote(reference, userId) {
    const attendeeId = requireUserId(userId);
    const booking = await repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    requireBookingOwner(booking, attendeeId);
    if (booking.status === 'pending') return { refundAmountCents: 0 };
    if (booking.status !== 'paid') {
      assertTransition(booking.status, 'cancelled');
    }
    const tier = await repository.getTier(booking.tierId);
    const event = tier ? await repository.getEvent(tier.eventId) : undefined;
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return {
      refundAmountCents: calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: clock.now(),
      }),
    };
  }

  return {
    async listBookings(userId) {
      const bookings = await repository.listBookingsForUser(requireUserId(userId));
      return Promise.all(bookings.map(async (booking) => {
        const tier = await repository.getTier(booking.tierId);
        const event = tier ? await repository.getEvent(tier.eventId) : undefined;
        return {
          ...booking,
          ...(booking.status === 'paid' ? {
            ticketToken: signTicketToken(booking.reference, { now: clock.now() }),
          } : {}),
          tierName: tier?.name,
          eventId: event?.id,
          eventTitle: event?.title,
          startsAt: event?.startsAt,
          ...(event ? {
            event: {
              title: event.title,
              city: event.city,
              venue: event.venue,
              startsAt: event.startsAt,
            },
          } : {}),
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
        createdAt: new Date(clock.now()).toISOString(),
      });
    },

    async payBooking(reference, userId, options = {}) {
      const { decline = false } = requireObject(options);
      const attendeeId = requireUserId(userId);
      const booking = await repository.getBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireBookingOwner(booking, attendeeId);
      if (booking.expiredAt) {
        throw new DomainError('BOOKING_EXPIRED', 'The booking hold has expired');
      }

      const now = clock.now();
      const cutoff = now - bookingHoldMs;
      if (booking.status === 'pending' && Date.parse(booking.createdAt) < cutoff) {
        const expired = await repository.expirePendingBooking(
          reference,
          new Date(cutoff).toISOString(),
          new Date(now).toISOString(),
        );
        if (expired) {
          await seats.releaseSeats(booking.tierId, booking.quantity);
          await waitlist.offerAvailableSeats(booking.tierId);
        }
        throw new DomainError('BOOKING_EXPIRED', 'The booking hold has expired');
      }
      assertTransition(booking.status, 'paid');

      const result = await paymentGateway.charge({ amountCents: booking.amountCents, decline: decline === true });
      if (!result.success) throw new DomainError('PAYMENT_DECLINED', 'Mock payment was declined');

      if (!await repository.compareAndSetBookingStatus(reference, 'pending', 'paid')) {
        throw new DomainError('INVALID_TRANSITION', 'The booking can no longer be paid');
      }
      return repository.getBookingByReference(reference);
    },

    getCancellationQuote,

    async cancelBooking(reference, userId) {
      const attendeeId = requireUserId(userId);
      const booking = await repository.getBookingByReference(reference);
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      requireBookingOwner(booking, attendeeId);

      const quote = await getCancellationQuote(reference, attendeeId);
      const expectedStatus = booking.status;
      const nextStatus = quote.refundAmountCents > 0 ? 'refunded' : 'cancelled';
      assertTransition(expectedStatus, nextStatus);
      if (!await repository.compareAndSetBookingStatus(reference, expectedStatus, nextStatus)) {
        throw new DomainError('INVALID_TRANSITION', 'The booking can no longer be cancelled');
      }

      if (expectedStatus === 'paid') {
        let refundResult;
        try {
          refundResult = await paymentGateway.refund({
            amountCents: quote.refundAmountCents,
            reference: booking.reference,
          });
        } catch (error) {
          await repository.compareAndSetBookingStatus(reference, nextStatus, expectedStatus);
          throw error;
        }
        if (!refundResult?.success) {
          await repository.compareAndSetBookingStatus(reference, nextStatus, expectedStatus);
          throw new DomainError('PAYMENT_REFUND_FAILED', 'The refund could not be completed');
        }
      }

      await seats.releaseSeats(booking.tierId, booking.quantity);
      await waitlist.offerAvailableSeats(booking.tierId);
      return {
        ...(await repository.getBookingByReference(reference)),
        refundAmountCents: quote.refundAmountCents,
      };
    },
  };
}