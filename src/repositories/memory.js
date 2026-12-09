export class MemoryRepository {
  #events = new Map();
  #tiers = new Map();
  #bookings = new Map();
  #bookingsByReference = new Map();
  #waitlistEntries = new Map();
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

  async releaseSeats(tierId, quantity) {
    const tier = this.#tiers.get(tierId);
    if (!tier || tier.sold < quantity) return false;
    tier.sold -= quantity;
    return true;
  }

  async createBooking(booking) {
    booking.expiredAt ??= null;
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

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const booking = this.#bookingsByReference.get(reference);
    if (!booking || booking.status !== expectedStatus) return false;
    booking.status = nextStatus;
    return true;
  }

  async checkInPaidBooking(reference, eventId, checkedInAt) {
    const booking = this.#bookingsByReference.get(reference);
    if (!booking || booking.status !== 'paid') return false;
    const tier = this.#tiers.get(booking.tierId);
    if (!tier || tier.eventId !== eventId) return false;
    booking.status = 'checked_in';
    booking.checkedInAt = checkedInAt;
    return true;
  }

  async listExpiredPendingBookings(cutoff) {
    return [...this.#bookings.values()].filter(
      (booking) => booking.status === 'pending' && booking.createdAt < cutoff,
    );
  }

  async expirePendingBooking(reference, cutoff, expiredAt) {
    const booking = this.#bookingsByReference.get(reference);
    if (!booking || booking.status !== 'pending' || booking.createdAt >= cutoff) return false;
    booking.status = 'cancelled';
    booking.expiredAt = expiredAt;
    return true;
  }

  async joinWaitlist(entry) {
    const tier = this.#tiers.get(entry.tierId);
    if (!tier) return { status: 'not_found' };
    const alreadyActive = [...this.#waitlistEntries.values()].some(
      (existing) => existing.tierId === entry.tierId
        && existing.userId === entry.userId
        && (existing.status === 'queued' || existing.status === 'offered'),
    );
    if (alreadyActive) return { status: 'already_on_waitlist' };
    if (tier.sold < tier.capacity) return { status: 'not_sold_out' };
    this.#waitlistEntries.set(entry.id, entry);
    return { status: 'joined', entry };
  }

  async getWaitlistEntry(id) {
    return this.#waitlistEntries.get(id);
  }

  async listActiveWaitlistEntriesForUser(userId) {
    return [...this.#waitlistEntries.values()]
      .filter((entry) => entry.userId === userId
        && (entry.status === 'queued' || entry.status === 'offered'))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async offerNextWaitlistEntry(tierId, offerExpiresAt) {
    const tier = this.#tiers.get(tierId);
    if (!tier || [...this.#waitlistEntries.values()].some(
      (entry) => entry.tierId === tierId && entry.status === 'offered',
    )) return undefined;

    const entry = [...this.#waitlistEntries.values()]
      .filter((item) => item.tierId === tierId && item.status === 'queued')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (!entry || tier.capacity - tier.sold < entry.quantity) return undefined;

    tier.sold += entry.quantity;
    entry.status = 'offered';
    entry.offerExpiresAt = offerExpiresAt;
    return entry;
  }

  async listExpiredWaitlistOffers(now) {
    return [...this.#waitlistEntries.values()].filter(
      (entry) => entry.status === 'offered' && entry.offerExpiresAt <= now,
    );
  }

  async expireWaitlistOffer(id, now) {
    const entry = this.#waitlistEntries.get(id);
    if (!entry || entry.status !== 'offered' || entry.offerExpiresAt > now) return undefined;
    const tier = this.#tiers.get(entry.tierId);
    if (!tier || tier.sold < entry.quantity) return undefined;
    entry.status = 'expired';
    tier.sold -= entry.quantity;
    return entry;
  }

  async acceptWaitlistOffer(id, userId, booking, now) {
    const entry = this.#waitlistEntries.get(id);
    if (!entry || entry.userId !== userId) return { status: 'not_found' };
    if (entry.status !== 'offered') return { status: 'not_offered' };
    if (entry.offerExpiresAt <= now) return { status: 'expired' };
    entry.status = 'accepted';
    booking.expiredAt ??= null;
    this.#bookings.set(booking.id, booking);
    this.#bookingsByReference.set(booking.reference, booking);
    return { status: 'accepted', booking };
  }
}