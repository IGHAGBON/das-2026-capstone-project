import { createBooking, getEvent, joinWaitlist, pay } from '../api.js';
import { el, formatEventDate, formatMoney } from '../ui.js';

const eventContent = document.querySelector('#event-content');
const checkout = document.querySelector('#checkout');
const eventId = new URLSearchParams(window.location.search).get('id');
let countdownInterval;

function showPageError(message) {
  eventContent.replaceChildren(
    el('div', { className: 'message-card error-card', role: 'alert' }, [
      el('h1', {}, 'Event unavailable'),
      el('p', {}, message),
      el('a', { className: 'button button-primary', href: '/' }, 'Browse all events'),
    ]),
  );
}

function tierCard(tier) {
  const seatsLeft = tier.capacity - tier.sold;
  const soldOut = seatsLeft === 0;
  const maximum = Math.min(10, seatsLeft);
  const quantityId = `quantity-${tier.id}`;
  const form = el('form', { className: 'tier-card', dataset: { tierId: tier.id } });
  const quantity = el('input', {
    id: quantityId,
    name: 'quantity',
    type: 'number',
    min: 1,
    max: maximum,
    step: 1,
    value: 1,
    required: true,
    disabled: soldOut,
  });
  const bookButton = el('button', {
    className: soldOut ? 'button button-disabled' : 'button button-primary',
    type: 'submit',
    disabled: soldOut,
  }, soldOut ? 'Sold out' : 'Book tickets');
  const waitlistButton = soldOut
    ? el('button', { className: 'button button-secondary', type: 'button' }, 'Join waitlist')
    : undefined;
  const waitlistMessage = soldOut
    ? el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' })
    : undefined;

  quantity.addEventListener('input', () => {
    if (quantity.value === '') return;
    const requested = Number(quantity.value);
    if (Number.isFinite(requested) && requested > maximum) quantity.value = String(maximum);
  });
  form.addEventListener('submit', async (submission) => {
    submission.preventDefault();
    if (soldOut) return;
    if (!quantity.reportValidity()) return;
    const amount = Number(quantity.value);
    if (!Number.isInteger(amount) || amount < 1 || amount > maximum) {
      quantity.setCustomValidity(`Choose between 1 and ${maximum} tickets.`);
      quantity.reportValidity();
      quantity.setCustomValidity('');
      return;
    }

    bookButton.disabled = true;
    bookButton.textContent = 'Reserving…';
    try {
      const booking = await createBooking({ tierId: tier.id, quantity: amount });
      await renderEvent();
      renderCheckout(booking, tier.name);
    } catch (error) {
      bookButton.disabled = false;
      bookButton.textContent = 'Book tickets';
      showCheckoutError(error);
    }
  });

  waitlistButton?.addEventListener('click', async () => {
    waitlistButton.disabled = true;
    waitlistButton.textContent = 'Joining…';
    waitlistMessage.textContent = '';
    waitlistMessage.classList.remove('error-message', 'success-message');
    try {
      await joinWaitlist(tier.id);
      waitlistMessage.textContent = 'You joined the waitlist for this tier.';
      waitlistMessage.classList.add('success-message');
    } catch (error) {
      waitlistMessage.textContent = error.message || 'You could not join the waitlist.';
      waitlistMessage.classList.add('error-message');
      if (error.code === 'UNAUTHENTICATED') {
        const destination = `${window.location.pathname}${window.location.search}`;
        waitlistMessage.append(document.createTextNode(' '), el('a', {
          href: `/login.html?next=${encodeURIComponent(destination)}`,
          className: 'inline-login-link',
        }, 'Sign in to join'));
      }
    } finally {
      waitlistButton.disabled = false;
      waitlistButton.textContent = 'Join waitlist';
    }
  });

  form.append(
    el('div', { className: 'tier-details' }, [
      el('div', {}, [
        el('h3', {}, tier.name),
        el('p', { className: 'tier-availability' }, soldOut ? 'This tier is sold out' : `${seatsLeft} seats available`),
      ]),
      el('p', { className: 'tier-price' }, formatMoney(tier.priceCents)),
    ]),
    el('div', { className: 'tier-actions' }, [
      el('div', { className: 'field quantity-field' }, [
        el('label', { htmlFor: quantityId }, 'Quantity'),
        quantity,
      ]),
      bookButton,
    ]),
  );
  if (waitlistButton) {
    form.append(
      waitlistButton,
      waitlistMessage,
    );
  }
  if (soldOut) form.classList.add('tier-sold-out');
  return form;
}

async function renderEvent() {
  const event = await getEvent(eventId);
  if (!event) {
    showPageError('This event could not be found. It may have been removed or is not published.');
    return;
  }
  const availableSeats = event.tiers.reduce((sum, tier) => sum + (tier.capacity - tier.sold), 0);
  eventContent.replaceChildren(
    el('section', { className: 'event-hero' }, [
      el('p', { className: 'eyebrow' }, `${event.city} · ${formatEventDate(event.startsAt)}`),
      el('h1', {}, event.title),
      el('p', { className: 'event-location' }, event.venue),
      el('p', { className: 'event-seat-summary' }, availableSeats > 0
        ? `${availableSeats} seats still available`
        : 'This event is sold out'),
    ]),
    el('section', { className: 'ticket-section', 'aria-labelledby': 'tickets-heading' }, [
      el('div', { className: 'section-heading' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow' }, 'Pick your place'),
          el('h2', { id: 'tickets-heading' }, 'Tickets'),
        ]),
        el('p', { className: 'section-aside' }, 'Choose a tier and quantity to continue.'),
      ]),
      el('div', { className: 'tier-list' }, event.tiers.map(tierCard)),
    ]),
  );
}

function showCheckoutError(error) {
  const existing = checkout.querySelector('[data-checkout-error]');
  const children = [el('span', {}, error.message || 'The booking could not be created.')];
  if (error.code === 'UNAUTHENTICATED') {
    const destination = `${window.location.pathname}${window.location.search}`;
    children.push(el('a', {
      href: `/login.html?next=${encodeURIComponent(destination)}`,
      className: 'inline-login-link',
    }, 'Sign in to book this event'));
  }
  const messageElement = el('p', {
    className: 'form-message error-message',
    role: 'alert',
    dataset: { checkoutError: '' },
  }, children);
  if (existing) existing.replaceWith(messageElement);
  else checkout.prepend(messageElement);
}

function renderCheckout(booking, tierName) {
  if (countdownInterval) window.clearInterval(countdownInterval);
  const endsAt = Date.now() + 10 * 60 * 1000;
  const countdown = el('p', { className: 'countdown', role: 'status', 'aria-live': 'polite' });
  const status = el('p', { className: 'form-message', role: 'status', 'aria-live': 'polite' });
  const decline = el('input', { id: 'simulate-decline', name: 'decline', type: 'checkbox' });
  const payButton = el('button', { className: 'button button-primary', type: 'submit' }, 'Pay now');
  const paymentForm = el('form', { className: 'payment-form' });

  const updateCountdown = () => {
    const secondsLeft = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = String(secondsLeft % 60).padStart(2, '0');
    countdown.textContent = secondsLeft > 0
      ? `Seats held for ${minutes}:${seconds}`
      : 'The seat hold has expired. Start a new booking to continue.';
    if (secondsLeft === 0) {
      window.clearInterval(countdownInterval);
      payButton.disabled = true;
    }
  };

  paymentForm.append(
    el('label', { className: 'checkbox-label', htmlFor: 'simulate-decline' }, [
      decline,
      el('span', {}, 'Simulate a declined mock card'),
    ]),
    status,
    payButton,
  );
  paymentForm.addEventListener('submit', async (submission) => {
    submission.preventDefault();
    if (Date.now() >= endsAt) return;
    payButton.disabled = true;
    payButton.textContent = 'Processing…';
    status.textContent = '';
    status.classList.remove('error-message', 'success-message');
    try {
      const paidBooking = await pay(booking.reference, { decline: decline.checked });
      status.textContent = `Payment complete. Your booking reference is ${paidBooking.reference}.`;
      status.classList.add('success-message');
      payButton.textContent = 'Paid';
    } catch (error) {
      status.textContent = error.message || 'Payment could not be completed.';
      status.classList.add('error-message');
      payButton.disabled = false;
      payButton.textContent = 'Try payment again';
    }
  });

  checkout.replaceChildren(
    el('section', { className: 'checkout-card', 'aria-labelledby': 'checkout-title' }, [
      el('div', { className: 'section-heading checkout-heading' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow' }, 'Almost there'),
          el('h2', { id: 'checkout-title' }, 'Your checkout'),
        ]),
        el('span', { className: 'booking-reference' }, booking.reference),
      ]),
      el('div', { className: 'checkout-summary' }, [
        el('span', {}, `${booking.quantity} × ${tierName}`),
        el('strong', {}, formatMoney(booking.amountCents)),
      ]),
      countdown,
      paymentForm,
    ]),
  );
  updateCountdown();
  countdownInterval = window.setInterval(updateCountdown, 1000);
  checkout.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

if (!eventId) showPageError('Choose an event from the browse page to see ticket details.');
else renderEvent().catch((error) => showPageError(error.message || 'The event could not be loaded.'));
