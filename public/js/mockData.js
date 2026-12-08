export const events = [
  {
    id: 'lagos-design-summit',
    title: 'Lagos Design & Tech Summit',
    city: 'Lagos',
    venue: 'Landmark Centre',
    startsAt: '2027-01-23T09:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'lagos-early-bird', eventId: 'lagos-design-summit', name: 'Early bird', priceCents: 250000, capacity: 120, sold: 32 },
      { id: 'lagos-general', eventId: 'lagos-design-summit', name: 'General admission', priceCents: 400000, capacity: 300, sold: 118 },
    ],
  },
  {
    id: 'abuja-jazz-night',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'The Courtyard',
    startsAt: '2027-02-06T18:30:00.000Z',
    status: 'published',
    tiers: [
      { id: 'abuja-general', eventId: 'abuja-jazz-night', name: 'General', priceCents: 850000, capacity: 80, sold: 80 },
      { id: 'abuja-vip', eventId: 'abuja-jazz-night', name: 'VIP table', priceCents: 1500000, capacity: 24, sold: 8 },
    ],
  },
  {
    id: 'ibadan-book-fair',
    title: 'Ibadan Independent Book Fair',
    city: 'Ibadan',
    venue: 'Cocoa House',
    startsAt: '2027-03-13T10:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'ibadan-day-pass', eventId: 'ibadan-book-fair', name: 'Day pass', priceCents: 50000, capacity: 150, sold: 41 },
      { id: 'ibadan-workshop', eventId: 'ibadan-book-fair', name: 'Workshop add-on', priceCents: 180000, capacity: 30, sold: 30 },
    ],
  },
  {
    id: 'lagos-supper-club',
    title: 'Lagos Supper Club: New Roots',
    city: 'Lagos',
    venue: 'The Greenhouse',
    startsAt: '2027-04-02T17:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'supper-club-seat', eventId: 'lagos-supper-club', name: 'Dinner seat', priceCents: 2500000, capacity: 36, sold: 11 },
    ],
  },
];
