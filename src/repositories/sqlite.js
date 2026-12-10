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
    expiredAt: row.expired_at,
    checkedInAt: row.check_in_at,
  };
}

function userFromRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name ?? '',
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
  };
}

function waitlistEntryFromRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    offerExpiresAt: row.offer_expires_at,
  };
}

function inTransaction(database, operation) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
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
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
    `).run(user.id, user.name ?? '', user.email, user.passwordHash, user.role);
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

  close() {
    this.database.close();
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

  async releaseSeats(tierId, quantity) {
    const result = this.database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold - ?
      WHERE id = ? AND sold >= ?
    `).run(quantity, tierId, quantity);
    return result.changes > 0;
  }

  async createBooking(booking) {
    this.#ensureUser(booking.userId);
    booking.expiredAt ??= null;
    this.database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, tier_id, quantity, amount_cents, status, created_at, expired_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt,
      booking.expiredAt ?? null,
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
      SET user_id = ?, tier_id = ?, quantity = ?, amount_cents = ?, status = ?,
        created_at = ?, expired_at = ?
      WHERE reference = ?
    `).run(
      booking.userId,
      booking.tierId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.createdAt,
      booking.expiredAt ?? null,
      booking.reference,
    );
    return this.getBookingByReference(booking.reference);
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const result = this.database.prepare(`
      UPDATE bookings SET status = ? WHERE reference = ? AND status = ?
    `).run(nextStatus, reference, expectedStatus);
    return result.changes > 0;
  }

  async checkInPaidBooking(reference, eventId, checkedInAt) {
    const result = this.database.prepare(`
      UPDATE bookings
      SET status = 'checked_in', check_in_at = ?
      WHERE reference = ? AND status = 'paid'
        AND EXISTS (
          SELECT 1 FROM ticket_tiers
          WHERE ticket_tiers.id = bookings.tier_id AND ticket_tiers.event_id = ?
        )
    `).run(checkedInAt, reference, eventId);
    return result.changes === 1;
  }

  async listExpiredPendingBookings(cutoff) {
    return this.database.prepare(`
      SELECT * FROM bookings
      WHERE status = 'pending' AND created_at < ?
      ORDER BY created_at, rowid
    `).all(cutoff).map(bookingFromRow);
  }

  async expirePendingBooking(reference, cutoff, expiredAt) {
    const result = this.database.prepare(`
      UPDATE bookings SET status = 'cancelled', expired_at = ?
      WHERE reference = ? AND status = 'pending' AND created_at < ?
    `).run(expiredAt, reference, cutoff);
    return result.changes > 0;
  }

  async joinWaitlist(entry) {
    return inTransaction(this.database, () => {
      const tier = this.database.prepare(
        'SELECT sold, capacity FROM ticket_tiers WHERE id = ?',
      ).get(entry.tierId);
      if (!tier) return { status: 'not_found' };

      const activeEntry = this.database.prepare(`
        SELECT id FROM waitlist_entries
        WHERE tier_id = ? AND user_id = ? AND status IN ('queued', 'offered')
      `).get(entry.tierId, entry.userId);
      if (activeEntry) return { status: 'already_on_waitlist' };
      if (tier.sold < tier.capacity) return { status: 'not_sold_out' };

      this.#ensureUser(entry.userId);
      this.database.prepare(`
        INSERT INTO waitlist_entries (
          id, tier_id, user_id, quantity, status, created_at, offer_expires_at
        ) VALUES (?, ?, ?, ?, 'queued', ?, NULL)
      `).run(entry.id, entry.tierId, entry.userId, entry.quantity, entry.createdAt);
      return { status: 'joined', entry };
    });
  }

  async getWaitlistEntry(id) {
    return waitlistEntryFromRow(this.database.prepare(
      'SELECT * FROM waitlist_entries WHERE id = ?',
    ).get(id));
  }

  async listActiveWaitlistEntriesForUser(userId) {
    return this.database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE user_id = ? AND status IN ('queued', 'offered')
      ORDER BY created_at, rowid
    `).all(userId).map(waitlistEntryFromRow);
  }

  async offerNextWaitlistEntry(tierId, offerExpiresAt) {
    return inTransaction(this.database, () => {
      const activeOffer = this.database.prepare(`
        SELECT id FROM waitlist_entries WHERE tier_id = ? AND status = 'offered'
      `).get(tierId);
      if (activeOffer) return undefined;

      const tier = this.database.prepare(
        'SELECT sold, capacity FROM ticket_tiers WHERE id = ?',
      ).get(tierId);
      if (!tier) return undefined;
      const row = this.database.prepare(`
        SELECT * FROM waitlist_entries
        WHERE tier_id = ? AND status = 'queued'
        ORDER BY created_at, rowid
        LIMIT 1
      `).get(tierId);
      if (!row || tier.capacity - tier.sold < row.quantity) return undefined;

      const held = this.database.prepare(`
        UPDATE ticket_tiers SET sold = sold + ?
        WHERE id = ? AND sold + ? <= capacity
      `).run(row.quantity, tierId, row.quantity);
      if (held.changes !== 1) return undefined;

      const offered = this.database.prepare(`
        UPDATE waitlist_entries
        SET status = 'offered', offer_expires_at = ?
        WHERE id = ? AND status = 'queued'
      `).run(offerExpiresAt, row.id);
      if (offered.changes !== 1) throw new Error('Waitlist entry changed while creating an offer');
      return waitlistEntryFromRow(this.database.prepare(
        'SELECT * FROM waitlist_entries WHERE id = ?',
      ).get(row.id));
    });
  }

  async listExpiredWaitlistOffers(now) {
    return this.database.prepare(`
      SELECT * FROM waitlist_entries
      WHERE status = 'offered' AND offer_expires_at <= ?
      ORDER BY offer_expires_at, created_at, id
    `).all(now).map(waitlistEntryFromRow);
  }

  async expireWaitlistOffer(id, now) {
    return inTransaction(this.database, () => {
      const row = this.database.prepare(`
        SELECT * FROM waitlist_entries
        WHERE id = ? AND status = 'offered' AND offer_expires_at <= ?
      `).get(id, now);
      if (!row) return undefined;

      const expired = this.database.prepare(`
        UPDATE waitlist_entries SET status = 'expired'
        WHERE id = ? AND status = 'offered' AND offer_expires_at <= ?
      `).run(id, now);
      if (expired.changes !== 1) return undefined;

      const released = this.database.prepare(`
        UPDATE ticket_tiers SET sold = sold - ?
        WHERE id = ? AND sold >= ?
      `).run(row.quantity, row.tier_id, row.quantity);
      if (released.changes !== 1) throw new Error('Cannot release seats held by an expired offer');
      return waitlistEntryFromRow({ ...row, status: 'expired' });
    });
  }

  async acceptWaitlistOffer(id, userId, booking, now) {
    return inTransaction(this.database, () => {
      const row = this.database.prepare(
        'SELECT * FROM waitlist_entries WHERE id = ? AND user_id = ?',
      ).get(id, userId);
      if (!row) return { status: 'not_found' };
      if (row.status !== 'offered') return { status: 'not_offered' };
      if (!row.offer_expires_at || row.offer_expires_at <= now) return { status: 'expired' };

      const accepted = this.database.prepare(`
        UPDATE waitlist_entries SET status = 'accepted'
        WHERE id = ? AND user_id = ? AND status = 'offered' AND offer_expires_at > ?
      `).run(id, userId, now);
      if (accepted.changes !== 1) return { status: 'expired' };

      this.database.prepare(`
        INSERT INTO bookings (
          id, reference, user_id, tier_id, quantity, amount_cents, status, created_at, expired_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.createdAt,
        booking.expiredAt ?? null,
      );
      return { status: 'accepted', booking };
    });
  }
}
