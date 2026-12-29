import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKpi, elapsedWorkingDays, workingDays } from '../lib/kpi.ts';
import { buildSeed } from '../lib/seed.ts';
import { kpiFor, salesmenWhere, compliance } from '../lib/analytics.ts';
import { handleAction, ActionError, type Ctx } from '../lib/actions.ts';
import { runAlerts } from '../lib/alerts.ts';
import { can, scopeSalesmen } from '../lib/permissions.ts';
import { importSales, parseCsv } from '../lib/csv.ts';
import type { Database } from '../lib/types.ts';
import { mergeRegionTargets, parseTargetSheet } from '../lib/region-targets.ts';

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
let idSeq = 0; // shared across ctx() calls so ids never collide within a test
function ctx(db: Database, userId: string): Ctx {
  return { db, user: db.users.find((u) => u.id === userId)!, now: '2026-12-17T03:00:00.000Z', newId: (p) => `${p}-t${++idSeq}`, audit: () => {} };
}

test('seed produces a mix of area statuses', () => {
  const db = fresh();
  const statuses = db.areas.map((a) => kpiFor(db, salesmenWhere(db, (u) => u.areaId === a.id)).status);
  assert.ok(statuses.includes('on_track'), statuses.join());
  assert.ok(statuses.some((s) => s === 'off_track' || s === 'at_risk'), statuses.join());
  assert.ok(compliance(db, new Set(db.users.map((u) => u.id))).every((c) => c.planned > 0));
});

test('scope: 6 BRM accounts each see only their region, TM sees everything', () => {
  const db = fresh();
  const brms = db.users.filter((u) => u.role === 'brm');
  assert.equal(brms.length, 6);
  assert.equal(db.users.filter((u) => u.role === 'tm').length, 1);
  assert.deepEqual(new Set(brms.map((b) => b.regionId)).size, 6);
  for (const brm of brms) {
    const team = scopeSalesmen(db, brm);
    assert.ok(team.size > 0);
    assert.ok([...team].every((id) => db.users.find((u) => u.id === id)!.regionId === brm.regionId));
  }
  const tm = db.users.find((u) => u.role === 'tm')!;
  assert.equal(scopeSalesmen(db, tm).size, db.users.filter((u) => u.role === 'salesman').length);
});

test('permission matrix: BRM writes for its own region only; salesmen cannot log in', () => {
  const db = fresh();
  const [brmA, brmB] = db.users.filter((u) => u.role === 'brm');
  const own = db.users.find((u) => u.managerId === brmA.id)!;
  const other = db.users.find((u) => u.managerId === brmB.id)!;
  handleAction(ctx(db, brmA.id), 'activity.create', { type: 'outlet_visit', assigneeId: own.id, dueDate: '2026-12-18' });
  assert.throws(() => handleAction(ctx(db, brmA.id), 'activity.create', { type: 'outlet_visit', assigneeId: other.id, dueDate: '2026-12-18' }), /region/);
  assert.throws(() => handleAction(ctx(db, own.id), 'activity.create', { type: 'outlet_visit', assigneeId: own.id, dueDate: '2026-12-18' }), ActionError);
  assert.equal(can.login(own), false);
  assert.equal(can.login(brmA), true);
  const tm = db.users.find((u) => u.role === 'tm')!;
  handleAction(ctx(db, tm.id), 'activity.create', { type: 'outlet_visit', assigneeId: other.id, dueDate: '2026-12-18' });
  assert.equal(can.admin(tm), true);
  assert.equal(can.admin(brmA), false);
});

test('coaching flow: BRM coaches a salesman and records the answers; PIC progress capped, coach closes', () => {
  const db = fresh();
  const brm = db.users.find((u) => u.role === 'brm')!;
  const sls = db.users.find((u) => u.managerId === brm.id)!;
  const otherBrm = db.users.find((u) => u.role === 'brm' && u.id !== brm.id)!;
  const outsider = db.users.find((u) => u.managerId === otherBrm.id)!;
  assert.throws(() => handleAction(ctx(db, brm.id), 'coaching.create', { coachedId: outsider.id, type: 'field', topic: 't', date: '2026-12-17' }), /region/);
  const { id } = handleAction(ctx(db, brm.id), 'coaching.create', {
    coachedId: sls.id, type: 'field', topic: 'Focus SKU', date: '2026-12-17',
    checklist: [{ coach: true, text: 'a' }, { coach: true, text: 'b' }, { coach: true, text: 'c' }, { coach: false, text: '' }],
    actions: [{ description: 'Visit 3 TOP outlet', dueDate: '2026-12-20', successMeasure: '3 order' }],
  }) as { id: string };
  assert.ok(!db.notifications.some((n) => n.userId === sls.id), 'salesman cannot log in, so gets no notification');
  assert.throws(() => handleAction(ctx(db, otherBrm.id), 'coaching.feedback', { id, feedback: 'x' }), /salesman Anda/);
  handleAction(ctx(db, brm.id), 'coaching.feedback', { id, coached: [true, true, false, true], feedback: 'OK', rating: 4 });
  const s = db.sessions.find((x) => x.id === id)!;
  assert.deepEqual(s.checklist.map((c) => c.coached), [true, true, false, true]);

  // TM coaches a BRM: only that BRM answers, and only the coach (TM) closes the action.
  const tm = db.users.find((u) => u.role === 'tm')!;
  const { id: id2 } = handleAction(ctx(db, tm.id), 'coaching.create', {
    coachedId: brm.id, type: 'review', topic: 'Region review', date: '2026-12-17',
    actions: [{ description: 'Review TOP outlet', dueDate: '2026-12-20' }],
  }) as { id: string };
  assert.ok(db.notifications.some((n) => n.userId === brm.id && n.href === `/coaching/${id2}`));
  const action = db.coachingActions.find((a) => a.sessionId === id2)!;
  const r = handleAction(ctx(db, brm.id), 'coachingAction.progress', { id: action.id, progress: 100 }) as { capped: boolean };
  assert.equal(r.capped, true);
  assert.equal(action.status, 'in_progress');
  handleAction(ctx(db, tm.id), 'coachingAction.progress', { id: action.id, progress: 100 });
  assert.equal(action.status, 'done');
});

test('go-to-market: one-tap checkmark, visit checklist, ad-hoc log belongs to the outlet salesman', () => {
  const db = fresh();
  const brm = db.users.find((u) => u.role === 'brm')!;
  const todo = db.activities.find((a) => a.status === 'planned' && db.users.find((u) => u.id === a.assigneeId)?.managerId === brm.id)!;
  handleAction(ctx(db, brm.id), 'activity.check', { id: todo.id, done: true });
  assert.equal(todo.status, 'done');
  handleAction(ctx(db, brm.id), 'activity.check', { id: todo.id, done: false });
  assert.equal(todo.status, 'planned');
  handleAction(ctx(db, brm.id), 'activity.log', { activityId: todo.id, checks: ['Display terpasang', 'bukan item', 'Order didapat'] });
  assert.deepEqual(todo.checks, ['Display terpasang', 'Order didapat']);
  assert.equal(todo.status, 'done');

  const outlet = db.outlets.find((o) => db.users.find((u) => u.id === o.salesmanId)?.managerId === brm.id)!;
  const { id } = handleAction(ctx(db, brm.id), 'activity.log', { type: 'outlet_visit', outletId: outlet.id, result: 'Order didapat' }) as { id: string };
  const logged = db.activities.find((a) => a.id === id)!;
  assert.equal(logged.assigneeId, outlet.salesmanId);
  assert.equal(logged.creatorId, brm.id);
  const foreign = db.outlets.find((o) => db.users.find((u) => u.id === o.salesmanId)?.managerId !== brm.id)!;
  assert.throws(() => handleAction(ctx(db, brm.id), 'activity.log', { type: 'outlet_visit', outletId: foreign.id, result: 'x' }), /region/);
  // Quick log without result / checklist; new outlet prospecting takes a typed store name instead of an outlet.
  const plain = handleAction(ctx(db, brm.id), 'activity.log', { type: 'outlet_visit', outletId: outlet.id, note: 'stok aman' }) as { id: string };
  assert.equal(db.activities.find((a) => a.id === plain.id)!.result, 'Tercatat');
  const pros = handleAction(ctx(db, brm.id), 'activity.log', { type: 'new_outlet', storeName: 'Toko Sehat Jaya', regionId: brm.regionId, channel: 'GT', result: 'Tidak tertarik' }) as { id: string };
  const prospect = db.activities.find((a) => a.id === pros.id)!;
  assert.equal(prospect.outletId, null);
  assert.match(prospect.title, /Toko Sehat Jaya/);
  assert.deepEqual(prospect.prospect, { regionId: brm.regionId, channel: 'GT' });
  assert.throws(() => handleAction(ctx(db, brm.id), 'activity.log', { type: 'new_outlet', storeName: ' ' }), /Nama toko/);
  assert.throws(() => handleAction(ctx(db, brm.id), 'activity.log', { type: 'new_outlet', storeName: 'Toko X', regionId: brm.regionId }), /Channel/);
  const other = db.regions.find((r) => r.id !== brm.regionId)!.id;
  assert.throws(() => handleAction(ctx(db, brm.id), 'activity.log', { type: 'new_outlet', storeName: 'Toko X', regionId: other, channel: 'GT' }), /Region/);
  // TM logs a prospect for a region: it belongs to that region's manager.
  const tm = db.users.find((u) => u.role === 'tm')!;
  const tmPros = handleAction(ctx(db, tm.id), 'activity.log', { type: 'new_outlet', storeName: 'Toko Y', regionId: other, channel: 'GT', result: 'Tidak tertarik' }) as { id: string };
  assert.equal(db.users.find((u) => u.id === db.activities.find((a) => a.id === tmPros.id)!.assigneeId)!.regionId, other);
});

test('outlet mapping: BRM moves an outlet to another salesman of its region, open to-dos follow', () => {
  const db = fresh();
  const brm = db.users.find((u) => u.role === 'brm')!;
  const [a, b] = db.users.filter((u) => u.managerId === brm.id);
  const outlet = db.outlets.find((o) => o.salesmanId === a.id && db.activities.some((x) => x.outletId === o.id && x.status === 'planned'))!;
  handleAction(ctx(db, brm.id), 'outlet.assign', { id: outlet.id, salesmanId: b.id });
  assert.equal(outlet.salesmanId, b.id);
  assert.ok(db.activities.filter((x) => x.outletId === outlet.id && x.status === 'planned').every((x) => x.assigneeId === b.id));
  const outsider = db.users.find((u) => u.role === 'salesman' && u.managerId !== brm.id)!;
  assert.throws(() => handleAction(ctx(db, brm.id), 'outlet.assign', { id: outlet.id, salesmanId: outsider.id }), /region/);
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

test('DMA summary: MTD vs previous month same days, per region and per branch', async () => {
  const { dmaSummary } = await import('../lib/dma-view.ts');
  const snap = {
    syncedAt: '2026-12-28T00:00:00Z', table: 'analytics.secondary_dma_sales', maxDate: '2026-12-10',
    daily: [
      { date: '2026-12-05', region: 'SUMATERA', branch: 'MEDAN', channel: 'GT', net: 100, qty: 1 },
      { date: '2026-12-10', region: 'CENTRAL JAVA', branch: 'SEMARANG', channel: 'MT', net: 50, qty: 1 },
      { date: '2026-11-08', region: 'SUMATERA', branch: 'MEDAN', channel: 'GT', net: 80, qty: 1 },
      { date: '2026-11-20', region: 'SUMATERA', branch: 'MEDAN', channel: 'GT', net: 999, qty: 1 }, // after day 10: not like-for-like
    ],
    monthly: [
      { period: '2026-11', region: 'SUMATERA', channel: 'GT', category: 'Face', net: 1079 },
      { period: '2025-12', region: 'SUMATERA', channel: 'GT', category: 'Face', net: 700 },
    ],
  };
  const all = dmaSummary(snap, null)!;
  assert.equal(all.mtd, 150);
  assert.equal(all.prevSameDays, 80);
  assert.deepEqual(all.rows.map((r) => r.key), ['SUMATERA', 'CENTRAL JAVA']);
  const sum = dmaSummary(snap, 'SUMATERA')!;
  assert.equal(sum.mtd, 100);
  assert.equal(sum.prevMonth, 1079);
  assert.equal(sum.lastYearMonth, 700);
  assert.deepEqual(sum.rows, [{ key: 'MEDAN', mtd: 100, prev: 80 }]);
  assert.equal(dmaSummary(null, null), null);
});

test('DMA from Sales Dashboard dataset: daily (current + previous month) and 13-month monthly aggregates', async () => {
  const { snapshotFromDashboard } = await import('../lib/dma-dashboard-parse.ts');
  const ds = {
    dimensions: {
      periods: ['2025-11', '2026-10', '2026-11', '2026-12'],
      regions: ['Sumatera', 'CENTRAL JAVA'],
      channels: ['gt', 'MT'],
      categories: ['Face Care', 'Baby Care'],
      branches: ['MEDAN', 'SEMARANG'],
      dates: ['2026-10-31', '2026-11-03', '2026-12-26', '2026-12-27'],
    },
    rows: [
      // period region channel sub cat grp cust prod net qty .. .. date .. .. .. branch
      [3, 0, 0, 0, 0, 0, 0, 0, 100, 2, 0, 0, 3, 0, null, 0, 0],
      [3, 0, 0, 0, 0, 0, 0, 0, 50, 1, 0, 0, 3, 0, null, 0, 0], // same bucket → summed
      [3, 1, 1, 0, 1, 0, 0, 0, 70, 1, 0, 0, 2, 0, null, 0, 1],
      [2, 0, 0, 0, 0, 0, 0, 0, 40, 1, 0, 0, 1, 0, null, 0, 0], // previous month → daily too
      [1, 0, 0, 0, 0, 0, 0, 0, 30, 1, 0, 0, 0, 0, null, 0, 0], // two months back → monthly only
      [0, 0, 0, 0, 0, 0, 0, 0, 999, 1], // older than 13 months → dropped
    ],
  };
  const snap = snapshotFromDashboard(ds, 'test');
  assert.equal(snap.maxDate, '2026-12-27');
  const d27 = snap.daily.find((r) => r.date === '2026-12-27')!;
  assert.deepEqual([d27.region, d27.branch, d27.channel, d27.net, d27.qty], ['SUMATERA', 'MEDAN', 'GT', 150, 3]);
  assert.equal(snap.daily.length, 3); // 27 Dec, 26 Dec, 3 Nov
  assert.ok(!snap.daily.some((r) => r.date === '2026-10-31'));
  const dec = snap.monthly.filter((m) => m.period === '2026-12');
  assert.equal(dec.reduce((s, m) => s + m.net, 0), 220);
  assert.ok(snap.monthly.some((m) => m.period === '2026-10' && m.net === 30));
  assert.ok(!snap.monthly.some((m) => m.period === '2025-11'));
  assert.equal(dec.find((m) => m.region === 'CENTRAL JAVA')!.category, 'Baby Care');
});

test('DMA master + facts: national / region / area actuals equal the DMA totals; MT channels land in Pusat', async () => {
  const { catalogFromDashboard, factsFromDashboard } = await import('../lib/dma-dashboard-parse.ts');
  const { factsMaster, ensureTargets } = await import('../lib/dma-facts-master.ts');
  const { attachFacts } = await import('../lib/facts.ts');
  const { kpiFor, salesmenWhere, comparisons, breakdowns } = await import('../lib/analytics.ts');
  // 3 months; 2 regions × 2 branches + an MT (MMKA) channel; 400 customers in one branch (more than the outlet cap).
  const periods = ['2025-12', '2026-10', '2026-11', '2026-12'];
  const dates = ['2025-12-10', '2026-10-15', '2026-11-12', '2026-12-02', '2026-12-20'];
  const customers: string[] = [];
  const rows: number[][] = [];
  const regions = ['SUMATERA', 'CENTRAL JAVA'];
  const branches = ['MEDAN', 'PALEMBANG', 'SEMARANG', 'SOLO'];
  const channels = ['GT OTHERS', 'MMKA'];
  const products = ['NEEM FACE WASH 100ML', 'BABY LOTION 200ML', 'LIV.52'];
  // row: [period, region, channel, sub, category, group, customer, product, net, qty, 0, 0, date, 0, null, 0, branch]
  const add = (p: number, r: number, ch: number, c: number, pr: number, net: number, d: number, b: number) => rows.push([p, r, ch, 0, 0, 0, c, pr, net, 1, 0, 0, d, 0, null as unknown as number, 0, b]);
  for (let c = 0; c < 400; c++) { customers.push(`TOKO MEDAN ${c}`); add(3, 0, 0, c, c % 3, 1000 + c, 4, 0); add(2, 0, 0, c, 0, 500, 2, 0); }
  customers.push('APOTEK PLB'); add(3, 0, 0, 400, 1, 7000, 3, 1); add(1, 0, 0, 400, 1, 3000, 1, 1);
  customers.push('TOKO SMG'); add(3, 1, 0, 401, 2, 9000, 4, 2); add(0, 1, 0, 401, 2, 4000, 0, 2);
  customers.push('TOKO SOLO'); add(2, 1, 0, 402, 2, 2000, 2, 3);
  customers.push('ALFAMART DC'); add(3, 0, 1, 403, 0, 50000, 4, 0);
  const ds = { dimensions: { periods, regions, channels, subchannels: ['X'], categories: ['Face Care'], customerGroups: ['ALFAMART'], customers, products, dates, branches }, rows };

  const catalog = catalogFromDashboard(ds);
  assert.equal(catalog.asOf, '2026-12-20');
  assert.ok(catalog.areas.some((a) => a.regionCode === 'PUSAT' && a.channel === 'MT'));
  const db = buildSeed('2026-12-28', catalog);
  assert.equal(db.master, 'dma');
  assert.equal(db.dataAsOf, '2026-12-20');
  assert.equal(db.sales.length, 0);
  const medan = db.areas.find((a) => a.name === 'Medan')!;
  assert.ok(db.outlets.filter((o) => o.areaId === medan.id && o.status === 'existing' && !o.name.endsWith('*')).length <= 90);
  attachFacts(db, factsFromDashboard(ds, factsMaster(db)));

  const decTotal = rows.filter((r) => r[0] === 3).reduce((a, r) => a + r[8], 0);
  const all = salesmenWhere(db, () => true);
  assert.equal(kpiFor(db, all).actual, decTotal);
  const region = (code: string) => db.regions.find((r) => r.code === code)!.id;
  assert.equal(kpiFor(db, salesmenWhere(db, (u) => u.regionId === region('PUSAT'))).actual, 50000);
  const medanTotal = rows.filter((r) => r[0] === 3 && r[16] === 0 && r[2] === 0).reduce((a, r) => a + r[8], 0);
  assert.equal(kpiFor(db, salesmenWhere(db, (u) => u.areaId === medan.id)).actual, medanTotal);
  // Solo had no December sales: area exists (3-month window), actual 0; last month 2000.
  const solo = db.areas.find((a) => a.name === 'Solo')!;
  assert.equal(kpiFor(db, salesmenWhere(db, (u) => u.areaId === solo.id)).actual, 0);
  assert.equal(comparisons(db, salesmenWhere(db, (u) => u.areaId === solo.id)).lastMonth, 2000);
  assert.equal(comparisons(db, salesmenWhere(db, (u) => u.regionId === region('CENTRAL JAVA'))).lastYear, 4000);
  // SKU breakdown adds up to the actual; every December target is a placeholder for the data month.
  const bd = breakdowns(db, all);
  assert.equal(Math.round(bd.skus.reduce((a, s) => a + s.value, 0)), decTotal);
  assert.ok(db.targets.every((t) => t.period === '2026-12'));
  assert.equal(db.dummy?.targets, true);
  // FY target sheet: region / MT-channel rows per month (millions), totals ignored; split to salesmen keeps the sums.
  const grid = [
    [null, 'TARGET', null, 46357, 46388, 46419],
    [null, 'MT DIRECT', 'MMKA', 3, 4, 4],
    [null, null, 'TOTAL MT', 3, 4, 4],
    [null, 'REGION', 'CENTRAL JAVA', 1.5, -0.2, 1],
    [null, null, 'SUMATERA', 2, 2, 2],
    [null, 'NATIONAL', null, 6.5, 6, 7],
  ];
  const sheet = parseTargetSheet(grid, db.regions.map((r) => r.code));
  assert.deepEqual(sheet.errors, []);
  assert.equal(sheet.targets.length, 9);
  assert.deepEqual(sheet.targets.find((t) => t.period === '2026-12' && t.key === 'MT|MMKA'), { period: '2026-12', key: 'MT|MMKA', value: 3e6 });
  mergeRegionTargets(db, sheet.targets, catalog);
  assert.ok(ensureTargets(db, catalog));
  assert.equal(db.dummy?.targets, false);
  const tgt = (pred: (u: Database['users'][number]) => boolean, period = '2026-12') => {
    const ids = new Set(salesmenWhere(db, pred));
    return Math.round(db.targets.filter((t) => t.period === period && ids.has(t.salesmanId)).reduce((a, t) => a + t.value, 0) / 1000);
  };
  assert.equal(tgt((u) => u.regionId === region('CENTRAL JAVA')), 1500);
  assert.equal(tgt((u) => u.regionId === region('SUMATERA')), 2000);
  assert.equal(tgt((u) => u.regionId === region('PUSAT')), 3000); // MMKA only: HABA / MTKA had no sheet row
  assert.equal(tgt((u) => u.regionId === region('CENTRAL JAVA'), '2027-01'), 0); // negative sheet value → 0
  assert.equal(kpiFor(db, salesmenWhere(db, (u) => u.regionId === region('SUMATERA'))).target, 2e6);
});
