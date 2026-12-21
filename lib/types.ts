// Domain model — mirrors "Entitas data utama" in the PRD.
// Stored in data/db.json for the MVP; each collection maps 1:1 to a future Postgres table.

export type Role = 'salesman' | 'supervisor' | 'asm' | 'rsm' | 'nsm' | 'admin';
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

export interface Region { id: string; name: string }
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
  status: 'existing' | 'prospek';
  stage?: PipelineStage;
}

export interface Sku { id: string; code: string; name: string; brand: string; category: string; isFocus: boolean }

/** Monthly target per salesman (area/region/national targets are the sum). */
export interface Target { period: string; salesmanId: string; value: number }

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
}
