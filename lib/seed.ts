// Deterministic demo data generated around "today", so KPIs, alerts and due dates always look live.
// Replace with the Admin CSV upload (or DMS integration) for real data.

import type {
  Activity, ActivityType, ActionPlan, Area, CoachingAction, CoachingSession, Database, Distributor,
  HistoricalSale, Outlet, Region, Sale, Sku, Target, User, Channel, PipelineStage,
} from './types.ts';
import { addDays, periodOf, shiftPeriod, weekStart } from './dates.ts';
import { isWorkingDay, workingDays } from './kpi.ts';

export const DEFAULT_CHECKLIST = ['Objective coaching', 'What is success measurement', 'Action Plan', 'Support Needed'];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Andi', 'Rina', 'Dewi', 'Agus', 'Siti', 'Yudi', 'Fajar', 'Lina', 'Hendra', 'Maya', 'Rizky', 'Putri', 'Bayu', 'Nur', 'Eko', 'Indah', 'Doni', 'Tari', 'Wahyu', 'Sari', 'Arif', 'Nadia', 'Gilang', 'Ratna', 'Teguh', 'Wulan', 'Iwan', 'Fitri'];
const LAST = ['Pratama', 'Wijaya', 'Saputra', 'Lestari', 'Hidayat', 'Kusuma', 'Nugroho', 'Permata', 'Setiawan', 'Rahayu', 'Gunawan', 'Utami', 'Siregar', 'Halim'];
const OUTLET_GT = ['Toko', 'Apotek', 'Minimarket', 'Toko Kosmetik', 'Grosir'];
const OUTLET_MT = ['Superindo', 'Hypermart', 'Lotte Mart', 'Transmart', 'Guardian', 'Watsons'];
const STREETS = ['Melati', 'Kenanga', 'Sudirman', 'Diponegoro', 'Gajah Mada', 'Ahmad Yani', 'Merdeka', 'Pemuda', 'Cendana', 'Mawar', 'Veteran', 'Pahlawan'];

const SKUS: Omit<Sku, 'id'>[] = [
  { code: 'HPC-NFW100', name: 'Purifying Neem Face Wash 100ml', brand: 'Himalaya Face Care', category: 'Personal Care', isFocus: true },
  { code: 'HPC-NSC100', name: 'Purifying Neem Scrub 100ml', brand: 'Himalaya Face Care', category: 'Personal Care', isFocus: false },
  { code: 'HPC-AFW100', name: 'Moisturizing Aloe Vera Face Wash 100ml', brand: 'Himalaya Face Care', category: 'Personal Care', isFocus: true },
  { code: 'HPC-LIP45', name: 'Lip Care Strawberry 4.5g', brand: 'Himalaya Lip Care', category: 'Personal Care', isFocus: false },
  { code: 'HPC-UEC15', name: 'Under Eye Cream 15ml', brand: 'Himalaya Face Care', category: 'Personal Care', isFocus: false },
  { code: 'HBC-LOT200', name: 'Baby Lotion 200ml', brand: 'Himalaya Baby', category: 'Baby Care', isFocus: true },
  { code: 'HBC-SHP200', name: 'Gentle Baby Shampoo 200ml', brand: 'Himalaya Baby', category: 'Baby Care', isFocus: false },
  { code: 'HBC-WIP56', name: 'Gentle Baby Wipes 56s', brand: 'Himalaya Baby', category: 'Baby Care', isFocus: false },
  { code: 'HWL-LIV60', name: 'Liv.52 60 tab', brand: 'Himalaya Wellness', category: 'Wellness', isFocus: false },
  { code: 'HWL-ASH60', name: 'Ashvagandha 60 cap', brand: 'Himalaya Wellness', category: 'Wellness', isFocus: false },
];
const SKU_PRICE = [32000, 30000, 33000, 18000, 45000, 38000, 36000, 25000, 95000, 110000];

export function buildSeed(todayStr: string): Database {
  const rand = rng(20261217);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  let nameIdx = 0;
  const personName = () => `${FIRST[nameIdx % FIRST.length]} ${LAST[(nameIdx++ * 5) % LAST.length]}`;
  const now = `${todayStr}T08:00:00.000Z`;
  const period = periodOf(todayStr);
  const dataAsOf = addDays(todayStr, -1);

  // Working calendar: Mon–Sat, Sundays off, national holidays.
  const holidays = [`${period.slice(0, 4)}-12-24`, `${period.slice(0, 4)}-12-25`, `${period.slice(0, 4)}-01-01`, `${period.slice(0, 4)}-08-17`];
  const calendar = { holidays, workSaturday: true };

  const regions: Region[] = [
    { id: 'R1', name: 'Region Barat' },
    { id: 'R2', name: 'Region Timur' },
  ];
  // performance factor per area -> mix of On track / At risk / Off track
  const areaDefs: (Area & { factor: number })[] = [
    { id: 'A1', name: 'Jakarta', regionId: 'R1', factor: 1.06 },
    { id: 'A2', name: 'Bandung', regionId: 'R1', factor: 0.94 },
    { id: 'A3', name: 'Surabaya', regionId: 'R2', factor: 0.83 },
    { id: 'A4', name: 'Denpasar', regionId: 'R2', factor: 1.01 },
  ];
  const areas: Area[] = areaDefs.map(({ factor: _f, ...a }) => a);

  const users: User[] = [];
  const add = (u: Omit<User, 'prefs'>) => {
    users.push({ ...u, prefs: { quietStart: '20:00', quietEnd: '07:00' } });
    return u.id;
  };
  add({ id: 'U-ADM', username: 'admin', name: 'Sales Ops Admin', role: 'admin', managerId: null, regionId: null, areaId: null, channel: null });
  const nsm = add({ id: 'U-NSM', username: 'nsm', name: 'Budi Santoso', role: 'nsm', managerId: null, regionId: null, areaId: null, channel: null });

  const distributors: Distributor[] = [];
  const outlets: Outlet[] = [];
  const targets: Target[] = [];
  const history: HistoricalSale[] = [];
  const salesmanFactor = new Map<string, number>();

  regions.forEach((region, ri) => {
    const rsm = add({ id: `U-RSM${ri + 1}`, username: `rsm${ri + 1}`, name: personName(), role: 'rsm', managerId: nsm, regionId: region.id, areaId: null, channel: null });
    areaDefs.filter((a) => a.regionId === region.id).forEach((area) => {
      const an = area.id.slice(1);
      const asm = add({ id: `U-ASM${an}`, username: `asm${an}`, name: personName(), role: 'asm', managerId: rsm, regionId: region.id, areaId: area.id, channel: null });
      const dists = [1, 2].map((k) => {
        const d: Distributor = { id: `D${an}${k}`, code: `DST-${area.name.slice(0, 3).toUpperCase()}-0${k}`, name: `PT ${pick(['Sinar', 'Mitra', 'Cahaya', 'Sentosa', 'Prima'])} ${pick(['Abadi', 'Jaya', 'Makmur', 'Distribusi', 'Niaga'])} ${area.name}`, areaId: area.id };
        distributors.push(d);
        return d;
      });
      [1, 2].forEach((sv) => {
        const channel: Channel = sv === 1 ? 'GT' : 'MT';
        const spv = add({ id: `U-SPV${an}${sv}`, username: `spv${an}${sv}`, name: personName(), role: 'supervisor', managerId: asm, regionId: region.id, areaId: area.id, channel });
        [1, 2].forEach((sm) => {
          const id = add({ id: `U-SLS${an}${sv}${sm}`, username: `sales${an}${sv}${sm}`, name: personName(), role: 'salesman', managerId: spv, regionId: region.id, areaId: area.id, channel });
          salesmanFactor.set(id, area.factor * (0.92 + rand() * 0.16));
          const baseTarget = channel === 'MT' ? 260e6 : 180e6;
          const value = Math.round((baseTarget * (0.85 + rand() * 0.3)) / 1e6) * 1e6;
          targets.push({ period, salesmanId: id, value });
          history.push({ period: shiftPeriod(period, -1), salesmanId: id, value: Math.round(value * (0.88 + rand() * 0.2)) });
          history.push({ period: shiftPeriod(period, -12), salesmanId: id, value: Math.round(value * (0.78 + rand() * 0.2)) });
          const count = channel === 'MT' ? 6 : 10;
          for (let o = 1; o <= count; o++) {
            const dist = dists[(o + sm) % 2];
            const prefix = channel === 'MT' ? pick(OUTLET_MT) : pick(OUTLET_GT);
            outlets.push({
              id: `O${an}${sv}${sm}${String(o).padStart(2, '0')}`,
              code: `OUT-${an}${sv}${sm}${String(o).padStart(2, '0')}`,
              name: channel === 'MT' ? `${prefix} ${area.name} ${pick(STREETS)}` : `${prefix} ${pick(['Sehat', 'Berkah', 'Ayu', 'Murni', 'Sumber', 'Harapan', 'Cantik', 'Barokah'])} ${pick(STREETS)}`,
              type: prefix,
              channel,
              areaId: area.id,
              distributorId: dist.id,
              salesmanId: id,
              isTop: o <= 3,
              status: 'existing',
            });
          }
          // two prospects per salesman for the new-outlet pipeline (GA-06)
          (['prospek', 'dikunjungi', 'negosiasi', 'registered'] as PipelineStage[]).filter((_, k) => k < 2 + (sm % 2) || (k === 3 && rand() < 0.5)).forEach((stage, k) => {
            outlets.push({
              id: `P${an}${sv}${sm}${k}`,
              code: `PRS-${an}${sv}${sm}${k}`,
              name: `${pick(OUTLET_GT)} ${pick(['Baru', 'Jaya', 'Indah', 'Lestari'])} ${pick(STREETS)}`,
              type: 'Prospek',
              channel,
              areaId: area.id,
              distributorId: dists[0].id,
              salesmanId: id,
              isTop: false,
              status: stage === 'registered' ? 'existing' : 'prospek',
              stage,
            });
          });
        });
      });
    });
  });

  const skus: Sku[] = SKUS.map((s, i) => ({ ...s, id: `S${String(i + 1).padStart(2, '0')}` }));

  // Daily sales up to H-1, calibrated to factor * pro-rata target, with weekly closing push.
  const sales: Sale[] = [];
  const wd = workingDays(period, calendar);
  const elapsed = wd.filter((d) => d <= dataAsOf);
  for (const t of targets) {
    const factor = salesmanFactor.get(t.salesmanId) ?? 1;
    const mine = outlets.filter((o) => o.salesmanId === t.salesmanId && o.status === 'existing');
    // one TOP outlet per salesman (sometimes) never orders -> RA-01; and some TOP skip focus SKUs -> RA-02
    const silentTop = rand() < 0.55 ? mine.find((o) => o.isTop && o.code.endsWith('03')) : undefined;
    for (const day of elapsed) {
      const dayTotal = (t.value / wd.length) * factor * (0.75 + rand() * 0.5);
      const buyers = mine.filter((o) => o !== silentTop && rand() < (o.isTop ? 0.55 : 0.3));
      if (!buyers.length) continue;
      const weights = buyers.map((o) => (o.isTop ? 3 : 1));
      const wsum = weights.reduce((a, b) => a + b, 0);
      buyers.forEach((o, bi) => {
        let budget = (dayTotal * weights[bi]) / wsum;
        const lines = 1 + Math.floor(rand() * 3);
        for (let l = 0; l < lines; l++) {
          let si = Math.floor(rand() * skus.length);
          if (o.isTop && skus[si].isFocus && o.code.endsWith('02')) si = (si + 1) % skus.length; // skips focus SKU
          const value = l === lines - 1 ? budget : budget * (0.3 + rand() * 0.4);
          budget -= value;
          const qty = Math.max(1, Math.round(value / SKU_PRICE[si]));
          sales.push({ date: day, outletId: o.id, skuId: skus[si].id, qty, value: Math.round(value) });
        }
      });
    }
  }

  // Monthly action plans per area (GA-01)
  const actionPlans: ActionPlan[] = [];
  const objectives = [
    ['Aktivasi 10 TOP outlet untuk Neem Face Wash', '10 outlet order focus SKU'],
    ['Tambah 8 outlet baru GT', '8 outlet registered'],
    ['Perbaiki display di 15 outlet MT', '15 display planogram'],
    ['Kejar outstanding order distributor', 'Fill rate ≥ 95%'],
  ];
  areas.forEach((area, i) => {
    const asm = users.find((u) => u.role === 'asm' && u.areaId === area.id)!;
    const spvs = users.filter((u) => u.role === 'supervisor' && u.areaId === area.id);
    [0, 1, 2].forEach((k) => {
      const [objective, target] = objectives[(i + k) % objectives.length];
      const progress = [80, 45, 10][k] - i * 5;
      actionPlans.push({
        id: `AP-${area.id}-${k + 1}`,
        period,
        areaId: area.id,
        objective,
        target,
        picId: spvs[k % spvs.length].id,
        dueDate: addDays(todayStr, [-2, 1, 9][k]),
        status: progress >= 100 ? 'done' : progress > 0 ? 'in_progress' : 'not_started',
        progress: Math.max(progress, 0),
        createdBy: asm.id,
        createdAt: `${period}-01T02:00:00.000Z`,
      });
    });
  });

  // Weekly to-dos (GA-02) for the last 3 weeks + this week, with varied compliance.
  const activities: Activity[] = [];
  const types = Object.keys({ distributor_followup: 1, outlet_visit: 1, new_outlet: 1, activation: 1, display: 1 }) as ActivityType[];
  const thisWeek = weekStart(todayStr);
  let actN = 0;
  for (const sls of users.filter((u) => u.role === 'salesman')) {
    const compliance = Math.min(0.98, 0.55 + (salesmanFactor.get(sls.id) ?? 1) * 0.35 + (rand() - 0.5) * 0.2);
    const mine = outlets.filter((o) => o.salesmanId === sls.id);
    for (let w = -3; w <= 0; w++) {
      const ws = addDays(thisWeek, w * 7);
      for (let k = 0; k < 6; k++) {
        const due = addDays(ws, k % 6);
        if (!isWorkingDay(due, calendar)) continue;
        const type = types[(k + w + 9) % types.length];
        const outlet = type === 'new_outlet' ? mine.find((o) => o.status === 'prospek') ?? mine[0] : mine[(k * 3 + w + 12) % mine.length];
        const past = due < todayStr;
        const done = past ? rand() < compliance : due === todayStr ? rand() < 0.3 : false;
        activities.push({
          id: `ACT-${++actN}`,
          type,
          title: type === 'distributor_followup' ? `Follow-up order ${distributors.find((d) => d.id === outlet.distributorId)?.code}` : `${({ outlet_visit: 'Kunjungan', new_outlet: 'Prospek', activation: 'Aktivasi', display: 'Cek display' } as Record<string, string>)[type]} ${outlet.name}`,
          outletId: type === 'distributor_followup' ? null : outlet.id,
          distributorId: type === 'distributor_followup' ? outlet.distributorId : null,
          assigneeId: sls.id,
          creatorId: sls.managerId!,
          dueDate: due,
          status: done ? 'done' : 'planned',
          result: done ? pick(['Order didapat', 'Follow-up minggu depan', 'Display terpasang', 'Stok aman']) : undefined,
          note: done ? pick(['Owner minta promo bundling', 'Stok Neem FW tinggal 3 pcs', 'Display dipindah ke rak depan', 'Order via distributor besok', '']) || undefined : undefined,
          loggedAt: done ? `${due}T09:30:00.000Z` : undefined,
          createdAt: `${ws}T01:00:00.000Z`,
        });
      }
    }
  }

  // Opportunities (GA-05)
  const opportunities = users.filter((u) => u.role === 'supervisor').flatMap((spv, i) => {
    const outlet = outlets.find((o) => o.areaId === spv.areaId && o.channel === spv.channel && o.status === 'existing')!;
    return [{
      id: `OPP-${i + 1}`,
      type: (['activation', 'distribution', 'acceleration'] as const)[i % 3],
      outletId: outlet.id,
      description: ['Sampling Neem FW di event sekolah', 'Listing Baby Lotion di outlet existing', 'Bundling promo akhir tahun'][i % 3],
      estValue: (5 + (i % 4) * 4) * 1e6,
      status: i % 5 === 0 ? 'won' as const : 'open' as const,
      ownerId: spv.id,
      createdAt: `${addDays(todayStr, -(i % 10) - 1)}T03:00:00.000Z`,
    }];
  });

  // Coaching sessions (SC-01..04) — supervisors coach salesmen, ASM coach supervisors.
  const sessions: CoachingSession[] = [];
  const coachingActions: CoachingAction[] = [];
  let sesN = 0;
  let caN = 0;
  const topics = ['Achievement TOP outlet di bawah target', 'Compliance kunjungan rendah', 'Penetrasi focus SKU', 'Persiapan closing akhir bulan', 'Negosiasi outlet baru'];
  const coaches = users.filter((u) => u.role === 'supervisor' || u.role === 'asm');
  coaches.forEach((coach, ci) => {
    const team = users.filter((u) => u.managerId === coach.id);
    const count = coach.role === 'supervisor' ? 2 + (ci % 3) : 2;
    for (let k = 0; k < count; k++) {
      const coached = team[k % team.length];
      const date = addDays(todayStr, -(k * 5 + (ci % 4) + 1));
      if (periodOf(date) !== period && k > 0) continue;
      const stage = (ci + k) % 4; // 0 awaiting feedback, 1 aligned, 2 needs clarification, 3 closed
      const id = `CS-${++sesN}`;
      sessions.push({
        id,
        coachId: coach.id,
        coachedId: coached.id,
        date,
        areaId: coach.areaId!,
        topic: topics[(ci + k) % topics.length],
        type: (['field', 'review', '1on1'] as const)[(ci + k) % 3],
        checklist: DEFAULT_CHECKLIST.map((indicator, ii) => ({
          indicator,
          coach: true,
          coached: stage === 0 ? null : stage === 2 && ii === 3 ? false : true,
          text: [
            'Naikkan order TOP outlet minimal 2x per bulan',
            'Achievement TOP outlet ≥ 100% di akhir bulan',
            'Kunjungi 3 TOP outlet tambahan per minggu',
            'Materi promo & sampling dari trade marketing',
          ][ii],
        })),
        feedback: stage === 0 ? undefined : pick(['Paham, akan fokus ke TOP outlet minggu ini.', 'Butuh bantuan POSM untuk display.', 'Setuju, target realistis.']),
        feedbackAt: stage === 0 ? undefined : `${addDays(date, 1)}T10:00:00.000Z`,
        rating: stage === 0 ? undefined : 3 + (k % 3),
        closedAt: stage === 3 ? `${addDays(date, 6)}T10:00:00.000Z` : undefined,
        createdAt: `${date}T03:00:00.000Z`,
      });
      const actions = [
        ['Kunjungi ulang 3 TOP outlet yang belum order', 'Ketiga outlet order'],
        ['Pasang display Neem FW di 5 outlet', '5 foto display'],
      ];
      actions.forEach(([description, successMeasure], ai) => {
        const due = addDays(date, 4 + ai * 5);
        const done = stage === 3 || (ai === 0 && stage === 1);
        coachingActions.push({
          id: `CA-${++caN}`,
          sessionId: id,
          description,
          picId: coached.id,
          dueDate: due,
          successMeasure,
          status: done ? 'done' : ai === 0 ? 'in_progress' : 'not_started',
          progress: done ? 100 : ai === 0 ? 40 : 0,
          updatedAt: `${date}T04:00:00.000Z`,
        });
      });
    }
  });

  return {
    version: 1,
    seededFor: todayStr,
    dataAsOf,
    users,
    regions,
    areas,
    distributors,
    outlets,
    skus,
    targets,
    sales,
    history,
    calendar,
    settings: {
      onTrackPct: 100,
      atRiskPct: 90,
      statusFromWorkday: 5,
      earlyWarningWorkday: 7,
      topOutletAlertDay: 10,
      escalationDays: 3,
      feedbackReminderDays: 2,
      checklistTemplate: [...DEFAULT_CHECKLIST],
    },
    actionPlans,
    activities,
    opportunities,
    sessions,
    coachingActions,
    notifications: [],
    audit: [{ id: 'AUD-0', at: now, userId: 'U-ADM', entity: 'system', entityId: 'seed', action: 'seed', detail: `Demo data untuk ${period}` }],
    processedClientIds: [],
  };
}
