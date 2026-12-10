import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function requireUser(request) {
  const authorization = request.headers.authorization;
  const match = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/i.exec(authorization) : null;
  if (!match) throw new DomainError('UNAUTHENTICATED', 'Authentication required');

  const claims = verifyToken(match[1]);
  return { id: claims.sub, email: claims.email, role: claims.role };
}

export function optionalUser(request) {
  return request.headers.authorization === undefined ? undefined : requireUser(request);
}

export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to perform this action');
  }
  return user;
}
