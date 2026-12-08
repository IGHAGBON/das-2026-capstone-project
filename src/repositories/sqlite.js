import { createDatabase } from '../db/connection.js';

function eventFromRow(row, tierIds) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    status: row.status,
    tierIds,
  };
}

function tierFromRow(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
  };
}

function bookingFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
    createdAt: row.created_at,
  };
}

function userFromRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
  };
}

export class SQLiteRepository {
  constructor(database = createDatabase()) {
    this.database = database;
  }

  #ensureUser(userId) {
    this.database.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)').run(userId);
  }

  async createUser(user) {
    this.database.prepare(`
      INSERT INTO users (id, email, password_hash, role)
      VALUES (?, ?, ?, ?)
    `).run(user.id, user.email, user.passwordHash, user.role);
    return user;
  }

  async getUserByEmail(email) {
    return userFromRow(this.database.prepare('SELECT * FROM users WHERE email = ?').get(email));
  }

  async getUserById(id) {
    return userFromRow(this.database.prepare('SELECT * FROM users WHERE id = ?').get(id));
  }

  async createEvent(event) {
    this.#ensureUser(event.organizerId);
    this.database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.id,
      event.organizerId,
      event.title,
      event.city,
      event.venue,
      event.startsAt,
      event.status,
    );
    return event;
  }

  async getEvent(id) {
    const row = this.database.prepare('SELECT * FROM events WHERE id = ?').get(id);
    if (!row) return undefined;
    const tierIds = this.database.prepare(
      'SELECT id FROM ticket_tiers WHERE event_id = ? ORDER BY rowid',
    ).all(id)
      .map((tier) => tier.id);
    return eventFromRow(row, tierIds);
  }

  async listEvents() {
    const rows = this.database.prepare('SELECT id FROM events ORDER BY rowid').all();
    return Promise.all(rows.map(({ id }) => this.getEvent(id)));
  }

  async updateEvent(event) {
    this.#ensureUser(event.organizerId);
    this.database.prepare(`
      UPDATE events
      SET organizer_id = ?, title = ?, city = ?, venue = ?, starts_at = ?, status = ?
      WHERE id = ?
    `).run(
      event.organizerId,
      event.title,
      event.city,
      event.venue,
      event.startsAt,
      event.status,
      event.id,
    );
    return this.getEvent(event.id);
  }

  async createTier(tier) {
    this.database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
    return tier;
  }

  async getTier(id) {
    const row = this.database.prepare('SELECT * FROM ticket_tiers WHERE id = ?').get(id);
    return row ? tierFromRow(row) : undefined;
  }

  async listTiersForEvent(eventId) {
    return this.database.prepare(
      'SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid',
    ).all(eventId)
      .map(tierFromRow);
  }

  async updateTier(tier) {
    this.database.prepare(`
      UPDATE ticket_tiers
      SET event_id = ?, name = ?, price_cents = ?, capacity = ?, sold = ?
      WHERE id = ?
    `).run(tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id);
    return this.getTier(tier.id);
  }

  async reserveSeats(tierId, quantity) {
    const result = this.database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE id = ? AND sold + ? <= capacity
    `).run(quantity, tierId, quantity);
    return result.changes > 0;
  }

  async createBooking(booking) {
    this.#ensureUser(booking.userId);
    this.database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity, amount_cents, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt,
    );
    return booking;
  }

  async getBookingByReference(reference) {
    const row = this.database.prepare('SELECT * FROM bookings WHERE reference = ?').get(reference);
    return row ? bookingFromRow(row) : undefined;
  }

  async listBookingsForUser(userId) {
    return this.database.prepare(
      'SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, rowid DESC',
    ).all(userId)
      .map(bookingFromRow);
  }

  async updateBooking(booking) {
    this.database.prepare(`
      UPDATE bookings
      SET user_id = ?, tier_id = ?, quantity = ?, amount_cents = ?, status = ?, created_at = ?
      WHERE reference = ?
    `).run(
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt,
      booking.reference,
    );
    return this.getBookingByReference(booking.reference);
  }
}
