// Delegated Microsoft login for the Fabric SQL endpoint — the approach the Himalaya Sales Dashboard uses while no
// service principal has workspace access: a person who can already read the DMA warehouse signs in once with the
// OAuth device-code flow (Azure CLI public client), and the server keeps the rotating refresh token encrypted.
// Tokens never reach the browser or the logs; errors carry only Entra error codes.
import 'server-only';
import crypto from 'node:crypto';
import type { FabricAuthStore, Sealed } from './types.ts';
import { loadFabricAuth, saveFabricAuth } from './store.ts';

/** Public client of the Azure CLI (same as the Sales Dashboard's FABRIC_PUBLIC_CLIENT_ID). */
const PUBLIC_CLIENT_ID = '04b07795-8ddb-461a-bbee-02f9e1bf7b46';
const SQL_SCOPE = 'https://database.windows.net/.default';

export class FabricAuthError extends Error {}

/**
 * AES-256-GCM key: FABRIC_TOKEN_ENCRYPTION_KEY (32 bytes, base64) when set, otherwise derived from SESSION_SECRET so
 * no extra Vercel variable is needed. Changing either key only means signing in again.
 */
function key(): Buffer {
  const explicit = process.env.FABRIC_TOKEN_ENCRYPTION_KEY;
  if (explicit) {
    const k = Buffer.from(explicit, 'base64');
    if (k.length !== 32) throw new FabricAuthError('FABRIC_TOKEN_ENCRYPTION_KEY harus 32 byte (base64).');
    return k;
  }
  const session = process.env.SESSION_SECRET || (process.env.VERCEL ? '' : 'dev-only-secret-change-me');
  if (!session) throw new FabricAuthError('SESSION_SECRET wajib diisi untuk menyimpan login Microsoft.');
  return Buffer.from(crypto.hkdfSync('sha256', session, 'scm-fabric', 'fabric-refresh-token', 32));
}

export function seal(plain: string): Sealed {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: body.toString('base64'), iv: iv.toString('base64') };
}

export function unseal(sealed: Sealed): string {
  const body = Buffer.from(sealed.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(sealed.iv, 'base64'));
  decipher.setAuthTag(body.subarray(body.length - 16));
  try {
    return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString('utf8');
  } catch {
    throw new FabricAuthError('Login Microsoft tersimpan tidak bisa dibuka (kunci berubah). Hubungkan ulang akun Microsoft.');
  }
}

/** Identity claims for display only (no signature check). */
function claims(accessToken: string) {
  try {
    const c = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'));
    return { account: String(c.upn || c.unique_name || c.preferred_username || c.email || ''), tenantId: String(c.tid || '') };
  } catch {
    return { account: '', tenantId: '' };
  }
}

const tenantOk = (t: string) => /^[0-9a-f-]{36}$/i.test(t) || t === 'organizations';

type EntraBody = { access_token?: string; refresh_token?: string; error?: string; error_codes?: number[]; device_code?: string; user_code?: string; verification_uri?: string; expires_in?: number; interval?: number };

async function post(tenantId: string, path: 'token' | 'devicecode', form: Record<string, string>) {
  if (!tenantOk(tenantId)) throw new FabricAuthError('FABRIC_TENANT_ID tidak valid.');
  let res: Response;
  try {
    res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    });
  } catch {
    throw new FabricAuthError('Tidak dapat menghubungi login Microsoft.');
  }
  const body = (await res.json().catch(() => ({}))) as EntraBody;
  return { ok: res.ok, status: res.status, body };
}

const code = (b: EntraBody, status: number) => `${b.error || status}${b.error_codes?.length ? ` ${b.error_codes.join(',')}` : ''}`;

/** Step 1: ask Entra for a user code the Trade Marketing user types at microsoft.com/devicelogin. */
export async function startDeviceLogin(tenantId: string, by: string) {
  const { ok, status, body } = await post(tenantId, 'devicecode', { client_id: PUBLIC_CLIENT_ID, scope: `${SQL_SCOPE} offline_access` });
  if (!ok || !body.device_code || !body.user_code) throw new FabricAuthError(`Microsoft menolak permintaan login (${code(body, status)}).`);
  const store = await loadFabricAuth();
  const pending = {
    ...seal(body.device_code),
    userCode: body.user_code,
    verificationUri: body.verification_uri || 'https://microsoft.com/devicelogin',
    expiresAt: new Date(Date.now() + (body.expires_in ?? 900) * 1000).toISOString(),
    interval: Math.max(3, body.interval ?? 5),
    startedBy: by,
  };
  await saveFabricAuth({ ...store, pending });
  return { userCode: pending.userCode, verificationUri: pending.verificationUri, expiresAt: pending.expiresAt, interval: pending.interval };
}

export type PollResult = { status: 'pending' | 'connected' | 'expired' | 'declined' | 'none'; account?: string; error?: string };

/** Step 2: the browser polls; once the user has signed in, the refresh token is sealed and stored. */
export async function pollDeviceLogin(tenantId: string, by: string): Promise<PollResult> {
  const store = await loadFabricAuth();
  const pending = store.pending;
  if (!pending) return { status: 'none' };
  if (Date.parse(pending.expiresAt) < Date.now()) {
    await saveFabricAuth({ ...store, pending: undefined });
    return { status: 'expired' };
  }
  const { ok, status, body } = await post(tenantId, 'token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: PUBLIC_CLIENT_ID,
    device_code: unseal(pending),
  });
  if (!ok || !body.access_token) {
    if (body.error === 'authorization_pending' || body.error === 'slow_down') return { status: 'pending' };
    await saveFabricAuth({ ...store, pending: undefined });
    if (body.error === 'expired_token') return { status: 'expired' };
    if (body.error === 'authorization_declined') return { status: 'declined' };
    return { status: 'declined', error: `Login Microsoft gagal (${code(body, status)}).` };
  }
  if (!body.refresh_token) {
    await saveFabricAuth({ ...store, pending: undefined });
    return { status: 'declined', error: 'Microsoft tidak memberi refresh token (offline_access ditolak oleh kebijakan tenant).' };
  }
  const who = claims(body.access_token);
  const now = new Date().toISOString();
  await saveFabricAuth({
    credential: { ...seal(body.refresh_token), account: who.account || 'akun Microsoft', tenantId: who.tenantId || tenantId, connectedAt: now, updatedAt: now, connectedBy: by },
  });
  return { status: 'connected', account: who.account };
}

export async function disconnectFabric() {
  await saveFabricAuth({});
}

/** Public status for the Admin page — no secrets. */
export function fabricAuthStatus(store: FabricAuthStore) {
  const c = store.credential;
  return c ? { connected: true, account: c.account, connectedAt: c.connectedAt, updatedAt: c.updatedAt, lastError: c.lastError } : { connected: false as const };
}

/** Access token from the stored refresh token; Entra rotates the refresh token, so the new one is saved. */
export async function delegatedAccessToken(): Promise<string> {
  const store = await loadFabricAuth();
  const cred = store.credential;
  if (!cred) throw new FabricAuthError('Akun Microsoft belum dihubungkan.');
  const { ok, status, body } = await post(cred.tenantId, 'token', {
    grant_type: 'refresh_token',
    client_id: PUBLIC_CLIENT_ID,
    refresh_token: unseal(cred),
    scope: `${SQL_SCOPE} offline_access`,
  });
  const now = new Date().toISOString();
  if (!ok || !body.access_token) {
    const error = `Login Microsoft kedaluwarsa (${code(body, status)}). Hubungkan ulang akun Microsoft di Admin.`;
    await saveFabricAuth({ ...store, credential: { ...cred, lastError: error, updatedAt: now } });
    throw new FabricAuthError(error);
  }
  const next = body.refresh_token ? seal(body.refresh_token) : { ciphertext: cred.ciphertext, iv: cred.iv };
  await saveFabricAuth({ ...store, credential: { ...cred, ...next, updatedAt: now, lastError: undefined } });
  return body.access_token;
}
