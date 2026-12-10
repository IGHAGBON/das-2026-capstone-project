import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { charge, refund } from '../lib/mockPaymentGateway.js';
import { createAuthService } from '../services/authService.js';
import { SQLiteRepository } from '../repositories/sqlite.js';
import { BOOKING_HOLD_MS, createBookingService } from '../services/bookingService.js';
import { createEventService } from '../services/eventService.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService, WAITLIST_OFFER_MS } from '../services/waitlistService.js';
import { createMaintenanceJob } from '../jobs/maintenance.js';
import { systemClock } from '../lib/clock.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { createCheckinService } from '../services/checkinService.js';
import { registerApiRoutes } from './routes.js';
import { Router } from './router.js';
import { setSecurityHeaders } from './securityHeaders.js';

const DEFAULT_PUBLIC_DIRECTORY = fileURLToPath(new URL('../../public/', import.meta.url));
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
};

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function sendError(response, status, code, message, details = {}) {
  sendJson(response, status, { error: { code, message, ...details } });
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return undefined;

  let text = '';
  for await (const chunk of request) text += chunk;
  if (!text) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError('INVALID_JSON', 'Request body must contain valid JSON');
  }
}

async function servePublicFile(response, pathname, publicDirectory, method) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendError(response, 400, 'INVALID_PATH', 'The request path is invalid');
    return;
  }

  const root = resolve(publicDirectory);
  const filePath = decodedPath === '/'
    ? '/index.html'
    : extname(decodedPath)
      ? decodedPath
      : `${decodedPath}.html`;
  const requestedPath = resolve(root, `.${filePath}`);
  const relativePath = relative(root, requestedPath);
  if (isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
    sendError(response, 404, 'NOT_FOUND', 'File not found');
    return;
  }

  try {
    const [realRoot, realFile] = await Promise.all([realpath(root), realpath(requestedPath)]);
    const actualRelativePath = relative(realRoot, realFile);
    if (
      isAbsolute(actualRelativePath) ||
      actualRelativePath === '..' ||
      actualRelativePath.startsWith(`..${sep}`)
    ) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }

    const fileStats = await stat(realFile);
    if (!fileStats.isFile()) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }
    response.writeHead(200, {
      'content-length': fileStats.size,
      'content-type': CONTENT_TYPES[extname(realFile).toLowerCase()] ?? 'application/octet-stream',
    });
    if (method === 'HEAD') {
      response.end();
      return;
    }
    const stream = createReadStream(realFile);
    stream.on('error', () => {
      if (response.headersSent) response.destroy();
      else sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
    });
    stream.pipe(response);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }
    throw error;
  }
}

export function createAppServer({
  router = new Router(),
  publicDirectory = DEFAULT_PUBLIC_DIRECTORY,
  repository = new SQLiteRepository(),
  paymentGateway = { charge, refund },
  clock = systemClock,
  bookingHoldMs = BOOKING_HOLD_MS,
  offerTimeMs = WAITLIST_OFFER_MS,
} = {}) {
  const authService = createAuthService(repository);
  const eventService = createEventService(repository);
  const seatService = createSeatService(repository);
  const waitlistService = createWaitlistService(repository, { seatService, clock, offerTimeMs });
  const bookingService = createBookingService(repository, paymentGateway, {
    clock,
    bookingHoldMs,
    seatService,
    waitlistService,
  });
  const checkinService = createCheckinService(repository, { clock });
  const loginLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const checkinLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });
  const runMaintenance = createMaintenanceJob({
    repository,
    seatService,
    waitlistService,
    clock,
    bookingHoldMs,
  });

  if (!router.match('GET', '/health')) {
    router.get('/health', () => ({ status: 200, body: { status: 'ok' } }));
  }
  registerApiRoutes(router, { authService, eventService, bookingService, waitlistService, checkinService });

  const server = createServer(async (request, response) => {
    setSecurityHeaders(response);
    try {
      const url = new URL(request.url, 'http://localhost');
      const route = router.match(request.method ?? 'GET', url.pathname);
      if (request.method === 'POST' && (url.pathname === '/api/auth/login' || url.pathname === '/api/checkin')) {
        const limiter = url.pathname === '/api/auth/login' ? loginLimiter : checkinLimiter;
        const result = limiter.consume(request.socket.remoteAddress ?? 'unknown');
        if (!result.allowed) {
          response.setHeader('Retry-After', String(result.retryAfterSeconds));
          sendError(response, 429, 'RATE_LIMITED', 'Too many attempts. Try again later.');
          return;
        }
      }
      const body = await readJsonBody(request);

      if (route) {
        const result = await route.handler({ request, params: route.params, body, url });
        sendJson(response, result?.status ?? 200, result?.body ?? result ?? null);
      } else if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        sendError(response, 404, 'NOT_FOUND', 'API route not found');
      } else if (request.method === 'GET' || request.method === 'HEAD') {
        await servePublicFile(response, url.pathname, publicDirectory, request.method);
      } else {
        sendError(response, 404, 'NOT_FOUND', 'Route not found');
      }
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      if (error instanceof DomainError) {
        const status = {
          EMAIL_TAKEN: 409,
          INVALID_CREDENTIALS: 401,
          UNAUTHENTICATED: 401,
          AUTHENTICATION_REQUIRED: 401,
          FORBIDDEN: 403,
          NOT_FOUND: 404,
          PAYMENT_DECLINED: 402,
          INVALID_STATE: 409,
          INVALID_TRANSITION: 409,
          SOLD_OUT: 409,
          NOT_SOLD_OUT: 409,
          ALREADY_ON_WAITLIST: 409,
          OFFER_EXPIRED: 409,
          BOOKING_EXPIRED: 409,
          EVENT_STARTED: 409,
          PAYMENT_REFUND_FAILED: 502,
          DUPLICATE: 409,
          WRONG_EVENT: 409,
        }[error.code] ?? 400;
        const details = error.code === 'DUPLICATE'
          ? { firstUsedAt: error.details.firstUsedAt }
          : {};
        sendError(response, status, error.code, error.message, details);
        return;
      }
      sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
    }
  });
  server.runMaintenance = runMaintenance;
  return server;
}
