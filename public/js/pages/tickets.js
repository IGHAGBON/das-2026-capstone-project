import {
  acceptWaitlistOffer,
  cancelBooking,
  getCancellationQuote,
  getCurrentUser,
  listBookings,
  listWaitlistEntries,
  pay,
} from '../api.js';
import { clearSession } from '../session.js';
import { el, formatEventDate, formatMoney } from '../ui.js';
import { renderQrCode } from '../qr.js';

const status = document.querySelector('#tickets-status');
const ticketList = document.querySelector('#ticket-list');
let offerCountdownInterval;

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
  if (booking.status === 'paid' && booking.ticketToken) {
    const qrSection = el('section', { className: 'ticket-qr', 'aria-label': 'Ticket QR code' });
    const canvas = el('canvas', {
      width: 256,
      height: 256,
      role: 'img',
      'aria-label': `QR code for booking ${booking.reference}`,
    });
    try {
      renderQrCode(canvas, booking.ticketToken);
      qrSection.append(canvas, el('p', { className: 'muted-copy' }, 'Show this code at the door.'));
    } catch (error) {
      console.error('Ticket QR code could not be rendered:', error);
      qrSection.append(el('p', { className: 'error-message' }, 'Ticket QR code could not be rendered.'));
    }
    card.append(qrSection);
  }
  if (booking.eventId) {
    card.append(el('a', {
      className: 'text-link',
      href: `/event.html?id=${encodeURIComponent(booking.eventId)}`,
    }, 'View event'));
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const actions = el('div', { className: 'ticket-actions' });
    if (booking.status === 'pending') {
      const payButton = el('button', { className: 'button button-primary', type: 'button' }, 'Pay now');
      payButton.addEventListener('click', () => runAction(payButton, async () => pay(booking.reference)));
      actions.append(payButton);
    }
    const cancelButton = el('button', { className: 'button button-secondary', type: 'button' }, 'Cancel booking');
    cancelButton.addEventListener('click', () => cancelWithRefundPreview(cancelButton, booking));
    actions.append(cancelButton);
    card.append(actions);
  }
  return card;
}

function waitlistCard(entry) {
  const isOffered = entry.status === 'offered';
  const card = el('article', { className: 'ticket-card waitlist-card' }, [
    el('div', { className: 'ticket-card-heading' }, [
      el('div', {}, [
        el('p', { className: 'eyebrow' }, entry.eventTitle ?? 'Event'),
        el('h2', {}, entry.tierName ?? 'Ticket tier'),
      ]),
      el('span', { className: `booking-status status-${entry.status}` }, isOffered ? 'Offer' : 'Waitlist'),
    ]),
    el('p', { className: 'muted-copy' }, `${entry.quantity} ticket${entry.quantity === 1 ? '' : 's'} requested`),
  ]);
  if (isOffered) {
    const countdown = el('p', {
      className: 'countdown offer-countdown',
      role: 'status',
      'aria-live': 'polite',
      dataset: { offerExpiresAt: entry.offerExpiresAt },
    });
    const acceptButton = el('button', {
      className: 'button button-primary',
      type: 'button',
      dataset: { offerId: entry.id },
    }, 'Accept offer');
    acceptButton.addEventListener('click', () => runAction(
      acceptButton,
      async () => acceptWaitlistOffer(entry.id),
    ));
    card.append(countdown, acceptButton);
  } else {
    card.append(el('p', { className: 'muted-copy' }, 'We will notify you here if seats become available.'));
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
    button.textContent = button.dataset.offerId ? 'Accept offer' : 'Try again';
    if (error.code === 'OFFER_EXPIRED') {
      await loadTickets();
    }
    status.textContent = error.message || 'That action could not be completed.';
    status.classList.add('error-message');
  }
}

async function cancelWithRefundPreview(button, booking) {
  button.disabled = true;
  button.textContent = 'Checking refund…';
  try {
    const quote = await getCancellationQuote(booking.reference);
    const confirmed = window.confirm(
      `Cancel this booking? The refund amount is ${formatMoney(quote.refundAmountCents)}.`,
    );
    if (!confirmed) return;
    await cancelBooking(booking.reference);
    await loadTickets();
  } catch (error) {
    status.textContent = error.message || 'The booking could not be cancelled.';
    status.classList.add('error-message');
  } finally {
    button.disabled = false;
    button.textContent = 'Cancel booking';
  }
}

function updateOfferCountdowns() {
  const now = Date.now();
  for (const countdown of ticketList.querySelectorAll('[data-offer-expires-at]')) {
    const secondsLeft = Math.max(
      0,
      Math.ceil((Date.parse(countdown.dataset.offerExpiresAt) - now) / 1000),
    );
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = String(secondsLeft % 60).padStart(2, '0');
    countdown.textContent = secondsLeft > 0
      ? `Offer expires in ${minutes}:${seconds}`
      : 'This offer has expired. Accept to refresh the waitlist.';
  }
}

async function loadTickets() {
  if (offerCountdownInterval) window.clearInterval(offerCountdownInterval);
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
    const [bookings, waitlistEntries] = await Promise.all([
      listBookings(),
      listWaitlistEntries(),
    ]);
    if (bookings.length === 0 && waitlistEntries.length === 0) {
      status.textContent = 'No bookings yet.';
      ticketList.append(el('a', { href: '/', className: 'button button-primary' }, 'Find an event'));
      return;
    }
    status.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'} · ${waitlistEntries.length} waitlist entr${waitlistEntries.length === 1 ? 'y' : 'ies'}`;
    ticketList.replaceChildren(
      ...bookings.map(bookingCard),
      ...waitlistEntries.map(waitlistCard),
    );
    if (waitlistEntries.some((entry) => entry.status === 'offered')) {
      updateOfferCountdowns();
      offerCountdownInterval = window.setInterval(updateOfferCountdowns, 1000);
    }
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') clearSession();
    showError(error);
  }
}

loadTickets();
