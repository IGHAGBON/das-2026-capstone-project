import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function getSecret() {
  const secret = process.env.TICKET_TOKEN_SECRET;
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('TICKET_TOKEN_SECRET must be set to at least 32 characters');
  }
  const loginSecret = process.env.JWT_SECRET ?? process.env.AUTH_SECRET;
  if (secret === loginSecret) {
    throw new Error('TICKET_TOKEN_SECRET must be different from the login-token secret');
  }
  return secret;
}

function encodePayload(bookingReference, issuedAt) {
  return Buffer.from(JSON.stringify([bookingReference, issuedAt])).toString('base64url');
}

function signatureFor(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest();
}

function invalidTicket() {
  return new DomainError('INVALID', 'Ticket code is invalid');
}

export function signTicketToken(bookingReference, { now = Date.now() } = {}) {
  if (typeof bookingReference !== 'string' || !bookingReference || !Number.isFinite(now)) {
    throw new TypeError('A booking reference and valid issue time are required');
  }
  const issuedAt = Math.floor(now / 1000);
  const payload = encodePayload(bookingReference, issuedAt);
  const signature = signatureFor(payload, getSecret()).toString('base64url');
  return `${payload}.${signature}`;
}

export function verifyTicketToken(token, { now = Date.now() } = {}) {
  if (typeof token !== 'string') throw invalidTicket();
  const parts = token.split('.');
  if (
    parts.length !== 2 ||
    parts.some((part) => !part || !/^[A-Za-z0-9_-]+$/.test(part))
  ) {
    throw invalidTicket();
  }

  const [payload, signaturePart] = parts;
  const expectedSignature = signatureFor(payload, getSecret());
  const actualSignature = Buffer.from(signaturePart, 'base64url');
  if (
    actualSignature.length !== expectedSignature.length ||
    actualSignature.toString('base64url') !== signaturePart ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw invalidTicket();
  }

  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalidTicket();
  }
  const [bookingReference, issuedAt] = Array.isArray(decoded) ? decoded : [];
  if (
    !Array.isArray(decoded) ||
    decoded.length !== 2 ||
    typeof bookingReference !== 'string' ||
    !bookingReference ||
    !Number.isSafeInteger(issuedAt) ||
    issuedAt > Math.floor(now / 1000)
  ) {
    throw invalidTicket();
  }
  return { bookingReference, issuedAt };
}
