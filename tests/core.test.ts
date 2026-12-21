import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKpi, elapsedWorkingDays, workingDays } from '../lib/kpi.ts';
import { buildSeed } from '../lib/seed.ts';
import { kpiFor, salesmenWhere, compliance } from '../lib/analytics.ts';
import { handleAction, ActionError, type Ctx } from '../lib/actions.ts';
import { runAlerts } from '../lib/alerts.ts';
import { scopeSalesmen } from '../lib/permissions.ts';
import { importSales, parseCsv } from '../lib/csv.ts';
import type { Database } from '../lib/types.ts';

const SETTINGS = { onTrackPct: 100, atRiskPct: 90, statusFromWorkday: 5 };

test('KPI formulas follow the PRD definitions', () => {
  // T=100, A=40, d=10, D=25
  const k = computeKpi(100, 40, 10, 25, SETTINGS);
  assert.equal(k.achievementPct, 40);
  assert.equal(k.gap, 60);
  assert.equal(k.runRate, 4);
  assert.equal(k.requiredRunRate, 4); // 60 / 15
  assert.equal(k.projected, 100); // 40 + 4*15
  assert.equal(k.projectedPct, 100);
  assert.equal(k.status, 'on_track');
});

test('status thresholds and early-month suppression', () => {
  assert.equal(computeKpi(100, 38, 10, 25, SETTINGS).status, 'at_risk'); // 95%
  assert.equal(computeKpi(100, 30, 10, 25, SETTINGS).status, 'off_track'); // 75%
  assert.equal(computeKpi(100, 1, 3, 25, SETTINGS).status, 'pending'); // before workday 5
  assert.equal(computeKpi(100, 120, 25, 25, SETTINGS).requiredRunRate, 0);
});

test('working calendar excludes Sundays and holidays', () => {
  const cal = { holidays: ['2026-12-24', '2026-12-25'], workSaturday: true };
  const days = workingDays('2026-12', cal);
  assert.equal(days.length, 31 - 4 - 2); // 4 Sundays in Dec 2026, 2 holidays
  assert.ok(!days.includes('2026-12-06'));
  assert.equal(elapsedWorkingDays('2026-12', '2026-12-16', cal), 14);
  assert.equal(workingDays('2026-12', { holidays: [], workSaturday: false }).length, 23);
});

function fresh(): Database {
  return buildSeed('2026-12-17');
}
function ctx(db: Database, userId: string): Ctx {
  let n = 0;
  return { db, user: db.users.find((u) => u.id === userId)!, now: '2026-12-17T03:00:00.000Z', newId: (p) => `${p}-t${++n}`, audit: () => {} };
}

test('seed produces a mix of area statuses', () => {
  const db = fresh();
  const statuses = db.areas.map((a) => kpiFor(db, salesmenWhere(db, (u) => u.areaId === a.id)).status);
  assert.ok(statuses.includes('on_track'), statuses.join());
  assert.ok(statuses.some((s) => s === 'off_track' || s === 'at_risk'), statuses.join());
  assert.ok(compliance(db, new Set(db.users.map((u) => u.id))).every((c) => c.planned > 0));
});

test('hierarchy scope: supervisor sees only own team, RSM only own region', () => {
  const db = fresh();
  const spv = db.users.find((u) => u.role === 'supervisor')!;
  const team = scopeSalesmen(db, spv);
  assert.equal(team.size, 2);
  assert.ok([...team].every((id) => db.users.find((u) => u.id === id)!.managerId === spv.id));
  const rsm = db.users.find((u) => u.role === 'rsm')!;
  assert.ok([...scopeSalesmen(db, rsm)].every((id) => db.users.find((u) => u.id === id)!.regionId === rsm.regionId));
});

test('permission matrix: salesman cannot create to-do or coaching, but can give feedback', () => {
  const db = fresh();
  const sls = db.users.find((u) => u.role === 'salesman')!;
  assert.throws(() => handleAction(ctx(db, sls.id), 'activity.create', { type: 'outlet_visit', assigneeId: sls.id, dueDate: '2026-12-18' }), ActionError);
  assert.throws(() => handleAction(ctx(db, sls.id), 'coaching.create', { coachedId: sls.id, type: 'field', topic: 'x', date: '2026-12-17' }), ActionError);
  const mgmt = db.users.find((u) => u.role === 'nsm')!;
  assert.throws(() => handleAction(ctx(db, mgmt.id), 'activity.create', { type: 'outlet_visit', assigneeId: sls.id, dueDate: '2026-12-18' }), /Supervisor/);
});

test('coaching flow: coach creates, coached gives feedback, PIC cannot close, coach can', () => {
  const db = fresh();
  const spv = db.users.find((u) => u.role === 'supervisor')!;
  const sls = db.users.find((u) => u.managerId === spv.id)!;
  const other = db.users.find((u) => u.role === 'salesman' && u.managerId !== spv.id)!;
  assert.throws(() => handleAction(ctx(db, spv.id), 'coaching.create', { coachedId: other.id, type: 'field', topic: 't', date: '2026-12-17' }), /hierarchy/);
  const { id } = handleAction(ctx(db, spv.id), 'coaching.create', {
    coachedId: sls.id, type: 'field', topic: 'Focus SKU', date: '2026-12-17',
    checklist: [{ coach: true, text: 'a' }, { coach: true, text: 'b' }, { coach: true, text: 'c' }, { coach: false, text: '' }],
    actions: [{ description: 'Visit 3 TOP outlet', dueDate: '2026-12-20', successMeasure: '3 order' }],
  }) as { id: string };
  assert.ok(db.notifications.some((n) => n.userId === sls.id && n.href === `/coaching/${id}`));
  assert.throws(() => handleAction(ctx(db, other.id), 'coaching.feedback', { id, feedback: 'x' }), /milik Anda/);
  handleAction(ctx(db, sls.id), 'coaching.feedback', { id, coached: [true, true, false, true], feedback: 'OK', rating: 4 });
  const s = db.sessions.find((x) => x.id === id)!;
  assert.deepEqual(s.checklist.map((c) => c.coached), [true, true, false, true]);
  const action = db.coachingActions.find((a) => a.sessionId === id)!;
  const r = handleAction(ctx(db, sls.id), 'coachingAction.progress', { id: action.id, progress: 100 }) as { capped: boolean };
  assert.equal(r.capped, true);
  assert.equal(action.status, 'in_progress');
  handleAction(ctx(db, spv.id), 'coachingAction.progress', { id: action.id, progress: 100 });
  assert.equal(action.status, 'done');
});

test('quick log: salesman completes own to-do, cannot log ad-hoc', () => {
  const db = fresh();
  const sls = db.users.find((u) => u.role === 'salesman')!;
  const todo = db.activities.find((a) => a.assigneeId === sls.id && a.status === 'planned')!;
  handleAction(ctx(db, sls.id), 'activity.log', { activityId: todo.id, result: 'Order didapat', note: 'ok' });
  assert.equal(todo.status, 'done');
  assert.throws(() => handleAction(ctx(db, sls.id), 'activity.log', { type: 'outlet_visit', result: 'x' }), /Salesman/);
});

test('alert engine raises early warnings, TOP-outlet and overdue alerts idempotently', () => {
  const db = fresh();
  const first = runAlerts(db, '2026-12-17');
  assert.ok(first > 0);
  const types = new Set(db.notifications.map((n) => n.type));
  for (const t of ['RA-01', 'RA-02', 'RA-03', 'RA-04', 'RA-05', 'RA-06']) assert.ok(types.has(t as never), `missing ${t}`);
  assert.equal(runAlerts(db, '2026-12-17'), 0);
});

test('CSV sales upload replaces rows for the uploaded dates', () => {
  const db = fresh();
  const outlet = db.outlets[0];
  const sku = db.skus[0];
  const rows = parseCsv(`date;outlet_code;sku_code;qty;value\n2026-12-16;${outlet.code};${sku.code};10;"1.000.000"\n2026-12-16;NOPE;${sku.code};1;1`);
  const r = importSales(db, rows);
  assert.equal(r.imported, 1);
  assert.equal(r.errors.length, 1);
  assert.equal(db.sales.filter((s) => s.date === '2026-12-16').length, 1);
});

test('login throttle blocks after repeated failures and clears on success', async () => {
  const { isBlocked, recordFail, clearFails } = await import('../lib/login-throttle.ts');
  const t0 = 1_000_000;
  for (let i = 0; i < 8; i++) recordFail('ip|u', t0);
  assert.ok(isBlocked('ip|u', t0 + 1000) > 0);
  assert.equal(isBlocked('ip|u', t0 + 16 * 60_000), 0);
  clearFails('ip|u');
  assert.equal(isBlocked('ip|u', t0), 0);
});
