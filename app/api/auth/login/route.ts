import { NextResponse } from 'next/server';
import { loadDb } from '@/lib/store.ts';
import { demoPassword, sign, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth.ts';
import { blockedFor, failed, succeeded } from '@/lib/login-guard.ts';

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = String(body.username ?? '').trim().toLowerCase();
  // Client IP: Vercel sets x-real-ip / x-forwarded-for; Cloudflare Tunnel sets cf-connecting-ip.
  // Only trust the header the platform itself sets, so a client can't rotate it to dodge the limit.
  const h = request.headers;
  const ip = (process.env.VERCEL ? h.get('x-real-ip') : h.get('cf-connecting-ip')) ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const key = `${ip}|${username}`;
  const wait = await blockedFor(key);
  if (wait) return NextResponse.json({ error: `Terlalu banyak percobaan. Coba lagi dalam ${wait} menit.` }, { status: 429 });
  // Salesmen are master data only — the BRM of the region logs in and records for them.
  const user = (await loadDb()).users.find((u) => u.username === username && u.role !== 'salesman');
  // MVP: shared demo password. Production: SSO (Google Workspace / M365) with email + OTP fallback.
  if (!user || body.password !== demoPassword()) {
    await failed(key);
    return NextResponse.json({ error: 'Username atau password salah.' }, { status: 401 });
  }
  await succeeded(key);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, sign(user.id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== 'true',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return response;
}
