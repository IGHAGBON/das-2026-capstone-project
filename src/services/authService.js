import { DomainError } from '../domain/errors.js';
import { USER_ROLES } from '../domain/roles.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';
import { newId } from '../domain/ids.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CREDENTIALS = 'Email or password is incorrect';

function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return value;
}

function publicUser(user) {
  return {
    id: user.id,
    ...(user.name ? { name: user.name } : {}),
    email: user.email,
    role: user.role,
  };
}

function normalizeEmail(value) {
  if (typeof value !== 'string') throw new DomainError('VALIDATION', 'A valid email is required');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new DomainError('VALIDATION', 'A valid email is required');
  }
  return email;
}

export function createAuthService(repository) {
  return {
    async signup(input = {}) {
      input = requireObject(input);
      const email = normalizeEmail(input.email);
      if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 1024) {
        throw new DomainError('VALIDATION', 'Password must be between 8 and 1024 characters');
      }
      const role = input.role ?? 'attendee';
      if (!USER_ROLES.includes(role)) {
        throw new DomainError('VALIDATION', `role must be one of: ${USER_ROLES.join(', ')}`);
      }
      if (await repository.getUserByEmail(email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const user = {
        id: newId(),
        ...(typeof input.name === 'string' && input.name.trim() ? { name: input.name.trim() } : {}),
        email,
        passwordHash: await hashPassword(input.password),
        role,
      };
      const safeUser = publicUser(user);
      const token = signToken(safeUser);
      try {
        await repository.createUser(user);
      } catch (error) {
        if (await repository.getUserByEmail(email)) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw error;
      }

      return { user: safeUser, token };
    },

    async login(input = {}) {
      input = requireObject(input);
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = typeof input.password === 'string' ? input.password : '';
      const user = email ? await repository.getUserByEmail(email) : undefined;
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
      }

      const safeUser = publicUser(user);
      return { user: safeUser, token: signToken(safeUser) };
    },

    async getCurrentUser(userId) {
      const user = await repository.getUserById(userId);
      if (!user || !user.email || !user.role) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }
      return publicUser(user);
    },
  };
}
