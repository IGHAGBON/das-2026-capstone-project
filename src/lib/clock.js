function toTimestamp(value) {
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError('Clock time must be a valid date');
  return timestamp;
}

export const systemClock = Object.freeze({
  now: () => Date.now(),
});

export function createClock(initialNow = Date.now()) {
  let currentTime = toTimestamp(initialNow);
  return Object.freeze({
    now: () => currentTime,
    set(value) {
      currentTime = toTimestamp(value);
      return currentTime;
    },
    advance(milliseconds) {
      if (!Number.isFinite(milliseconds)) throw new TypeError('Clock advance must be a number');
      currentTime += milliseconds;
      return currentTime;
    },
  });
}
