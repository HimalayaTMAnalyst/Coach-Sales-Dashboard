// DMA secondary sales. Preferred source: the Himalaya Sales Dashboard's published DMA dataset (it already syncs
// Fabric; we log in with a dedicated dashboard account and aggregate). Fallback: Microsoft Fabric directly — the same
// warehouse table the Sales Dashboard syncs
// (analytics.secondary_dma_sales, CPD OTC rows). Read-only; signs in with a delegated Microsoft login or a service principal; aggregated in SQL so
// only a few thousand rows come back: daily per region × branch × channel for the current and previous month,
// and monthly per region × channel × category for 13 months (MoM / YoY).
import 'server-only';
import { Connection, Request } from 'tedious';
import type { DmaDaily, DmaMonthly, DmaSnapshot, DmaStore } from './types.ts';
import { loadDma, loadFabricAuth, saveDma } from './store.ts';
import { delegatedAccessToken, fabricAuthStatus } from './fabric-auth.ts';
import { gunzipSync } from 'node:zlib';
import { catalogFromDashboard, factsFromDashboard, snapshotFromDashboard, type DashboardDataset } from './dma-dashboard-parse.ts';
import type { DmaCatalog } from './types.ts';
import { loadDb, mutateDb, saveCatalog, saveFacts, audit } from './store.ts';
import { buildSeed } from './seed.ts';
import { today } from './dates.ts';
import { ensureTargets, factsMaster, syncOutletChannels } from './dma-facts-master.ts';

const SQL_SCOPE = 'https://database.windows.net/.default';
const CPD = "UPPER(LTRIM(RTRIM(performance_flag))) = 'CPD OTC'";

/** Env value without surrounding spaces / quotes (a value pasted as "APAC DWH" in Vercel keeps its quotes). */
const env = (name: string) => (process.env[name] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();

export function dmaSettings() {
  return {
    dashboardUrl: (env('SALES_DASHBOARD_URL') || 'https://sales-himalaya.web.id').replace(/\/+$/, ''),
    dashboardUser: env('SALES_DASHBOARD_USERNAME'),
    dashboardPassword: env('SALES_DASHBOARD_PASSWORD'),
    host: env('FABRIC_SQL_HOST'),
    database: env('FABRIC_DATABASE'),
    table: env('FABRIC_DMA_TABLE') || 'analytics.secondary_dma_sales',
    tenantId: env('FABRIC_TENANT_ID') || env('ENTRA_TENANT_ID'),
    clientId: env('FABRIC_CLIENT_ID'),
    clientSecret: env('FABRIC_CLIENT_SECRET'),
  };
}

export type DmaMode = 'dashboard' | 'delegated' | 'service' | null;

/**
 * Where the data comes from, in order: the Sales Dashboard (SALES_DASHBOARD_USERNAME / _PASSWORD), then Fabric with a
 * connected Microsoft account (delegated), then Fabric with the service principal (FABRIC_CLIENT_ID / _SECRET).
 */
export async function dmaAuth() {
  const s = dmaSettings();
  const dashboard = Boolean(s.dashboardUser && s.dashboardPassword);
  const auth = fabricAuthStatus(await loadFabricAuth());
  const servicePrincipal = Boolean(s.clientId && s.clientSecret);
  const fabricMissing = [
    !s.host && 'FABRIC_SQL_HOST',
    !s.database && 'FABRIC_DATABASE',
    !s.tenantId && 'FABRIC_TENANT_ID',
  ].filter(Boolean) as string[];
  const mode: DmaMode = dashboard ? 'dashboard' : auth.connected ? 'delegated' : servicePrincipal ? 'service' : null;
  const missing = dashboard ? [] : fabricMissing;
  return { missing, mode, servicePrincipal, dashboard, dashboardHost: new URL(s.dashboardUrl).host, auth, ready: missing.length === 0 && mode !== null };
}

/** Logs in to the Sales Dashboard, downloads its published DMA dataset (gzip JSON) and logs out. */
async function downloadDashboardDataset(): Promise<{ dataset: DashboardDataset; bytes: number; source: string }> {
  const s = dmaSettings();
  const base = s.dashboardUrl;
  const origin = new URL(base).origin;
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username: s.dashboardUser, password: s.dashboardPassword }),
    redirect: 'manual',
  }).catch(() => null);
  if (!login) throw new Error(`Sales Dashboard (${new URL(base).host}) tidak bisa dihubungi.`);
  if (!login.ok) {
    const body = (await login.json().catch(() => ({}))) as { error?: string };
    throw new Error(`Login Sales Dashboard gagal (${login.status}): ${body.error ?? 'cek SALES_DASHBOARD_USERNAME / PASSWORD'}`);
  }
  const cookie = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') ?? ''])
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('rbp_session='))
    .join('; ');
  if (!cookie) throw new Error('Login Sales Dashboard tidak mengembalikan sesi.');
  try {
    const res = await fetch(`${base}/api/dma-dataset`, { headers: { Cookie: cookie, Accept: 'application/json, application/gzip' } });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`Sales Dashboard menolak data DMA (${res.status}): ${body.error ?? ''}`.trim());
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
    return { dataset: JSON.parse(text) as DashboardDataset, bytes: text.length, source: `Sales Dashboard · ${new URL(base).host}` };
  } finally {
    await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie, Origin: origin }, redirect: 'manual' }).catch(() => null);
  }
}

export const dmaConfigured = async () => (await dmaAuth()).ready;

/** `schema.table` only, bracket-quoted — the name is interpolated into SELECTs. */
function tableName(value: string) {
  if (!/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(value)) throw new Error('FABRIC_DMA_TABLE harus berbentuk schema.table.');
  return value.split('.').map((p) => `[${p}]`).join('.');
}

async function servicePrincipalToken(): Promise<string> {
  const s = dmaSettings();
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(s.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: s.clientId, client_secret: s.clientSecret, scope: SQL_SCOPE }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Login Entra ID gagal (${res.status}): ${body.error ?? ''} ${(body.error_description ?? '').split('\n')[0]}`.trim());
  }
  return body.access_token;
}

async function accessToken(mode: Exclude<DmaMode, 'dashboard'>): Promise<string> {
  return mode === 'delegated' ? delegatedAccessToken() : servicePrincipalToken();
}

type Row = Record<string, string | number | null>;

async function withConnection<T>(token: string, run: (query: (sql: string) => Promise<Row[]>) => Promise<T>): Promise<T> {
  const s = dmaSettings();
  const connection = new Connection({
    server: s.host,
    authentication: { type: 'azure-active-directory-access-token', options: { token } },
    options: { database: s.database, encrypt: true, port: 1433, connectTimeout: 20_000, requestTimeout: 50_000, rowCollectionOnRequestCompletion: false },
  });
  await new Promise<void>((resolve, reject) => {
    connection.once('connect', (error) => (error ? reject(new Error(`Koneksi Fabric gagal: ${error.message}`)) : resolve()));
    connection.connect();
  });
  connection.on('error', () => {});
  const query = (sql: string) =>
    new Promise<Row[]>((resolve, reject) => {
      if (!/^\s*SELECT\b/i.test(sql)) return reject(new Error('Hanya query SELECT yang diizinkan.'));
      const rows: Row[] = [];
      const request = new Request(sql, (error) => (error ? reject(error) : resolve(rows)));
      request.on('row', (columns: { metadata: { colName: string }; value: unknown }[]) => {
        rows.push(Object.fromEntries(columns.map((c) => [c.metadata.colName, c.value === null || c.value === undefined ? null : typeof c.value === 'number' ? c.value : String(c.value)])));
      });
      connection.execSql(request);
    });
  try {
    return await run(query);
  } finally {
    connection.close();
  }
}

/** Measure column names differ between dbt model versions (see the Sales Dashboard's resolveFabricColumns). */
function pickColumns(names: Set<string>) {
  const pick = (field: string, ...options: string[]) => {
    const found = options.find((n) => names.has(n));
    if (!found) throw new Error(`Kolom ${field} tidak ditemukan di tabel Fabric (dicari: ${options.join(', ')}).`);
    return `[${found}]`;
  };
  return {
    dbp: pick('DBP', 'sales_dbp', 'sales_in_dbp_lc'),
    qty: pick('qty', 'qty', 'sales_qty'),
    category: names.has('category') ? '[category]' : "''",
  };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0)) || 0;
const txt = (v: unknown, fallback = '') => String(v ?? '').trim() || fallback;

export async function fetchDmaSnapshot(mode: Exclude<DmaMode, 'dashboard'>): Promise<DmaSnapshot> {
  const s = dmaSettings();
  const table = tableName(s.table);
  const token = await accessToken(mode);
  return withConnection(token, async (query) => {
    const cols = await query(`SELECT LOWER(c.name) AS name FROM sys.columns c WHERE c.object_id = OBJECT_ID('${s.table.replace(/'/g, '')}')`);
    if (!cols.length) throw new Error(`Tabel ${s.table} tidak ditemukan atau akun tidak punya akses baca.`);
    const c = pickColumns(new Set(cols.map((r) => String(r.name))));
    const valid = `${CPD} AND [date] IS NOT NULL AND ${c.dbp} IS NOT NULL`;
    const [{ max_date }] = await query(`SELECT CONVERT(varchar(10), MAX([date]), 23) AS max_date FROM ${table} WHERE ${valid}`);
    const maxDate = max_date ? String(max_date) : null;
    if (!maxDate) return { syncedAt: new Date().toISOString(), table: s.table, maxDate: null, daily: [], monthly: [] };
    const anchor = new Date(`${maxDate.slice(0, 7)}-01T00:00:00Z`);
    const prevMonth = ymd(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - 1, 1)));
    const yearAgo = ymd(new Date(Date.UTC(anchor.getUTCFullYear() - 1, anchor.getUTCMonth(), 1)));

    const daily = (await query(`SELECT d, region, branch, channel, CAST(SUM(v) AS float) AS net, CAST(SUM(q) AS float) AS qty FROM (
        SELECT CONVERT(varchar(10), [date], 23) AS d, UPPER(LTRIM(RTRIM(region))) AS region, LTRIM(RTRIM(branch_name)) AS branch,
          UPPER(LTRIM(RTRIM(channel))) AS channel, ${c.dbp} AS v, COALESCE(${c.qty}, 0) AS q
        FROM ${table} WHERE ${valid} AND [date] >= '${prevMonth}') x
      GROUP BY d, region, branch, channel`)).map((r): DmaDaily => ({
      date: txt(r.d), region: txt(r.region, 'UNMAPPED'), branch: txt(r.branch, 'UNMAPPED'), channel: txt(r.channel, 'OTHERS'), net: num(r.net), qty: num(r.qty),
    }));

    const monthly = (await query(`SELECT p, region, channel, category, CAST(SUM(v) AS float) AS net FROM (
        SELECT CONVERT(varchar(7), [date], 23) AS p, UPPER(LTRIM(RTRIM(region))) AS region, UPPER(LTRIM(RTRIM(channel))) AS channel,
          LTRIM(RTRIM(${c.category})) AS category, ${c.dbp} AS v
        FROM ${table} WHERE ${valid} AND [date] >= '${yearAgo}') x
      GROUP BY p, region, channel, category`)).map((r): DmaMonthly => ({
      period: txt(r.p), region: txt(r.region, 'UNMAPPED'), channel: txt(r.channel, 'OTHERS'), category: txt(r.category, 'Lainnya'), net: num(r.net),
    }));

    return { syncedAt: new Date().toISOString(), table: s.table, maxDate, daily, monthly };
  });
}

/** Pulls a fresh snapshot and stores it; on failure the last good snapshot stays and the error is recorded. */
export async function syncDma(): Promise<DmaStore> {
  const store = await loadDma();
  const lastAttempt = new Date().toISOString();
  const auth = await dmaAuth();
  if (!auth.ready) {
    const what = [...auth.missing, ...(auth.mode ? [] : ['SALES_DASHBOARD_USERNAME / SALES_DASHBOARD_PASSWORD'])];
    const next = { ...store, lastAttempt, ok: false, error: `Belum dikonfigurasi: ${what.join(', ')}` };
    await saveDma(next);
    return next;
  }
  try {
    if (auth.mode === 'dashboard') {
      const { dataset, bytes, source } = await downloadDashboardDataset();
      const snapshot = snapshotFromDashboard(dataset, source);
      if (snapshot.profile) snapshot.profile.bytes = bytes;
      const master = await applyDmaMaster(dataset, catalogFromDashboard(dataset));
      const next: DmaStore = { snapshot, lastAttempt, ok: true, master };
      await saveDma(next);
      return next;
    }
    const snapshot = await fetchDmaSnapshot(auth.mode!);
    const next: DmaStore = { snapshot, lastAttempt, ok: true };
    await saveDma(next);
    return next;
  } catch (error) {
    const next: DmaStore = { ...store, lastAttempt, ok: false, error: error instanceof Error ? error.message.slice(0, 400) : String(error) };
    await saveDma(next);
    return next;
  }
}

/**
 * DMA becomes the master: on the first sync the demo db is rebuilt from the catalog (real areas, outlets, SKUs);
 * afterwards only the facts and the data date move. The facts are saved before the db changes, so no page ever
 * reads a DMA master without its facts.
 */
async function applyDmaMaster(dataset: DashboardDataset, catalog: DmaCatalog) {
  await saveCatalog(catalog);
  const current = await loadDb();
  const rebuild = current.master !== 'dma';
  const masterDb = rebuild ? buildSeed(today(), catalog) : current;
  const facts = factsFromDashboard(dataset, factsMaster(masterDb));
  await saveFacts(facts);
  await mutateDb((db) => {
    if (db.master !== 'dma') {
      const regionTargets = db.regionTargets; // uploaded FY targets survive the rebuild
      for (const key of Object.keys(db)) delete (db as unknown as Record<string, unknown>)[key];
      Object.assign(db, structuredClone(masterDb));
      if (regionTargets?.length) db.regionTargets = regionTargets;
      audit(db, { userId: 'system', entity: 'dma', entityId: 'master', action: 'dma.master', detail: `Master dari DMA s/d ${catalog.asOf}` });
    }
    if (catalog.asOf) db.dataAsOf = catalog.asOf;
    ensureTargets(db, catalog);
    syncOutletChannels(db, catalog);
  });
  return {
    rebuilt: rebuild,
    areas: masterDb.areas.length,
    outlets: masterDb.outlets.filter((o) => o.id.startsWith('O-')).length,
    salesmen: masterDb.users.filter((u) => u.role === 'salesman').length,
    skus: masterDb.skus.length,
    unmapped: facts.unmapped,
  };
}
