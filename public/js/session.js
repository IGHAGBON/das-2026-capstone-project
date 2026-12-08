const TOKEN_KEY = 'event-ticketing-token';

export function getToken() {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new TypeError('A non-empty session token is required');
  }
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export function hasSession() {
  return Boolean(getToken());
}
