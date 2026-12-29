// Single write path: every mutation is a named command, permission-checked against the PRD matrix
// and audit-logged. The offline queue replays these same commands (deduped by clientId).
import type { ActivityType, ChecklistItem, CoachingType, Database, PipelineStage, User, WorkStatus } from './types.ts';
import { ACTIVITY_TYPES } from './types.ts';
import { actsFor, can, scopeRegionIds, scopeUserIds, scopeAreaIds } from './permissions.ts';
import { periodOf } from './dates.ts';

export class ActionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string, required = true): string => {
  const v = p[k];
  if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 2000);
  if (required) throw new ActionError(`Field "${k}" wajib diisi.`);
  return '';
};
const num = (p: Payload, k: string, min = 0, max = Number.MAX_SAFE_INTEGER): number => {
  const v = Number(p[k]);
  if (!Number.isFinite(v)) throw new ActionError(`Field "${k}" harus angka.`);
  return Math.min(Math.max(v, min), max);
};
const date = (p: Payload, k: string): string => {
  const v = str(p, k);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ActionError(`Tanggal "${k}" tidak valid.`);
  return v;
};
const deny = (msg = 'Anda tidak punya akses untuk aksi ini.') => {
  throw new ActionError(msg, 403);
};
const statusFor = (progress: number): WorkStatus => (progress >= 100 ? 'done' : progress > 0 ? 'in_progress' : 'not_started');

export interface Ctx {
  db: Database;
  user: User;
  now: string; // ISO timestamp
  newId: (prefix: string) => string;
  audit: (entity: string, entityId: string, action: string, detail?: string) => void;
}

export const OFFLINE_SAFE = new Set(['activity.log', 'activity.check', 'coaching.feedback', 'coachingAction.progress', 'notification.read']);

export function handleAction(ctx: Ctx, action: string, p: Payload): unknown {
  const { db, user, now } = ctx;
  const inScope = scopeUserIds(db, user);
  const ensureInScope = (userId: string) => {
    if (!inScope.has(userId)) deny('User di luar region Anda.');
  };
  /** May log / tick this to-do: assignee or creator, or a manager whose scope covers the assignee. */
  const canWorkOn = (a: { assigneeId: string; creatorId: string }) =>
    actsFor(db, user, a.assigneeId) || a.creatorId === user.id || (can.createActivity(user) && inScope.has(a.assigneeId));

  switch (action) {
    // ---------- Modul 2: Go-to-Market activity ----------
    case 'activity.create': {
      if (!can.createActivity(user)) deny('Hanya BRM / Trade Marketing yang dapat membuat to-do.');
      const type = str(p, 'type') as ActivityType;
      if (!(type in ACTIVITY_TYPES)) throw new ActionError('Tipe aktivitas tidak dikenal.');
      const assigneeId = str(p, 'assigneeId');
      ensureInScope(assigneeId);
      const outletId = str(p, 'outletId', false) || null;
      const distributorId = str(p, 'distributorId', false) || null;
      const outlet = outletId ? db.outlets.find((o) => o.id === outletId) : null;
      const dist = distributorId ? db.distributors.find((d) => d.id === distributorId) : null;
      const id = ctx.newId('ACT');
      db.activities.push({
        id, type, assigneeId, creatorId: user.id, outletId, distributorId,
        title: str(p, 'title', false) || `${ACTIVITY_TYPES[type]} — ${outlet?.name ?? dist?.name ?? 'umum'}`,
        dueDate: date(p, 'dueDate'), status: 'planned', createdAt: now,
      });
      ctx.audit('activity', id, 'create', `assignee ${assigneeId}`);
      return { id };
    }
    case 'activity.log': {
      // Quick log (GA-04): complete an existing to-do, or (coaches only) log an ad-hoc activity.
      if (!can.quickLog(user)) deny();
      const activityId = str(p, 'activityId', false);
      // Visit checklist: only items from the current template are kept.
      const checks = Array.isArray(p.checks) ? db.settings.visitChecklist.filter((c) => (p.checks as unknown[]).includes(c)) : [];
      // Visits send a result and / or checklist items; other activities may have neither.
      const given = str(p, 'result', false) || (checks.length ? 'Ceklis kunjungan' : '');
      const note = str(p, 'note', false).slice(0, 280) || undefined;
      const photo = typeof p.photo === 'string' && (/^data:image\//.test(p.photo) || /^\/api\/photos\/[\w-]+$/.test(p.photo)) && p.photo.length < 400_000 ? p.photo : undefined;
      const geo = p.geo && typeof p.geo === 'object' ? { lat: Number((p.geo as Payload).lat), lng: Number((p.geo as Payload).lng) } : undefined;
      if (activityId) {
        const a = db.activities.find((x) => x.id === activityId);
        if (!a) throw new ActionError('To-do tidak ditemukan.', 404);
        if (!canWorkOn(a)) deny();
        const result = given || (a.result && a.result !== 'Selesai' ? a.result : 'Tercatat');
        Object.assign(a, { status: 'done', result, note, photo, geo, checks: checks.length ? checks : a.checks, loggedAt: now });
        ctx.audit('activity', a.id, 'log', result);
        return { id: a.id };
      }
      if (!can.createActivity(user)) deny();
      const type = str(p, 'type') as ActivityType;
      if (!(type in ACTIVITY_TYPES)) throw new ActionError('Tipe aktivitas tidak dikenal.');
      const outletId = str(p, 'outletId', false) || null;
      const distributorId = str(p, 'distributorId', false) || null;
      const outlet = outletId ? db.outlets.find((o) => o.id === outletId) : undefined;
      if (outletId && (!outlet || !inScope.has(outlet.salesmanId))) deny('Outlet di luar region Anda.');
      // New outlet prospecting: the store is not in the master yet, its name is typed in.
      const storeName = str(p, 'storeName', false).trim().slice(0, 120);
      if (type === 'new_outlet' && !outletId && !storeName) throw new ActionError('Nama toko wajib diisi.');
      let prospect: { regionId: string; channel: string } | undefined;
      let prospectOwner: string | undefined;
      if (type === 'new_outlet' && !outletId) {
        const regionId = str(p, 'regionId', false) || user.regionId || '';
        if (!scopeRegionIds(db, user).has(regionId)) deny('Region di luar scope Anda.');
        const channel = str(p, 'channel', false).trim().toUpperCase().slice(0, 40);
        if (!channel) throw new ActionError('Channel wajib dipilih.');
        prospect = { regionId, channel };
        // Logged by TM for a region: it lands on that region's manager, so region views show it.
        prospectOwner = user.regionId === regionId ? user.id : db.users.find((u) => u.role === 'brm' && u.regionId === regionId)?.id;
      }
      const target = outlet?.name ?? (storeName || db.distributors.find((d) => d.id === distributorId)?.name) ?? 'umum';
      const result = given || 'Tercatat';
      const id = ctx.newId('ACT');
      // The visit belongs to the outlet's salesman; the BRM is recorded as the writer.
      db.activities.push({
        id, type, outletId, distributorId, assigneeId: outlet?.salesmanId ?? prospectOwner ?? user.id, creatorId: user.id, title: `${ACTIVITY_TYPES[type]} — ${target}${prospect ? ` (${prospect.channel})` : ''}`,
        dueDate: now.slice(0, 10), status: 'done', result, note, photo, geo, checks: checks.length ? checks : undefined, prospect, loggedAt: now, createdAt: now,
      });
      ctx.audit('activity', id, 'log', `ad-hoc: ${result}`);
      return { id };
    }
    case 'activity.check': {
      // One-tap checkmark: tick a to-do done (details can be added later via quick log) or untick it.
      const a = db.activities.find((x) => x.id === str(p, 'id'));
      if (!a) throw new ActionError('To-do tidak ditemukan.', 404);
      if (!can.quickLog(user) || !canWorkOn(a)) deny();
      const done = p.done === undefined ? a.status !== 'done' : Boolean(p.done);
      if (done) Object.assign(a, { status: 'done', result: a.result ?? 'Selesai', loggedAt: a.loggedAt ?? now });
      else Object.assign(a, { status: 'planned', result: undefined, note: undefined, photo: undefined, geo: undefined, checks: undefined, loggedAt: undefined });
      ctx.audit('activity', a.id, done ? 'check' : 'uncheck');
      return { ok: true, done };
    }
    case 'activity.delete': {
      const a = db.activities.find((x) => x.id === str(p, 'id'));
      if (!a) throw new ActionError('To-do tidak ditemukan.', 404);
      if (a.creatorId !== user.id && user.role !== 'tm') deny('Hanya pembuat to-do yang dapat menghapus.');
      db.activities = db.activities.filter((x) => x !== a);
      ctx.audit('activity', a.id, 'delete');
      return { ok: true };
    }
    case 'actionPlan.create': {
      if (!can.createActivity(user)) deny();
      const areaId = str(p, 'areaId');
      if (!scopeAreaIds(db, user).has(areaId)) deny('Area di luar scope Anda.');
      const picId = str(p, 'picId');
      if (!db.users.some((u) => u.id === picId)) throw new ActionError('PIC tidak ditemukan.');
      const id = ctx.newId('AP');
      db.actionPlans.push({
        id, period: periodOf(date(p, 'dueDate')), areaId, objective: str(p, 'objective'), target: str(p, 'target'),
        picId, dueDate: date(p, 'dueDate'), status: 'not_started', progress: 0, createdBy: user.id, createdAt: now,
      });
      ctx.audit('actionPlan', id, 'create');
      return { id };
    }
    case 'actionPlan.progress': {
      const plan = db.actionPlans.find((x) => x.id === str(p, 'id'));
      if (!plan) throw new ActionError('Action plan tidak ditemukan.', 404);
      const isOwner = plan.createdBy === user.id || user.role === 'tm';
      if (!actsFor(db, user, plan.picId) && !isOwner) deny('Hanya PIC atau pembuat yang dapat update progress.');
      let progress = num(p, 'progress', 0, 100);
      if (progress >= 100 && !isOwner) progress = 99; // close is reserved for the creator
      const before = `${plan.status} ${plan.progress}%`;
      plan.progress = progress;
      plan.status = statusFor(progress);
      ctx.audit('actionPlan', plan.id, 'progress', `${before} → ${plan.status} ${progress}%`);
      return { ok: true };
    }
    case 'opportunity.create': {
      if (!can.createActivity(user)) deny();
      const outletId = str(p, 'outletId');
      const outlet = db.outlets.find((o) => o.id === outletId);
      if (!outlet || !inScope.has(outlet.salesmanId)) deny('Outlet di luar scope Anda.');
      const type = str(p, 'type') as 'activation' | 'distribution' | 'acceleration';
      if (!['activation', 'distribution', 'acceleration'].includes(type)) throw new ActionError('Tipe opportunity tidak valid.');
      const id = ctx.newId('OPP');
      db.opportunities.push({ id, type, outletId, description: str(p, 'description'), estValue: num(p, 'estValue', 0), status: 'open', ownerId: user.id, createdAt: now });
      ctx.audit('opportunity', id, 'create');
      return { id };
    }
    case 'opportunity.status': {
      const o = db.opportunities.find((x) => x.id === str(p, 'id'));
      if (!o) throw new ActionError('Opportunity tidak ditemukan.', 404);
      if (!inScope.has(o.ownerId)) deny();
      const status = str(p, 'status') as 'open' | 'won' | 'lost';
      if (!['open', 'won', 'lost'].includes(status)) throw new ActionError('Status tidak valid.');
      o.status = status;
      ctx.audit('opportunity', o.id, 'status', status);
      return { ok: true };
    }
    case 'outlet.stage': {
      if (!can.createActivity(user)) deny();
      const o = db.outlets.find((x) => x.id === str(p, 'id'));
      if (!o || !inScope.has(o.salesmanId)) deny('Outlet di luar scope Anda.');
      const stage = str(p, 'stage') as PipelineStage;
      if (!['prospek', 'dikunjungi', 'negosiasi', 'registered'].includes(stage)) throw new ActionError('Stage tidak valid.');
      o!.stage = stage;
      if (stage === 'registered') o!.status = 'existing';
      ctx.audit('outlet', o!.id, 'stage', stage);
      return { ok: true };
    }
    case 'outlet.assign': {
      // Outlet mapping: move an outlet to another salesman (BRM within its region, TM anywhere).
      if (!can.createActivity(user)) deny();
      const o = db.outlets.find((x) => x.id === str(p, 'id'));
      if (!o || !inScope.has(o.salesmanId)) deny('Outlet di luar region Anda.');
      const sls = db.users.find((u) => u.id === str(p, 'salesmanId') && u.role === 'salesman');
      if (!sls) throw new ActionError('Salesman tidak valid.');
      ensureInScope(sls.id);
      const from = o!.salesmanId;
      if (from === sls.id) return { ok: true };
      o!.salesmanId = sls.id;
      if (o!.areaId !== sls.areaId) {
        o!.areaId = sls.areaId!;
        o!.distributorId = db.distributors.find((d) => d.areaId === sls.areaId)?.id ?? o!.distributorId;
      }
      // Open to-dos follow the outlet to its new salesman.
      db.activities.forEach((a) => { if (a.outletId === o!.id && a.status === 'planned' && a.assigneeId === from) a.assigneeId = sls.id; });
      ctx.audit('outlet', o!.id, 'assign', `${from} → ${sls.id}`);
      return { ok: true };
    }
    case 'outlet.createProspect': {
      if (!can.createActivity(user)) deny();
      const salesmanId = str(p, 'salesmanId');
      ensureInScope(salesmanId);
      const sls = db.users.find((u) => u.id === salesmanId && u.role === 'salesman');
      if (!sls) throw new ActionError('Salesman tidak valid.');
      const id = ctx.newId('P');
      db.outlets.push({
        id, code: id.toUpperCase(), name: str(p, 'name'), type: 'Prospek', channel: sls.channel ?? 'GT', areaId: sls.areaId!,
        distributorId: db.distributors.find((d) => d.areaId === sls.areaId)?.id ?? '', salesmanId, isTop: false, status: 'prospek', stage: 'prospek',
      });
      ctx.audit('outlet', id, 'create', 'prospek');
      return { id };
    }

    // ---------- Modul 3: Coaching ----------
    case 'coaching.create': {
      if (!can.createCoaching(user)) deny('Hanya BRM / Trade Marketing yang dapat membuat sesi.');
      const coachedId = str(p, 'coachedId');
      if (coachedId === user.id) throw new ActionError('Tidak bisa coaching diri sendiri.');
      ensureInScope(coachedId);
      const coached = db.users.find((u) => u.id === coachedId)!;
      const type = str(p, 'type') as CoachingType;
      if (!['field', 'review', '1on1'].includes(type)) throw new ActionError('Tipe sesi tidak valid.');
      const items = Array.isArray(p.checklist) ? (p.checklist as Payload[]) : [];
      const checklist: ChecklistItem[] = db.settings.checklistTemplate.map((indicator, i) => ({
        indicator,
        coach: Boolean(items[i]?.coach),
        coached: null,
        text: typeof items[i]?.text === 'string' ? String(items[i].text).slice(0, 500) : '',
      }));
      const id = ctx.newId('CS');
      db.sessions.push({
        id, coachId: user.id, coachedId, date: date(p, 'date'), areaId: coached.areaId ?? db.areas.find((a) => a.regionId === coached.regionId)?.id ?? db.areas[0].id,
        topic: str(p, 'topic'), type, checklist, createdAt: now,
      });
      const actions = Array.isArray(p.actions) ? (p.actions as Payload[]) : [];
      for (const a of actions) {
        if (!a || typeof a.description !== 'string' || !a.description.trim()) continue;
        const picId = typeof a.picId === 'string' && db.users.some((u) => u.id === a.picId) ? a.picId : coachedId;
        db.coachingActions.push({
          id: ctx.newId('CA'), sessionId: id, description: a.description.trim().slice(0, 500), picId,
          dueDate: date(a, 'dueDate'), successMeasure: typeof a.successMeasure === 'string' ? a.successMeasure.slice(0, 300) : '',
          status: 'not_started', progress: 0, updatedAt: now,
        });
      }
      if (can.login(coached)) {
        db.notifications.push({
          id: ctx.newId('N'), key: `SC:${id}`, type: 'RA-06', userId: coachedId, title: 'Sesi coaching baru',
          body: `${user.name} membuat sesi "${str(p, 'topic')}". Isi checklist & feedback Anda.`, href: `/coaching/${id}`, createdAt: now,
        });
      }
      ctx.audit('coaching', id, 'create', `coached ${coachedId}`);
      return { id };
    }
    case 'coaching.feedback': {
      const s = db.sessions.find((x) => x.id === str(p, 'id'));
      if (!s) throw new ActionError('Sesi tidak ditemukan.', 404);
      // Coached BRM answers personally; a salesman's answers are entered by their BRM / TM.
      if (!actsFor(db, user, s.coachedId)) deny('Feedback hanya untuk sesi milik Anda atau salesman Anda.');
      if (s.closedAt) throw new ActionError('Sesi sudah ditutup.');
      const answers = Array.isArray(p.coached) ? (p.coached as unknown[]) : [];
      s.checklist.forEach((item, i) => {
        if (typeof answers[i] === 'boolean') item.coached = answers[i] as boolean;
      });
      s.feedback = str(p, 'feedback');
      s.feedbackAt = now;
      if (p.rating !== undefined && p.rating !== null && p.rating !== '') s.rating = num(p, 'rating', 1, 5);
      ctx.audit('coaching', s.id, 'feedback', s.checklist.map((c) => (c.coached ? 'Y' : 'N')).join(''));
      return { ok: true };
    }
    case 'coaching.updateChecklist': {
      const s = db.sessions.find((x) => x.id === str(p, 'id'));
      if (!s) throw new ActionError('Sesi tidak ditemukan.', 404);
      if (s.coachId !== user.id) deny('Hanya coach yang dapat mengubah checklist.');
      if (s.closedAt) throw new ActionError('Sesi sudah ditutup.');
      const items = Array.isArray(p.checklist) ? (p.checklist as Payload[]) : [];
      s.checklist.forEach((item, i) => {
        if (!items[i]) return;
        item.coach = Boolean(items[i].coach);
        if (typeof items[i].text === 'string') item.text = String(items[i].text).slice(0, 500);
      });
      ctx.audit('coaching', s.id, 'checklist');
      return { ok: true };
    }
    case 'coaching.addAction': {
      const s = db.sessions.find((x) => x.id === str(p, 'sessionId'));
      if (!s) throw new ActionError('Sesi tidak ditemukan.', 404);
      if (s.coachId !== user.id) deny('Hanya coach yang dapat menambah action plan.');
      const picId = str(p, 'picId');
      if (!db.users.some((u) => u.id === picId)) throw new ActionError('PIC tidak ditemukan.');
      const id = ctx.newId('CA');
      db.coachingActions.push({ id, sessionId: s.id, description: str(p, 'description'), picId, dueDate: date(p, 'dueDate'), successMeasure: str(p, 'successMeasure', false), status: 'not_started', progress: 0, updatedAt: now });
      ctx.audit('coachingAction', id, 'create');
      return { id };
    }
    case 'coaching.close': {
      const s = db.sessions.find((x) => x.id === str(p, 'id'));
      if (!s) throw new ActionError('Sesi tidak ditemukan.', 404);
      if (s.coachId !== user.id) deny('Hanya coach pembuat sesi yang dapat menutup sesi.');
      s.closedAt = now;
      ctx.audit('coaching', s.id, 'close');
      return { ok: true };
    }
    case 'coachingAction.progress': {
      const a = db.coachingActions.find((x) => x.id === str(p, 'id'));
      if (!a) throw new ActionError('Action plan tidak ditemukan.', 404);
      const s = db.sessions.find((x) => x.id === a.sessionId)!;
      const isCoach = s.coachId === user.id;
      if (!actsFor(db, user, a.picId) && !isCoach) deny('Hanya PIC atau coach yang dapat update progress.');
      let progress = num(p, 'progress', 0, 100);
      // PRD: status can only be closed (Done) by the coach who created it.
      if (progress >= 100 && !isCoach) progress = 99;
      const before = `${a.status} ${a.progress}%`;
      a.progress = progress;
      a.status = statusFor(progress);
      a.updatedAt = now;
      ctx.audit('coachingAction', a.id, 'progress', `${before} → ${a.status} ${progress}%`);
      return { ok: true, capped: progress === 99 && !isCoach };
    }

    // ---------- Modul 4: Inbox ----------
    case 'notification.read': {
      const ids = Array.isArray(p.ids) ? (p.ids as string[]) : [str(p, 'id')];
      db.notifications.forEach((n) => {
        if (n.userId === user.id && ids.includes(n.id)) n.readAt = now;
      });
      return { ok: true };
    }
    case 'notification.readAll': {
      db.notifications.forEach((n) => {
        if (n.userId === user.id && !n.readAt) n.readAt = now;
      });
      return { ok: true };
    }
    case 'notification.snooze': {
      const n = db.notifications.find((x) => x.id === str(p, 'id') && x.userId === user.id);
      if (!n) throw new ActionError('Notifikasi tidak ditemukan.', 404);
      n.snoozedUntil = date(p, 'until');
      return { ok: true };
    }
    case 'prefs.update': {
      const me = db.users.find((u) => u.id === user.id)!;
      const hhmm = (k: string) => {
        const v = str(p, k);
        if (!/^\d{2}:\d{2}$/.test(v)) throw new ActionError('Format jam HH:MM.');
        return v;
      };
      me.prefs = { quietStart: hhmm('quietStart'), quietEnd: hhmm('quietEnd') };
      return { ok: true };
    }

    // ---------- Admin ----------
    case 'admin.settings': {
      if (!can.admin(user)) deny();
      const s = db.settings;
      s.onTrackPct = num(p, 'onTrackPct', 50, 200);
      s.atRiskPct = Math.min(num(p, 'atRiskPct', 0, 200), s.onTrackPct);
      s.statusFromWorkday = num(p, 'statusFromWorkday', 0, 26);
      s.earlyWarningWorkday = num(p, 'earlyWarningWorkday', 1, 26);
      s.topOutletAlertDay = num(p, 'topOutletAlertDay', 1, 31);
      s.escalationDays = num(p, 'escalationDays', 1, 30);
      s.feedbackReminderDays = num(p, 'feedbackReminderDays', 1, 14);
      ctx.audit('settings', 'thresholds', 'update', JSON.stringify(s).slice(0, 300));
      return { ok: true };
    }
    case 'admin.checklist': {
      if (!can.admin(user)) deny();
      const list = (Array.isArray(p.items) ? p.items : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
      if (!list.length) throw new ActionError('Checklist minimal 1 indicator.');
      db.settings.checklistTemplate = list;
      ctx.audit('settings', 'checklist', 'update', list.join(' | '));
      return { ok: true };
    }
    case 'admin.visitChecklist': {
      if (!can.admin(user)) deny();
      const list = (Array.isArray(p.items) ? p.items : []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 12);
      if (!list.length) throw new ActionError('Ceklis kunjungan minimal 1 item.');
      db.settings.visitChecklist = list;
      ctx.audit('settings', 'visitChecklist', 'update', list.join(' | '));
      return { ok: true };
    }
    case 'admin.toggleTop': {
      if (!can.admin(user)) deny();
      const o = db.outlets.find((x) => x.id === str(p, 'id'));
      if (!o) throw new ActionError('Outlet tidak ditemukan.', 404);
      o.isTop = !o.isTop;
      ctx.audit('outlet', o.id, 'top', String(o.isTop));
      return { ok: true };
    }
    case 'admin.toggleFocus': {
      if (!can.admin(user)) deny();
      const s = db.skus.find((x) => x.id === str(p, 'id'));
      if (!s) throw new ActionError('SKU tidak ditemukan.', 404);
      s.isFocus = !s.isFocus;
      ctx.audit('sku', s.id, 'focus', String(s.isFocus));
      return { ok: true };
    }
    case 'admin.calendar': {
      if (!can.admin(user)) deny();
      const day = date(p, 'date');
      const set = new Set(db.calendar.holidays);
      if (set.has(day)) set.delete(day);
      else set.add(day);
      db.calendar.holidays = [...set].sort();
      ctx.audit('calendar', day, 'toggle');
      return { ok: true };
    }
    case 'admin.workSaturday': {
      if (!can.admin(user)) deny();
      db.calendar.workSaturday = Boolean(p.value);
      ctx.audit('calendar', 'saturday', 'set', String(db.calendar.workSaturday));
      return { ok: true };
    }
    default:
      throw new ActionError(`Aksi "${action}" tidak dikenal.`, 404);
  }
}
