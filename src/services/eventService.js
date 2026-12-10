import { newId } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

function requireUserId(userId) {
  return requireText(userId, 'Authenticated user');
}

function requireEventOwner(event, userId) {
  if (event.organizerId !== userId) {
    throw new DomainError('FORBIDDEN', 'Only the event organizer can change this event');
  }
}

function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return value;
}

function requireWholeNumber(value, field, min) {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

export function createEventService(repository) {
  return {
    async createEvent(input = {}, organizerId) {
      input = requireObject(input);
      const ownerId = requireUserId(organizerId);
      const startsAt = new Date(input.startsAt);
      if (Number.isNaN(startsAt.getTime())) {
        throw new DomainError('VALIDATION', 'startsAt must be a valid date');
      }

      const event = {
        id: newId(),
        organizerId: ownerId,
        title: requireText(input.title, 'Title'),
        city: requireText(input.city, 'City'),
        venue: input.venue === undefined ? '' : String(input.venue).trim(),
        startsAt: startsAt.toISOString(),
        status: 'draft',
        tierIds: [],
      };
      return repository.createEvent(event);
    },

    async addTier(eventId, input = {}, organizerId) {
      input = requireObject(input);
      const ownerId = requireUserId(organizerId);
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireEventOwner(event, ownerId);

      const tier = {
        id: newId(),
        eventId,
        name: requireText(input.name, 'Tier name'),
        priceCents: requireWholeNumber(input.priceCents, 'priceCents', 0),
        capacity: requireWholeNumber(input.capacity, 'capacity', 1),
        sold: 0,
      };
      event.tierIds.push(tier.id);
      await repository.updateEvent(event);
      return { ...(await repository.createTier(tier)), seatsLeft: tier.capacity };
    },

    async publishEvent(eventId, organizerId) {
      const ownerId = requireUserId(organizerId);
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireEventOwner(event, ownerId);
      if ((await repository.listTiersForEvent(eventId)).length === 0) {
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
      }
      event.status = 'published';
      return repository.updateEvent(event);
    },

    async unpublishEvent(eventId, organizerId) {
      const ownerId = requireUserId(organizerId);
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireEventOwner(event, ownerId);
      event.status = 'draft';
      return repository.updateEvent(event);
    },

    async getEvent(eventId, requesterId) {
      const event = await repository.getEvent(eventId);
      if (!event || (event.status !== 'published' && event.organizerId !== requesterId)) return undefined;
      return {
        ...event,
        tiers: (await repository.listTiersForEvent(eventId)).map((tier) => ({
          ...tier,
          seatsLeft: tier.capacity - tier.sold,
        })),
      };
    },

    async listMyEvents(organizerId) {
      const ownerId = requireUserId(organizerId);
      const events = (await repository.listEvents()).filter((event) => event.organizerId === ownerId);
      return Promise.all(events.map(async (event) => ({
        ...event,
        tiers: (await repository.listTiersForEvent(event.id)).map((tier) => ({
          ...tier,
          seatsLeft: tier.capacity - tier.sold,
        })),
      })));
    },

    async searchEvents(criteria = {}, sortBy = 'date') {
      const events = (await repository.listEvents()).filter((event) => event.status === 'published');
      const summaries = await Promise.all(events.map(async (event) =>
        summarizeEvent(event, await repository.listTiersForEvent(event.id))));
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}