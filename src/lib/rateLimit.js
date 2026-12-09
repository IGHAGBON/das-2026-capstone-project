export function createRateLimiter({ limit, windowMs, now = Date.now } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError('Rate limit must be a positive whole number');
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new RangeError('Rate-limit window must be a positive whole number of milliseconds');
  }

  const attempts = new Map();
  let nextPruneAt = 0;

  return {
    consume(key) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new TypeError('A rate-limit key is required');
      }

      const currentTime = now();
      if (currentTime >= nextPruneAt) {
        for (const [storedKey, entry] of attempts) {
          if (entry.resetAt <= currentTime) attempts.delete(storedKey);
        }
        nextPruneAt = currentTime + Math.min(windowMs, 60_000);
      }

      const entry = attempts.get(key);
      if (!entry || entry.resetAt <= currentTime) {
        attempts.set(key, { count: 1, resetAt: currentTime + windowMs });
        return { allowed: true, retryAfterSeconds: 0 };
      }
      if (entry.count >= limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000)),
        };
      }
      entry.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}
