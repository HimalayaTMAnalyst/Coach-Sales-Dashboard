// Repository for the whole app state as one JSON document. Two backends behind the same async API:
//  - Upstash Redis (Vercel / serverless): optimistic compare-and-set on a version counter, so
//    concurrent writers from different function instances never overwrite each other.
//  - Local JSON file (Docker / `npm run dev`): single Node process, atomic rename.
// Callers never touch either directly — swap for a relational DB by re-implementing these exports.
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { cache } from 'react';
import type { AuditEntry, Database, DmaCatalog, DmaStore, Facts, FabricAuthStore } from './types.ts';
import { attachFacts, emptyFacts } from './facts.ts';
import { SCHEMA_VERSION } from './types.ts';
import { BRM_NAMES, buildSeed } from './seed.ts';
import { periodOf, today } from './dates.ts';
import { runAlerts } from './alerts.ts';
import { allocateRegionTargets, hasRegionTargets } from './region-targets.ts';
import { KEY, kv } from './kv.ts';

// ---------- backend: local file ----------
const FILE = path.join(process.cwd(), 'data', 'db.json');
let fileCache: { db: Database; mtime: number } | null = null;

function readFile(): Database | null {
  try {
    const stat = fs.statSync(FILE);
    if (fileCache && fileCache.mtime === stat.mtimeMs) return fileCache.db;
    const db = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Database;
    fileCache = { db, mtime: stat.mtimeMs };
    return db;
  } catch {
    return null;
  }
}

function writeFile(db: Database) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
  fileCache = { db, mtime: fs.statSync(FILE).mtimeMs };
}

// ---------- backend: Redis ----------
type Snapshot = { db: Database | null; ver: string };
let redisCache: { db: Database; ver: string } | null = null;

// Write only if nobody else wrote since we read `ver`; returns 1 on success, 0 on conflict.
const CAS = `if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return redis.call('INCR', KEYS[2])`;

async function redisRead(fresh = false): Promise<Snapshot> {
  const r = kv()!;
  if (!fresh && redisCache) {
    const ver = String((await r.get<string>(KEY('db:ver'))) ?? '0');
    if (ver === redisCache.ver) return redisCache;
  }
  const [raw, ver] = await r.mget<[string | null, string | null]>(KEY('db'), KEY('db:ver'));
  const snap = { db: raw ? (JSON.parse(raw) as Database) : null, ver: String(ver ?? '0') };
  if (snap.db) redisCache = { db: snap.db, ver: snap.ver };
  return snap;
}

async function redisWrite(db: Database, expectedVer: string): Promise<boolean> {
  const next = Number(await kv()!.eval<[string, string], number>(CAS, [KEY('db'), KEY('db:ver')], [expectedVer, JSON.stringify(db)]));
  if (!next) return false;
  redisCache = { db, ver: String(next) };
  return true;
}

// ---------- shared ----------
async function snapshot(fresh = false): Promise<Snapshot> {
  return kv() ? redisRead(fresh) : { db: readFile(), ver: 'file' };
}

async function commit(db: Database, ver: string): Promise<boolean> {
  if (!kv()) {
    writeFile(db);
    return true;
  }
  return redisWrite(db, ver);
}

function needsSeed(db: Database | null, now: string) {
  const autoReseed = process.env.DEMO_AUTO_RESEED !== 'false';
  // Regenerate on first run, on an older schema (e.g. the old 7-role hierarchy) and — in demo mode — each new month.
  return !db || db.version !== SCHEMA_VERSION || (autoReseed && periodOf(db.seededFor) !== periodOf(now));
}

/** A db object with the facts its KPIs read (DMA mode: the facts doc; demo mode: derived on use). */
async function withFacts(db: Database): Promise<Database> {
  if (db.master === 'dma') attachFacts(db, (await loadFacts()) ?? emptyFacts(db));
  return db;
}

function cloneWithFacts(db: Database): Database {
  const copy = structuredClone(db);
  return db.master === 'dma' ? attachFacts(copy, factsCache?.facts ?? emptyFacts(copy)) : copy;
}

/** Seeds on first run / month rollover and runs the daily alert job; returns the db to use. */
async function prepare(db: Database | null, now: string): Promise<{ db: Database; dirty: boolean }> {
  let dirty = false;
  if (needsSeed(db, now)) {
    db = buildSeed(now, await loadCatalog());
    dirty = true;
  }
  // BRM mapping: existing databases take the real BRM names.
  if (db!.users.some((u) => u.role === 'brm' && BRM_NAMES[u.username] && u.name !== BRM_NAMES[u.username])) {
    db = dirty ? db! : cloneWithFacts(db!);
    for (const u of db.users) if (u.role === 'brm' && BRM_NAMES[u.username]) u.name = BRM_NAMES[u.username];
    dirty = true;
  }
  await withFacts(db!);
  if (db!.lastAlertRun !== now) {
    db = dirty ? db! : cloneWithFacts(db!);
    runAlerts(db, now);
    db.lastAlertRun = now;
    dirty = true;
  }
  return { db: db!, dirty };
}

const MAX_RETRIES = 6;

async function loadDbUncached(): Promise<Database> {
  const now = today();
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const snap = await snapshot(attempt > 0);
    const { db, dirty } = await prepare(snap.db, now);
    if (!dirty || (await commit(db, snap.ver))) return db;
  }
  throw new Error('Database sibuk, coba lagi.');
}

/** Read-only view of the current state (memoized per server request). Never mutate the result. */
export const loadDb = cache(loadDbUncached);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UNLOCK = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

/** Short write lock so concurrent writers queue instead of exhausting CAS retries.
 *  The CAS below stays the source of truth if a lock ever expires mid-write. */
async function withWriteLock<T>(run: () => Promise<T>): Promise<T> {
  const r = kv();
  if (!r) return run();
  const token = Math.random().toString(36).slice(2);
  const deadline = Date.now() + 8000;
  let locked = false;
  while (!locked && Date.now() < deadline) {
    locked = (await r.set(KEY('db:lock'), token, { nx: true, px: 5000 })) !== null;
    if (!locked) await sleep(15 + Math.random() * 35);
  }
  try {
    return await run();
  } finally {
    if (locked) await r.eval(UNLOCK, [KEY('db:lock')], [token]).catch(() => undefined);
  }
}

/** Applies `fn` to a private copy and commits it atomically; retried on a concurrent write. */
export function mutateDb<T>(fn: (db: Database) => T): Promise<T> {
  return withWriteLock(() => mutateOnce(fn));
}

async function mutateOnce<T>(fn: (db: Database) => T): Promise<T> {
  const now = today();
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const snap = await snapshot(attempt > 0);
    const prepared = await prepare(snap.db, now);
    const db = prepared.dirty ? prepared.db : cloneWithFacts(prepared.db);
    const result = fn(db);
    if (await commit(db, snap.ver)) return result;
    await sleep(20 + Math.random() * 60 * (attempt + 1));
  }
  throw new Error('Database sibuk, coba lagi.');
}

export async function resetDb(): Promise<Database> {
  const catalog = await loadCatalog();
  const before = await loadDb().catch(() => null);
  const db = await withFacts(buildSeed(today(), catalog));
  // Uploaded FY targets (region / MT channel) are kept: the rebuilt salesmen get their split.
  if (before?.regionTargets?.length) {
    db.regionTargets = before.regionTargets;
    allocateRegionTargets(db, catalog);
    if (hasRegionTargets(db, periodOf(db.dataAsOf))) db.dummy = { ...(db.dummy ?? { salesmen: true, focusSkus: true, operational: true, targets: false }), targets: false };
  }
  runAlerts(db, today());
  db.lastAlertRun = today();
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const snap = await snapshot(true);
    if (await commit(db, snap.ver)) return db;
  }
  throw new Error('Database sibuk, coba lagi.');
}

/** Stores an activity photo outside the main document (Redis) and returns the URL to save. */
export async function savePhoto(dataUrl: string, id: string): Promise<string> {
  const r = kv();
  if (!r) return dataUrl; // file backend: keep inline
  await r.set(KEY(`photo:${id}`), dataUrl);
  return `/api/photos/${id}`;
}

export async function loadPhoto(id: string): Promise<string | null> {
  const r = kv();
  return r ? r.get<string>(KEY(`photo:${id}`)) : null;
}

// ---------- DMA snapshot (separate key / file; replaced wholesale by each sync) ----------
const DMA_FILE = path.join(process.cwd(), 'data', 'dma.json');

export async function loadDma(): Promise<DmaStore> {
  const r = kv();
  try {
    const raw = r ? await r.get<string>(KEY('dma')) : fs.existsSync(DMA_FILE) ? fs.readFileSync(DMA_FILE, 'utf8') : null;
    return raw ? (JSON.parse(raw) as DmaStore) : { snapshot: null };
  } catch {
    return { snapshot: null };
  }
}

export async function saveDma(store: DmaStore): Promise<void> {
  const r = kv();
  const raw = JSON.stringify(store);
  if (r) await r.set(KEY('dma'), raw);
  else {
    fs.mkdirSync(path.dirname(DMA_FILE), { recursive: true });
    fs.writeFileSync(DMA_FILE, raw);
  }
}

// ---------- Fabric delegated login (encrypted refresh token; separate key / file) ----------
const FABRIC_AUTH_FILE = path.join(process.cwd(), 'data', 'fabric-auth.json');

export async function loadFabricAuth(): Promise<FabricAuthStore> {
  const r = kv();
  try {
    const raw = r ? await r.get<string>(KEY('fabric-auth')) : fs.existsSync(FABRIC_AUTH_FILE) ? fs.readFileSync(FABRIC_AUTH_FILE, 'utf8') : null;
    return raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) as FabricAuthStore : {};
  } catch {
    return {};
  }
}

export async function saveFabricAuth(store: FabricAuthStore): Promise<void> {
  const r = kv();
  const raw = JSON.stringify(store);
  if (r) await r.set(KEY('fabric-auth'), raw);
  else {
    fs.mkdirSync(path.dirname(FABRIC_AUTH_FILE), { recursive: true });
    fs.writeFileSync(FABRIC_AUTH_FILE, raw, { mode: 0o600 });
  }
}

let auditSeq = 0;
export function audit(db: Database, entry: Omit<AuditEntry, 'id' | 'at'>) {
  db.audit.push({ ...entry, id: `AUD-${Date.now().toString(36)}-${++auditSeq}`, at: new Date().toISOString() });
  if (db.audit.length > 5000) db.audit.splice(0, db.audit.length - 5000);
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ---------- DMA catalog (master data source for reseeds) and facts (actual sales behind every KPI) ----------
const CATALOG_FILE = path.join(process.cwd(), 'data', 'dma-catalog.json');
const FACTS_FILE = path.join(process.cwd(), 'data', 'dma-facts.json');

export async function loadCatalog(): Promise<DmaCatalog | null> {
  const r = kv();
  try {
    const raw = r ? await r.get<string>(KEY('dma-catalog')) : fs.existsSync(CATALOG_FILE) ? fs.readFileSync(CATALOG_FILE, 'utf8') : null;
    return raw ? (JSON.parse(raw) as DmaCatalog) : null;
  } catch {
    return null;
  }
}

export async function saveCatalog(catalog: DmaCatalog): Promise<void> {
  const raw = JSON.stringify(catalog);
  const r = kv();
  if (r) await r.set(KEY('dma-catalog'), raw);
  else {
    fs.mkdirSync(path.dirname(CATALOG_FILE), { recursive: true });
    fs.writeFileSync(CATALOG_FILE, raw);
  }
}

/** Facts are read on most pages: cached per server instance, refetched only when the version key changes. */
let factsCache: { ver: string; facts: Facts } | null = null;

export async function loadFacts(): Promise<Facts | null> {
  const r = kv();
  try {
    if (r) {
      const ver = String((await r.get<string>(KEY('dma-facts:ver'))) ?? '');
      if (!ver) return null;
      if (factsCache?.ver === ver) return factsCache.facts;
      const raw = await r.get<string>(KEY('dma-facts'));
      if (!raw) return null;
      factsCache = { ver, facts: JSON.parse(raw) as Facts };
      return factsCache.facts;
    }
    if (!fs.existsSync(FACTS_FILE)) return null;
    const ver = String(fs.statSync(FACTS_FILE).mtimeMs);
    if (factsCache?.ver === ver) return factsCache.facts;
    factsCache = { ver, facts: JSON.parse(fs.readFileSync(FACTS_FILE, 'utf8')) as Facts };
    return factsCache.facts;
  } catch {
    return null;
  }
}

export async function saveFacts(facts: Facts): Promise<void> {
  const raw = JSON.stringify(facts);
  const r = kv();
  const ver = `${Date.now()}`;
  if (r) {
    await r.set(KEY('dma-facts'), raw);
    await r.set(KEY('dma-facts:ver'), ver);
  } else {
    fs.mkdirSync(path.dirname(FACTS_FILE), { recursive: true });
    fs.writeFileSync(FACTS_FILE, raw);
  }
  factsCache = null;
}

/** Replaces the whole db (DMA master rebuild); the caller provides the new state. */
export async function replaceDb(build: () => Database): Promise<Database> {
  return withWriteLock(async () => {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const snap = await snapshot(true);
      const db = build();
      if (await commit(db, snap.ver)) return db;
    }
    throw new Error('Database sibuk, coba lagi.');
  });
}
