// Domain model — mirrors "Entitas data utama" in the PRD.
// Stored in data/db.json for the MVP; each collection maps 1:1 to a future Postgres table.

// Two login roles: Trade Marketing (national, full access) and BRM (one account per region; the BRM
// records every activity of the region's salesmen). Salesmen are master data only — they never log in.
export type Role = 'tm' | 'brm' | 'salesman';
export type Channel = 'GT' | 'MT';

export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  managerId: string | null;
  regionId: string | null;
  areaId: string | null;
  channel: Channel | null;
  prefs?: { quietStart: string; quietEnd: string };
}

/** `code` matches the REGION column of the Himalaya sales data (DMA / DMS). */
export interface Region { id: string; code: string; name: string }
export interface Area { id: string; name: string; regionId: string }
export interface Distributor { id: string; code: string; name: string; areaId: string }

export type PipelineStage = 'prospek' | 'dikunjungi' | 'negosiasi' | 'registered';
export interface Outlet {
  id: string;
  code: string;
  name: string;
  type: string;
  channel: Channel;
  areaId: string;
  distributorId: string;
  salesmanId: string;
  isTop: boolean;
  /** Channel as the Sales Dashboard names it (DMA channel, e.g. GT / MTKA); demo outlets fall back to `channel`. */
  dmaChannel?: string;
  status: 'existing' | 'prospek';
  stage?: PipelineStage;
}

export interface Sku { id: string; code: string; name: string; brand: string; category: string; isFocus: boolean }

/** Monthly target per salesman (area/region/national targets are the sum). */
export interface Target { period: string; salesmanId: string; value: number }

/** Monthly target of a DMA region (region code) or an MT channel (`MT|HABA`), from the FY target sheet. */
export interface RegionTarget { period: string; key: string; value: number }

/** Daily secondary sales line (data H-1 from DMS / upload). */
export interface Sale { date: string; outletId: string; skuId: string; qty: number; value: number }

/** Closed-month totals used for MoM / YoY comparison (ST-06). */
export interface HistoricalSale { period: string; salesmanId: string; value: number }

export interface Calendar { holidays: string[]; workSaturday: boolean }

export interface Settings {
  onTrackPct: number; // projected >= -> On track
  atRiskPct: number; // projected >= -> At risk, below -> Off track
  statusFromWorkday: number; // status hidden before this workday
  earlyWarningWorkday: number; // RA-05
  topOutletAlertDay: number; // RA-01: day-of-month X
  escalationDays: number; // RA-04
  feedbackReminderDays: number; // RA-06
  checklistTemplate: string[];
  /** Per-visit checklist ticked in the quick log (Go-to-Market). */
  visitChecklist: string[];
}

export type WorkStatus = 'not_started' | 'in_progress' | 'done';

/** GA-01 Monthly action plan per area. */
export interface ActionPlan {
  id: string;
  period: string;
  areaId: string;
  objective: string;
  target: string;
  picId: string;
  dueDate: string;
  status: WorkStatus;
  progress: number;
  createdBy: string;
  createdAt: string;
}

export const ACTIVITY_TYPES = {
  distributor_followup: 'Distributor follow-up',
  outlet_visit: 'Existing outlet visit',
  new_outlet: 'New outlet prospecting',
  activation: 'Activation',
  display: 'Display / merchandising',
  other: 'Lainnya',
} as const;
export type ActivityType = keyof typeof ACTIVITY_TYPES;

export const ACTIVITY_RESULTS = [
  'Order didapat',
  'Follow-up minggu depan',
  'Display terpasang',
  'Stok aman',
  'Toko tutup',
  'Owner tidak ada',
  'Tidak tertarik',
] as const;

/** GA-02 / GA-04 activity to-do, completed via quick log. */
export interface Activity {
  id: string;
  type: ActivityType;
  title: string;
  outletId: string | null;
  distributorId: string | null;
  assigneeId: string;
  creatorId: string;
  dueDate: string;
  status: 'planned' | 'done';
  result?: string;
  note?: string;
  photo?: string;
  geo?: { lat: number; lng: number };
  /** Visit-checklist items ticked when the activity was logged (subset of settings.visitChecklist). */
  checks?: string[];
  /** New outlet prospecting: where the (not yet listed) store sits — region and Sales Dashboard channel. */
  prospect?: { regionId: string; channel: string };
  loggedAt?: string;
  createdAt: string;
}

/** GA-05 opportunity log. */
export interface Opportunity {
  id: string;
  type: 'activation' | 'distribution' | 'acceleration';
  outletId: string;
  description: string;
  estValue: number;
  status: 'open' | 'won' | 'lost';
  ownerId: string;
  createdAt: string;
}

export type CoachingType = 'field' | 'review' | '1on1';
export interface ChecklistItem { indicator: string; coach: boolean; coached: boolean | null; text: string }

export interface CoachingSession {
  id: string;
  coachId: string;
  coachedId: string;
  date: string;
  areaId: string;
  topic: string;
  type: CoachingType;
  checklist: ChecklistItem[];
  feedback?: string;
  feedbackAt?: string;
  rating?: number;
  closedAt?: string;
  createdAt: string;
}

export interface CoachingAction {
  id: string;
  sessionId: string;
  description: string;
  picId: string;
  dueDate: string;
  successMeasure: string;
  status: WorkStatus;
  progress: number;
  updatedAt: string;
}

export type AlertType = 'RA-01' | 'RA-02' | 'RA-03' | 'RA-04' | 'RA-05' | 'RA-06' | 'RA-07';
export interface Notification {
  id: string;
  key: string;
  type: AlertType;
  userId: string;
  title: string;
  body: string;
  href: string;
  dueDate?: string;
  createdAt: string;
  readAt?: string;
  snoozedUntil?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string;
  entity: string;
  entityId: string;
  action: string;
  detail?: string;
}

/** Bump when the shape or the role model changes: older stored data is regenerated. */
export const SCHEMA_VERSION = 2;

export interface Database {
  version: number;
  seededFor: string;
  dataAsOf: string;
  lastAlertRun?: string;
  users: User[];
  regions: Region[];
  areas: Area[];
  distributors: Distributor[];
  outlets: Outlet[];
  skus: Sku[];
  targets: Target[];
  /** Region / MT-channel targets as uploaded; salesman targets of those months are split from them. */
  regionTargets?: RegionTarget[];
  sales: Sale[];
  history: HistoricalSale[];
  calendar: Calendar;
  settings: Settings;
  actionPlans: ActionPlan[];
  activities: Activity[];
  opportunities: Opportunity[];
  sessions: CoachingSession[];
  coachingActions: CoachingAction[];
  notifications: Notification[];
  audit: AuditEntry[];
  processedClientIds: string[];
  /** 'dma': regions/areas/outlets/SKUs come from the DMA catalog and actual sales from the DMA facts doc
   *  (db.sales/db.history stay empty). Absent = demo data / CSV upload. */
  master?: 'demo' | 'dma';
  /** What is still placeholder (shown with a small *). Targets turn real once a target file is uploaded. */
  dummy?: { salesmen: boolean; targets: boolean; focusSkus: boolean; operational: boolean };
}

// ---------- DMA secondary sales (Microsoft Fabric, same source as the Himalaya Sales Dashboard) ----------
// Stored apart from the main document (it is refreshed wholesale by the sync job).

/** Net DBP per day × region × branch × channel (current and previous month). */
export interface DmaDaily { date: string; region: string; branch: string; channel: string; net: number; qty: number }
/** Net DBP per month × region × channel × category (last 13 months, for MoM / YoY). */
export interface DmaMonthly { period: string; region: string; channel: string; category: string; net: number }
/** Size of the source dataset (for sizing decisions; shown in Admin). */
export interface DmaProfile { rows: number; rowsCurrentMonth: number; customers: number; customersCurrentMonth: number; customersLast3m: number; products: number; productsCurrentMonth: number; branches: number; regions: string[]; periods: string[]; custProdDayRowsCurrentMonth: number; custDayRowsCurrentMonth: number; bytes: number }
export interface DmaSnapshot { syncedAt: string; table: string; maxDate: string | null; daily: DmaDaily[]; monthly: DmaMonthly[]; profile?: DmaProfile }
export interface DmaStore {
  snapshot: DmaSnapshot | null; lastAttempt?: string; ok?: boolean; error?: string;
  /** Result of the last master/facts update (Sales Dashboard source). */
  master?: { rebuilt: boolean; areas: number; outlets: number; salesmen: number; skus: number; unmapped: { net: number; areas: string[] } };
}
/** Sealed secret (AES-256-GCM); only the server can open it. */
export interface Sealed { ciphertext: string; iv: string }
/**
 * Delegated Fabric login (same approach as the Sales Dashboard): a Trade Marketing user signs in with their own
 * Microsoft account via device code; the rotated refresh token is kept encrypted. Never sent to the browser.
 */
export interface FabricAuthStore {
  credential?: Sealed & { account: string; tenantId: string; connectedAt: string; updatedAt: string; connectedBy: string; lastError?: string };
  pending?: Sealed & { userCode: string; verificationUri: string; expiresAt: string; interval: number; startedBy: string };
}

// ---------- DMA master + facts (from the Himalaya Sales Dashboard dataset) ----------

/** Master data derived from DMA, kept so a reseed (month rollover / reset) can rebuild without a new download. */
export interface DmaCatalog {
  asOf: string;
  syncedAt: string;
  areas: { key: string; regionCode: string; name: string; channel: Channel; net3m: number; customers3m: number }[];
  /** Biggest customers per area (enough for every salesman's outlet list); the rest stay in the facts only. */
  customers: { key: string; name: string; area: string; group: string; channel?: string; net3m: number }[];
  products: { key: string; name: string; category: string; net3m: number }[];
}

/**
 * Actual sales the KPIs read. In DMA mode built at sync time from the dashboard dataset (every customer assigned to a
 * salesman of its area: the outlet's salesman when it is in the master list, otherwise a stable hash), so salesman
 * totals add up to the real branch / region / national totals. In demo mode derived from db.sales / db.history.
 */
export interface Facts {
  source: 'dma' | 'demo';
  asOf: string;
  period: string;
  syncedAt?: string;
  /** salesmanId → date (YYYY-MM-DD, current month) → net */
  daily: Record<string, Record<string, number>>;
  /** outletId → current month facts; `last` = last order date within the last 13 months */
  outlets: Record<string, { mtd: number; last: string | null; days: number; skus: string[] }>;
  /** salesmanId → skuId → net (current month) */
  sku: Record<string, Record<string, number>>;
  /** salesmanId → last month / same month last year */
  hist: Record<string, { lm: number; ly: number }>;
  /** DMA rows that matched no area in the master (new branch since the last reseed). */
  unmapped: { net: number; areas: string[] };
}
