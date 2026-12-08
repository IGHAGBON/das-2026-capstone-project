import { listEvents } from '../api.js';
import { el, formatEventDate, formatMoney } from '../ui.js';

const form = document.querySelector('#event-filters');
const eventList = document.querySelector('#event-list');
const resultsStatus = document.querySelector('#results-status');

function readCriteria() {
  const formData = new FormData(form);
  const query = String(formData.get('q') ?? '').trim();
  const city = String(formData.get('city') ?? '').trim();
  const maxPriceValue = String(formData.get('maxPriceCents') ?? '').trim();
  return {
    q: query || undefined,
    city: city || undefined,
    maxPriceCents: maxPriceValue === '' ? undefined : Number(maxPriceValue),
    sort: String(formData.get('sort') ?? 'date'),
  };
}

function eventCard(event) {
  const price = event.minPriceCents === null
    ? 'No ticket tiers'
    : `From ${formatMoney(event.minPriceCents)}`;
  const availability = event.seatsLeft > 0
    ? `${event.seatsLeft} seats left`
    : 'Sold out';
  return el('article', { className: 'event-card' }, [
    el('div', { className: 'event-card-topline' }, [
      el('span', { className: 'event-city' }, event.city),
      el('span', { className: event.seatsLeft > 0 ? 'availability' : 'availability sold-out' }, availability),
    ]),
    el('h3', {}, el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}` }, event.title)),
    el('p', { className: 'event-date' }, formatEventDate(event.startsAt)),
    el('p', { className: 'event-venue' }, event.venue),
    el('div', { className: 'event-card-footer' }, [
      el('span', { className: 'event-price' }, price),
      el('a', {
        className: 'text-link',
        href: `/event.html?id=${encodeURIComponent(event.id)}`,
      }, 'View event'),
    ]),
  ]);
}

async function renderEvents() {
  resultsStatus.textContent = 'Finding events…';
  eventList.replaceChildren();
  try {
    const events = await listEvents(readCriteria());
    eventList.replaceChildren(...events.map(eventCard));
    resultsStatus.textContent = events.length === 1
      ? '1 event to explore'
      : `${events.length} events to explore`;
    if (events.length === 0) {
      eventList.append(el('p', { className: 'empty-state' }, 'No events match those filters. Try a different search.'));
    }
  } catch (error) {
    resultsStatus.textContent = error.message || 'Events could not be loaded.';
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  renderEvents();
});

renderEvents();
