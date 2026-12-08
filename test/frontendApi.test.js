import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBooking, getEvent, listEvents, pay } from '../public/js/api.js';
import { formatMoney } from '../public/js/ui.js';

describe('mock frontend API', () => {
  it('searches and sorts published event summaries', async () => {
    const jazz = await listEvents({ q: 'JAZZ' });
    assert.deepEqual(jazz.map((event) => event.id), ['abuja-jazz-night']);

    const lagos = await listEvents({ city: 'lagos', maxPriceCents: 250000, sort: 'price' });
    assert.deepEqual(lagos.map((event) => event.id), ['lagos-design-summit']);
  });

  it('creates pending bookings, preserves them after a declined payment, then pays', async () => {
    const event = await getEvent('lagos-design-summit');
    const tier = event.tiers.find((item) => item.id === 'lagos-early-bird');
    const before = tier.sold;
    const booking = await createBooking({ tierId: tier.id, quantity: 2 });

    assert.equal(booking.status, 'pending');
    assert.equal(booking.amountCents, 500000);
    await assert.rejects(pay(booking.reference, { decline: true }), (error) =>
      error.code === 'PAYMENT_DECLINED');

    const paid = await pay(booking.reference);
    assert.equal(paid.status, 'paid');
    assert.equal((await getEvent(event.id)).tiers.find((item) => item.id === tier.id).sold, before + 2);
  });

  it('formats whole-cent prices as naira without decimal fractions', () => {
    assert.equal(formatMoney(250000), '₦2,500');
  });
});
