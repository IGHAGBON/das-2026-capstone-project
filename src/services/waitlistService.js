import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from './seatService.js';

export const WAITLIST_OFFER_MS = 10 * 60 * 1000;
const MAX_WAITLIST_QUANTITY = 10;

function requireUserId(userId) {
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new DomainError('VALIDATION', 'Authenticated user is required');
  }
  return userId.trim();
}

function requireWaitlistInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  if (typeof input.tierId !== 'string' || input.tierId.trim() === '') {
    throw new DomainError('VALIDATION', 'tierId is required');
  }
  const quantity = input.quantity ?? 1;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_WAITLIST_QUANTITY) {
    throw new DomainError(
      'VALIDATION',
      `quantity must be between 1 and ${MAX_WAITLIST_QUANTITY}`,
    );
  }
  return { tierId: input.tierId.trim(), quantity };
}

function isoTime(timestamp) {
  return new Date(timestamp).toISOString();
}

export function createWaitlistService(
  repository,
  { seatService = createSeatService(repository), clock = systemClock, offerTimeMs = WAITLIST_OFFER_MS } = {},
) {
  async function expireDueOffers(now, tierId) {
    const nowIso = isoTime(now);
    const candidates = await repository.listExpiredWaitlistOffers(nowIso);
    const expiredTiers = new Set();
    let count = 0;
    for (const candidate of candidates) {
      if (tierId && candidate.tierId !== tierId) continue;
      const expired = await seatService.releaseExpiredOffer(candidate.id, nowIso);
      if (!expired) continue;
      count += 1;
      expiredTiers.add(expired.tierId);
    }
    return { count, tiers: expiredTiers };
  }

  async function offerAvailableSeats(tierId) {
    const now = clock.now();
    await expireDueOffers(now, tierId);
    return repository.offerNextWaitlistEntry(tierId, isoTime(now + offerTimeMs));
  }

  async function acceptOffer(entryId, userId) {
    const attendeeId = requireUserId(userId);
    const entry = await repository.getWaitlistEntry(entryId);
    if (!entry || entry.userId !== attendeeId) {
      throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
    }
    if (entry.status !== 'offered') {
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      throw new DomainError('INVALID_STATE', 'This waitlist entry has no active offer');
    }

    const tier = await repository.getTier(entry.tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    const nowIso = isoTime(clock.now());
    if (entry.offerExpiresAt <= nowIso) {
      await seatService.releaseExpiredOffer(entry.id, nowIso);
      await offerAvailableSeats(entry.tierId);
      throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
    }

    const amountCents = tier.priceCents * entry.quantity;
    if (!Number.isSafeInteger(amountCents)) {
      throw new DomainError('VALIDATION', 'Booking amount must be a whole number of cents');
    }

    let reference;
    do {
      reference = referenceCode();
    } while (await repository.getBookingByReference(reference));

    const booking = {
      id: newId(),
      reference,
      userId: attendeeId,
      tierId: entry.tierId,
      quantity: entry.quantity,
      amountCents,
      status: 'pending',
      createdAt: nowIso,
    };
    const result = await repository.acceptWaitlistOffer(entry.id, attendeeId, booking, nowIso);
    if (result.status === 'expired') {
      await seatService.releaseExpiredOffer(entry.id, isoTime(clock.now()));
      await offerAvailableSeats(entry.tierId);
      throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
    }
    if (result.status === 'not_found') {
      throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
    }
    if (result.status !== 'accepted') {
      throw new DomainError('INVALID_STATE', 'This waitlist entry has no active offer');
    }

    await offerAvailableSeats(entry.tierId);
    return result.booking;
  }

  return {
    async joinWaitlist(input, userId) {
      const attendeeId = requireUserId(userId);
      const { tierId, quantity } = requireWaitlistInput(input);
      const entry = {
        id: newId(),
        tierId,
        userId: attendeeId,
        quantity,
        status: 'queued',
        createdAt: isoTime(clock.now()),
        offerExpiresAt: null,
      };
      const result = await repository.joinWaitlist(entry);
      if (result.status === 'not_found') throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (result.status === 'not_sold_out') {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }
      if (result.status === 'already_on_waitlist') {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }
      return result.entry;
    },

    async listWaitlistEntries(userId) {
      const attendeeId = requireUserId(userId);
      const entries = await repository.listActiveWaitlistEntriesForUser(attendeeId);
      return Promise.all(entries.map(async (entry) => {
        const tier = await repository.getTier(entry.tierId);
        const event = tier ? await repository.getEvent(tier.eventId) : undefined;
        return {
          ...entry,
          tierName: tier?.name,
          eventId: event?.id,
          eventTitle: event?.title,
        };
      }));
    },

    acceptOffer,
    offerAvailableSeats,

    async expireOffers() {
      const { count, tiers } = await expireDueOffers(clock.now());
      for (const tierId of tiers) await offerAvailableSeats(tierId);
      return count;
    },
  };
}
