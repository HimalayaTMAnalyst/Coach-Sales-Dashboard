// Login brute-force guard shared across serverless instances (Redis), falling back to the
// in-process counter from login-throttle.ts on a single server (Docker / dev).
import 'server-only';
import { KEY, kv } from './kv.ts';
import { clearFails, isBlocked, MAX_FAILS, recordFail, WINDOW_MS } from './login-throttle.ts';

const k = (key: string) => KEY(`login-fail:${key}`);

/** Minutes until the key may try again; 0 when allowed. */
export async function blockedFor(key: string): Promise<number> {
  const r = kv();
  if (!r) return isBlocked(key);
  const [count, ttl] = await Promise.all([r.get<string>(k(key)), r.pttl(k(key))]);
  return Number(count ?? 0) >= MAX_FAILS && ttl > 0 ? Math.ceil(ttl / 60_000) : 0;
}

export async function failed(key: string) {
  const r = kv();
  if (!r) return recordFail(key);
  const n = await r.incr(k(key));
  if (n === 1) await r.pexpire(k(key), WINDOW_MS);
}

export async function succeeded(key: string) {
  const r = kv();
  if (!r) return clearFails(key);
  await r.del(k(key));
}
