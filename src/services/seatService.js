import { DomainError } from '../domain/errors.js';

export function createSeatService(repository) {
  return {
    async releaseSeats(tierId, quantity) {
      if (!await repository.releaseSeats(tierId, quantity)) {
        throw new DomainError('INVALID_STATE', 'Seats could not be released');
      }
    },

    async releaseExpiredOffer(entryId, now) {
      return repository.expireWaitlistOffer(entryId, now);
    },
  };
}
