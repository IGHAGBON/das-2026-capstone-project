import { cancelBooking, getCurrentUser, listBookings, pay } from '../api.js';
import { clearSession } from '../session.js';
import { el, formatEventDate, formatMoney } from '../ui.js';

const status = document.querySelector('#tickets-status');
const ticketList = document.querySelector('#ticket-list');

function showError(error) {
  status.textContent = error.message || 'Your tickets could not be loaded.';
  status.classList.add('error-message');
  ticketList.replaceChildren();
  if (error.code === 'UNAUTHENTICATED') {
    ticketList.append(el('a', {
      href: `/login.html?next=${encodeURIComponent('/tickets.html')}`,
      className: 'button button-primary',
    }, 'Sign in to view your tickets'));
  } else if (error.code === 'FORBIDDEN') {
    ticketList.append(el('a', { href: '/', className: 'text-link' }, 'Browse events'));
  }
}

function bookingCard(booking) {
  const card = el('article', { className: 'ticket-card' }, [
    el('div', { className: 'ticket-card-heading' }, [
      el('div', {}, [
        el('p', { className: 'eyebrow' }, booking.eventTitle ?? 'Event'),
        el('h2', {}, booking.tierName ?? 'Ticket'),
      ]),
      el('span', { className: `booking-status status-${booking.status}` }, booking.status),
    ]),
    booking.startsAt
      ? el('p', { className: 'muted-copy' }, formatEventDate(booking.startsAt))
      : el('p', { className: 'muted-copy' }, 'Event details are unavailable.'),
    el('div', { className: 'ticket-meta' }, [
      el('span', {}, `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'}`),
      el('strong', {}, formatMoney(booking.amountCents)),
    ]),
    el('p', { className: 'booking-reference-line' }, `Reference: ${booking.reference}`),
  ]);
  if (booking.eventId) {
    card.append(el('a', {
      className: 'text-link',
      href: `/event.html?id=${encodeURIComponent(booking.eventId)}`,
    }, 'View event'));
  }

  if (booking.status === 'pending') {
    const actions = el('div', { className: 'ticket-actions' });
    const payButton = el('button', { className: 'button button-primary', type: 'button' }, 'Pay now');
    const cancelButton = el('button', { className: 'button button-secondary', type: 'button' }, 'Cancel booking');
    payButton.addEventListener('click', () => runAction(payButton, async () => pay(booking.reference)));
    cancelButton.addEventListener('click', () => {
      if (window.confirm('Cancel this pending booking?')) {
        runAction(cancelButton, async () => cancelBooking(booking.reference));
      }
    });
    actions.append(payButton, cancelButton);
    card.append(actions);
  }
  return card;
}

async function runAction(button, action) {
  button.disabled = true;
  button.textContent = 'Please wait…';
  try {
    await action();
    await loadTickets();
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Try again';
    showError(error);
  }
}

async function loadTickets() {
  status.classList.remove('error-message');
  status.textContent = 'Loading your tickets…';
  ticketList.replaceChildren();
  try {
    const user = await getCurrentUser();
    if (user.role !== 'attendee') {
      const error = new Error('My tickets is available to attendee accounts.');
      error.code = 'FORBIDDEN';
      throw error;
    }
    const bookings = await listBookings();
    if (bookings.length === 0) {
      status.textContent = 'No bookings yet.';
      ticketList.append(el('a', { href: '/', className: 'button button-primary' }, 'Find an event'));
      return;
    }
    status.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'} in your account`;
    ticketList.replaceChildren(...bookings.map(bookingCard));
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') clearSession();
    showError(error);
  }
}

loadTickets();
