import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { USER_ROLES } from '../domain/roles.js';

const DEFAULT_TTL_SECONDS = 60 * 60;

function getSecret() {
  const secret = process.env.JWT_SECRET ?? process.env.AUTH_SECRET;
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET or AUTH_SECRET must be set to at least 32 characters');
  }
  return secret;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeJson(segment) {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }
}

function signatureFor(input, secret) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signToken(user, { expiresInSeconds = DEFAULT_TTL_SECONDS, now = Date.now() } = {}) {
  if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds < 1) {
    throw new RangeError('Token expiry must be a positive number of seconds');
  }
  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJson({
    sub: user.id,
    email: user.email,
    role: user.role,
    iat: issuedAt,
    exp: issuedAt + expiresInSeconds,
  });
  const input = `${header}.${payload}`;
  const signature = signatureFor(input, getSecret()).toString('base64url');
  return `${input}.${signature}`;
}

export function verifyToken(token, { now = Date.now() } = {}) {
  if (typeof token !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJson(headerPart);
  if (!header || typeof header !== 'object' || header.alg !== 'HS256') {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }

  const expectedSignature = signatureFor(`${headerPart}.${payloadPart}`, getSecret());
  const actualSignature = Buffer.from(signaturePart, 'base64url');
  if (
    actualSignature.length !== expectedSignature.length ||
    actualSignature.toString('base64url') !== signaturePart ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }

  const payload = decodeJson(payloadPart);
  const nowSeconds = Math.floor(now / 1000);
  if (
    !payload ||
    typeof payload !== 'object' ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.email !== 'string' ||
    !USER_ROLES.includes(payload.role) ||
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp) ||
    payload.iat > nowSeconds ||
    payload.exp <= nowSeconds
  ) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }
  return payload;
}
