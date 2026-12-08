import { login, signup } from '../api.js';
import { saveToken } from '../session.js';

const form = document.querySelector('#auth-form');
const emailInput = document.querySelector('#auth-email');
const passwordInput = document.querySelector('#auth-password');
const roleField = document.querySelector('#role-field');
const submitButton = document.querySelector('#auth-submit');
const switchButton = document.querySelector('#auth-switch');
const switchCopy = document.querySelector('#switch-copy');
const title = document.querySelector('#auth-title');
const intro = document.querySelector('#auth-intro');
const message = document.querySelector('#auth-message');
const roleInput = document.querySelector('#auth-role');
let mode = 'login';

function setMode(nextMode) {
  mode = nextMode;
  const signingUp = mode === 'signup';
  roleField.hidden = !signingUp;
  passwordInput.minLength = signingUp ? 8 : 0;
  passwordInput.autocomplete = signingUp ? 'new-password' : 'current-password';
  title.textContent = signingUp ? 'Create your account' : 'Sign in';
  intro.textContent = signingUp
    ? 'Create an account to book tickets or publish an event.'
    : 'Sign in to find your tickets and bookings.';
  submitButton.textContent = signingUp ? 'Create account' : 'Sign in';
  switchCopy.textContent = signingUp ? 'Already have an account?' : 'New here?';
  switchButton.textContent = signingUp ? 'Sign in instead' : 'Create an account';
  message.textContent = '';
  message.classList.remove('error-message', 'success-message');
}

function destinationFor(role) {
  const requested = new URLSearchParams(window.location.search).get('next');
  if (requested?.startsWith('/') && !requested.startsWith('//') && !requested.includes('\\')) {
    return requested;
  }
  if (role === 'organizer') return '/organizer.html';
  return role === 'attendee' ? '/tickets.html' : '/';
}

switchButton.addEventListener('click', () => {
  setMode(mode === 'login' ? 'signup' : 'login');
});

form.addEventListener('submit', async (submission) => {
  submission.preventDefault();
  submitButton.disabled = true;
  submitButton.textContent = mode === 'signup' ? 'Creating account…' : 'Signing in…';
  message.textContent = '';
  message.classList.remove('error-message', 'success-message');

  const credentials = {
    email: emailInput.value,
    password: passwordInput.value,
  };
  try {
    const result = mode === 'signup'
      ? await signup({ ...credentials, role: roleInput.value })
      : await login(credentials);
    saveToken(result.token);
    window.location.assign(destinationFor(result.user.role));
  } catch (error) {
    message.textContent = error.message || 'We could not complete that request.';
    message.classList.add('error-message');
    submitButton.disabled = false;
    submitButton.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
  }
});

setMode('login');
