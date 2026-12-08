import { assertTransition } from '../domain/bookingStateMachine.js';
import { systemClock } from '../lib/clock.js';
import { BOOKING_HOLD_MS } from '../services/bookingService.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';

export function createMaintenanceJob(options) {
  const { repository, clock = systemClock, bookingHoldMs = BOOKING_HOLD_MS } = options;
  const seatService = options.seatService ?? createSeatService(repository);
  const waitlistService = options.waitlistService
    ?? createWaitlistService(repository, { seatService, clock });

  return async function runMaintenance() {
    const expiredOffers = await waitlistService.expireOffers();
    const cutoff = new Date(clock.now() - bookingHoldMs).toISOString();
    const expiredBookings = await repository.listExpiredPendingBookings(cutoff);
    let cancelledBookings = 0;

    for (const booking of expiredBookings) {
      assertTransition(booking.status, 'cancelled');
      if (!await repository.expirePendingBooking(
        booking.reference,
        cutoff,
        new Date(clock.now()).toISOString(),
      )) continue;
      await seatService.releaseSeats(booking.tierId, booking.quantity);
      await waitlistService.offerAvailableSeats(booking.tierId);
      cancelledBookings += 1;
    }

    return { cancelledBookings, expiredOffers };
  };
}
