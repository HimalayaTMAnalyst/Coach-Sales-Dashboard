import 'server-only';
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { User } from './types.ts';
import { loadDb } from './store.ts';

export const SESSION_COOKIE = 'scm_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // PRD: 30-day session on personal devices

// On a hosted deploy the built-in fallbacks would be guessable — refuse to start without real values.
function required(name: string, devFallback: string) {
  const v = process.env[name];
  if (v) return v;
  if (process.env.VERCEL) throw new Error(`Environment variable ${name} wajib diisi di Vercel.`);
  return devFallback;
}

function secret() {
  return required('SESSION_SECRET', 'dev-only-secret-change-me');
}

export function demoPassword() {
  return required('DEMO_PASSWORD', 'himalaya');
}

export function sign(userId: string): string {
  const mac = crypto.createHmac('sha256', secret()).update(userId).digest('base64url');
  return `${userId}.${mac}`;
}

export function verify(token: string | undefined): string | null {
  if (!token) return null;
  const i = token.lastIndexOf('.');
  if (i < 1) return null;
  const userId = token.slice(0, i);
  const expected = sign(userId);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? userId : null;
}

export async function currentUser(): Promise<User | null> {
  const store = await cookies();
  const id = verify(store.get(SESSION_COOKIE)?.value);
  if (!id) return null;
  return (await loadDb()).users.find((u) => u.id === id && u.role !== 'salesman') ?? null;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}
