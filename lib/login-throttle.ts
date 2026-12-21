// Brute-force guard for the public URL: max 8 failed attempts per IP+username per 15 minutes.
export const WINDOW_MS = 15 * 60_000;
export const MAX_FAILS = 8;
const fails = new Map<string, { count: number; first: number }>();

export function isBlocked(key: string, now = Date.now()): number {
  const f = fails.get(key);
  if (!f || now - f.first > WINDOW_MS) return 0;
  return f.count >= MAX_FAILS ? Math.ceil((f.first + WINDOW_MS - now) / 60_000) : 0;
}

export function recordFail(key: string, now = Date.now()) {
  const f = fails.get(key);
  if (!f || now - f.first > WINDOW_MS) fails.set(key, { count: 1, first: now });
  else f.count++;
  if (fails.size > 10_000) fails.clear();
}

export function clearFails(key: string) {
  fails.delete(key);
}
