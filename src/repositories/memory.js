export class MemoryRepository {
  #events = new Map();
  #tiers = new Map();
  #bookings = new Map();
  #bookingsByReference = new Map();
  #users = new Map();
  #usersByEmail = new Map();

  async createUser(user) {
    if (this.#usersByEmail.has(user.email)) throw new Error('Email already exists');
    this.#users.set(user.id, user);
    this.#usersByEmail.set(user.email, user);
    return user;
  }

  async getUserByEmail(email) {
    return this.#usersByEmail.get(email);
  }

  async getUserById(id) {
    return this.#users.get(id);
  }

  async createEvent(event) {
    this.#events.set(event.id, event);
    return event;
  }

  async getEvent(id) {
    return this.#events.get(id);
  }

  async listEvents() {
    return [...this.#events.values()];
  }

  async updateEvent(event) {
    this.#events.set(event.id, event);
    return event;
  }

  async createTier(tier) {
    this.#tiers.set(tier.id, tier);
    return tier;
  }

  async getTier(id) {
    return this.#tiers.get(id);
  }

  async listTiersForEvent(eventId) {
    return [...this.#tiers.values()].filter((tier) => tier.eventId === eventId);
  }

  async updateTier(tier) {
    this.#tiers.set(tier.id, tier);
    return tier;
  }

  async reserveSeats(tierId, quantity) {
    const tier = this.#tiers.get(tierId);
    if (!tier || tier.sold + quantity > tier.capacity) return false;
    tier.sold += quantity;
    return true;
  }

  async createBooking(booking) {
    this.#bookings.set(booking.id, booking);
    this.#bookingsByReference.set(booking.reference, booking);
    return booking;
  }

  async getBookingByReference(reference) {
    return this.#bookingsByReference.get(reference);
  }

  async listBookingsForUser(userId) {
    return [...this.#bookings.values()]
      .filter((booking) => booking.userId === userId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async updateBooking(booking) {
    this.#bookings.set(booking.id, booking);
    this.#bookingsByReference.set(booking.reference, booking);
    return booking;
  }
}