import { addTier, createEvent, getCurrentUser, publishEvent } from '../api.js';
import { clearSession } from '../session.js';
import { el, formatMoney } from '../ui.js';

const status = document.querySelector('#organizer-status');
const workspace = document.querySelector('#organizer-workspace');
const eventForm = document.querySelector('#event-form');
const createEventButton = document.querySelector('#create-event-button');
const tierWorkspace = document.querySelector('#tier-workspace');
const tierForm = document.querySelector('#tier-form');
const addTierButton = document.querySelector('#add-tier-button');
const publishButton = document.querySelector('#publish-event-button');
const draftTitle = document.querySelector('#draft-title');
const draftId = document.querySelector('#draft-id');
const tierList = document.querySelector('#tier-list');
let currentEvent;
let tierCount = 0;

function showStatus(message, isError = false, link) {
  status.textContent = '';
  status.classList.toggle('error-message', isError);
  status.append(document.createTextNode(message));
  if (link) {
    status.append(document.createTextNode(' '), el('a', { href: link.href, className: 'inline-login-link' }, link.label));
  }
}

async function loadOrganizer() {
  try {
    const user = await getCurrentUser();
    if (user.role !== 'organizer') {
      showStatus('This dashboard is only available to organizer accounts.', true);
      return;
    }
    workspace.hidden = false;
    showStatus(`Signed in as ${user.email}.`);
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') clearSession();
    showStatus(error.message || 'Unable to verify your account.', true, {
      href: `/login.html?next=${encodeURIComponent('/organizer.html')}`,
      label: 'Sign in as an organizer',
    });
  }
}

eventForm.addEventListener('submit', async (submission) => {
  submission.preventDefault();
  createEventButton.disabled = true;
  createEventButton.textContent = 'Creating event…';
  showStatus('Creating your draft event…');
  const formData = new FormData(eventForm);
  try {
    const event = await createEvent({
      title: String(formData.get('title')).trim(),
      city: String(formData.get('city')).trim(),
      venue: String(formData.get('venue')).trim(),
      startsAt: new Date(String(formData.get('startsAt'))).toISOString(),
    });
    currentEvent = event;
    tierCount = 0;
    tierList.replaceChildren();
    draftTitle.textContent = event.title;
    draftId.textContent = `Draft event · ${event.id}`;
    tierWorkspace.hidden = false;
    publishButton.disabled = true;
    showStatus('Draft created. Add at least one ticket tier before publishing.');
  } catch (error) {
    showStatus(error.message || 'The event could not be created.', true);
  } finally {
    createEventButton.disabled = false;
    createEventButton.textContent = 'Create draft event';
  }
});

tierForm.addEventListener('submit', async (submission) => {
  submission.preventDefault();
  if (!currentEvent) return;
  addTierButton.disabled = true;
  addTierButton.textContent = 'Adding tier…';
  showStatus('Adding your ticket tier…');
  const formData = new FormData(tierForm);
  try {
    const tier = await addTier(currentEvent.id, {
      name: String(formData.get('name')).trim(),
      priceCents: Number(formData.get('priceCents')),
      capacity: Number(formData.get('capacity')),
    });
    tierCount += 1;
    tierList.append(el('li', {}, [
      el('span', {}, tier.name),
      el('span', {}, `${formatMoney(tier.priceCents)} · ${tier.capacity} seats`),
    ]));
    publishButton.disabled = tierCount === 0;
    tierForm.reset();
    showStatus('Ticket tier added.');
  } catch (error) {
    showStatus(error.message || 'The ticket tier could not be added.', true);
  } finally {
    addTierButton.disabled = false;
    addTierButton.textContent = 'Add tier';
  }
});

publishButton.addEventListener('click', async () => {
  if (!currentEvent || tierCount === 0) return;
  publishButton.disabled = true;
  publishButton.textContent = 'Publishing…';
  showStatus('Publishing your event…');
  try {
    const published = await publishEvent(currentEvent.id);
    showStatus(`“${published.title}” is now published.`, false);
    status.append(document.createTextNode(' '), el('a', {
      href: `/event.html?id=${encodeURIComponent(published.id)}`,
      className: 'inline-login-link',
    }, 'View event'));
  } catch (error) {
    showStatus(error.message || 'The event could not be published.', true);
    publishButton.disabled = false;
  } finally {
    publishButton.textContent = 'Publish event';
  }
});

loadOrganizer();
