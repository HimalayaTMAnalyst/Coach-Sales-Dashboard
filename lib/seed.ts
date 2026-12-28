// Deterministic demo data generated around "today", so KPIs, alerts and due dates always look live.
// Replace with the Admin CSV upload (or DMS integration) for real data.

import type {
  Activity, ActivityType, ActionPlan, Area, CoachingAction, CoachingSession, Database, Distributor, DmaCatalog,
  HistoricalSale, Outlet, Region, Sale, Sku, Target, User, Channel, PipelineStage,
} from './types.ts';
import { hash } from './dma-placement.ts';
import { SCHEMA_VERSION } from './types.ts';
import { addDays, periodOf, shiftPeriod, weekStart } from './dates.ts';
import { isWorkingDay, workingDays } from './kpi.ts';

export const DEFAULT_CHECKLIST = ['Objective coaching', 'What is success measurement', 'Action Plan', 'Support Needed'];
export const DEFAULT_VISIT_CHECKLIST = ['Display terpasang', 'Stok tersedia', 'POSM terpasang', 'Price tag sesuai', 'Order didapat'];

/** The six Himalaya sales regions (same codes as the Himalaya Sales Dashboard), each run by one BRM. */
const REGION_DEFS = [
  { id: 'R-SUM', code: 'SUMATERA', name: 'Sumatera', brm: 'brm.sumatera', areas: [['MDN', 'Medan', 1.04], ['PLB', 'Palembang', 0.95]] },
  { id: 'R-JWK', code: 'JKT-WJ-WEST KALIMANTAN', name: 'Jakarta, West Java & West Kalimantan', brm: 'brm.jkt', areas: [['JKT', 'Jakarta', 1.07], ['BDG', 'Bandung', 0.97], ['PNK', 'Pontianak', 0.9]] },
  { id: 'R-CJ', code: 'CENTRAL JAVA', name: 'Central Java', brm: 'brm.jateng', areas: [['SMG', 'Semarang', 0.86], ['YOG', 'Yogyakarta', 0.93]] },
  { id: 'R-EJ', code: 'EAST JAVA & EAST KALIMANTAN', name: 'East Java & East Kalimantan', brm: 'brm.jatim', areas: [['SBY', 'Surabaya', 1.02], ['BPN', 'Balikpapan', 0.84]] },
  { id: 'R-OI', code: 'OUTER ISLAND', name: 'Outer Island', brm: 'brm.outer', areas: [['DPS', 'Denpasar', 1.01], ['MKS', 'Makassar', 0.9]] },
  { id: 'R-PST', code: 'PUSAT', name: 'Pusat (Key Account)', brm: 'brm.pusat', areas: [['KAN', 'Key Account Nasional', 1.05]] },
] as const;

/** Real BRM per region (BRM mapping). Pusat (Key Account) has none yet: it keeps a generated name. */
export const BRM_NAMES: Record<string, string> = {
  'brm.sumatera': 'Herman',
  'brm.jkt': 'Alif',
  'brm.jatim': 'Anna',
  'brm.outer': 'Nur Kholis',
  'brm.jateng': 'Endah',
};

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

interface Master {
  dataAsOf: string;
  regions: Region[];
  areas: Area[];
  users: User[];
  distributors: Distributor[];
  outlets: Outlet[];
  skus: Sku[];
  targets: Target[];
  history: HistoricalSale[];
  sales: Sale[];
  salesmanFactor: Map<string, number>;
}

type Rand = () => number;
const PROSPECT_STAGES: PipelineStage[] = ['prospek', 'dikunjungi', 'negosiasi', 'registered'];

function baseUsers(personName: () => string) {
  const users: User[] = [];
  const add = (u: Omit<User, 'prefs'>) => {
    users.push({ ...u, prefs: { quietStart: '20:00', quietEnd: '07:00' } });
    return u.id;
  };
  const tm = add({ id: 'U-TM', username: 'tm', name: 'Trade Marketing', role: 'tm', managerId: null, regionId: null, areaId: null, channel: null });
  const brms = new Map<string, string>();
  for (const def of REGION_DEFS) {
    const generated = personName(); // always drawn, so the salesmen's generated names stay the same
    brms.set(def.id, add({ id: `U-BRM-${def.id.slice(2)}`, username: def.brm, name: BRM_NAMES[def.brm] ?? generated, role: 'brm', managerId: tm, regionId: def.id, areaId: null, channel: null }));
  }
  return { users, add, brms };
}

function demoMaster(todayStr: string, rand: Rand, pick: <T>(list: readonly T[]) => T, personName: () => string, calendar: { holidays: string[]; workSaturday: boolean }): Master {
  const period = periodOf(todayStr);
  const dataAsOf = addDays(todayStr, -1);
  const regions: Region[] = REGION_DEFS.map(({ id, code, name }) => ({ id, code, name }));
  const areaDefs: (Area & { factor: number; keyAccount: boolean })[] = REGION_DEFS.flatMap((r) =>
    r.areas.map(([code, name, factor]) => ({ id: `A-${code}`, name, regionId: r.id, factor, keyAccount: r.id === 'R-PST' })));
  const areas: Area[] = areaDefs.map(({ factor: _f, keyAccount: _k, ...a }) => a);

  const { users, add, brms } = baseUsers(personName);

  const distributors: Distributor[] = [];
  const outlets: Outlet[] = [];
  const targets: Target[] = [];
  const history: HistoricalSale[] = [];
  const salesmanFactor = new Map<string, number>();

  for (const def of REGION_DEFS) {
    const brm = brms.get(def.id)!;
    for (const area of areaDefs.filter((a) => a.regionId === def.id)) {
      const code = area.id.slice(2);
      const dist: Distributor = area.keyAccount
        ? { id: `D-${code}`, code: `DST-${code}`, name: 'Himalaya Direct Key Account', areaId: area.id }
        : { id: `D-${code}`, code: `DST-${code}`, name: `PT ${pick(['Sinar', 'Mitra', 'Cahaya', 'Sentosa', 'Prima'])} ${pick(['Abadi', 'Jaya', 'Makmur', 'Distribusi', 'Niaga'])} ${area.name}`, areaId: area.id };
      distributors.push(dist);
      // Two salesmen per area: GT + MT (Key Account: two MT salesmen).
      [1, 2].forEach((n) => {
        const channel: Channel = area.keyAccount || n === 2 ? 'MT' : 'GT';
        const id = add({ id: `U-SLS-${code}-${n}`, username: `sls.${code.toLowerCase()}${n}`, name: personName(), role: 'salesman', managerId: brm, regionId: def.id, areaId: area.id, channel });
        salesmanFactor.set(id, area.factor * (0.92 + rand() * 0.16));
        const baseTarget = channel === 'MT' ? 260e6 : 180e6;
        const value = Math.round((baseTarget * (0.85 + rand() * 0.3)) / 1e6) * 1e6;
        targets.push({ period, salesmanId: id, value });
        history.push({ period: shiftPeriod(period, -1), salesmanId: id, value: Math.round(value * (0.88 + rand() * 0.2)) });
        history.push({ period: shiftPeriod(period, -12), salesmanId: id, value: Math.round(value * (0.78 + rand() * 0.2)) });
        const count = channel === 'MT' ? 6 : 9;
        for (let o = 1; o <= count; o++) {
          const prefix = channel === 'MT' ? pick(OUTLET_MT) : pick(OUTLET_GT);
          outlets.push({
            id: `O-${code}${n}${String(o).padStart(2, '0')}`,
            code: `OUT-${code}${n}${String(o).padStart(2, '0')}`,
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
        // prospects for the new-outlet pipeline (GA-06)
        (['prospek', 'dikunjungi', 'negosiasi', 'registered'] as PipelineStage[]).filter((_, k) => k < 1 + n || (k === 3 && rand() < 0.5)).forEach((stage, k) => {
          outlets.push({
            id: `P-${code}${n}${k}`,
            code: `PRS-${code}${n}${k}`,
            name: `${pick(OUTLET_GT)} ${pick(['Baru', 'Jaya', 'Indah', 'Lestari'])} ${pick(STREETS)}`,
            type: 'Prospek',
            channel,
            areaId: area.id,
            distributorId: dist.id,
            salesmanId: id,
            isTop: false,
            status: stage === 'registered' ? 'existing' : 'prospek',
            stage,
          });
        });
      });
    }
  }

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

  return { dataAsOf, regions, areas, users, distributors, outlets, skus, targets, history, sales, salesmanFactor };
}

/** Real DMA structure: areas = branches (MT channels for Pusat), outlets = biggest customers, SKUs = best sellers. */
function dmaMaster(_todayStr: string, catalog: DmaCatalog, rand: Rand, pick: <T>(list: readonly T[]) => T, personName: () => string): Master {
  const period = periodOf(catalog.asOf); // KPIs run on the month of the latest DMA data
  const regions: Region[] = REGION_DEFS.map(({ id, code, name }) => ({ id, code, name }));
  const regionByCode = new Map<string, string>(REGION_DEFS.map((r) => [r.code, r.id]));
  const { users, add, brms } = baseUsers(personName);
  const areas: Area[] = [];
  const distributors: Distributor[] = [];
  const outlets: Outlet[] = [];
  const targets: Target[] = [];
  const salesmanFactor = new Map<string, number>();
  let slsN = 0;

  for (const a of catalog.areas) {
    const regionId = regionByCode.get(a.regionCode);
    if (!regionId || a.net3m <= 0) continue; // unknown DMA region: reported as unmapped by the sync
    const id = `A-${hash(a.key)}`;
    areas.push({ id, name: a.name, regionId });
    const code = id.slice(2, 6).toUpperCase();
    const dist: Distributor = { id: `D-${id.slice(2)}`, code: `DMA-${code}`, name: a.channel === 'MT' ? `Key Account · ${a.name}` : `DMA ${a.name}`, areaId: id };
    distributors.push(dist);

    // Placeholder salesmen (*): 1–3 per branch by customer count, 1 per MT channel.
    const n = a.channel === 'MT' ? 1 : a.customers3m > 600 ? 3 : a.customers3m > 200 ? 2 : 1;
    const team: string[] = [];
    for (let k = 1; k <= n; k++) {
      slsN += 1;
      const sid = add({ id: `U-SLS-${code}-${k}`, username: `sls.${code.toLowerCase()}${k}`, name: personName(), role: 'salesman', managerId: brms.get(regionId)!, regionId, areaId: id, channel: a.channel });
      team.push(sid);
      salesmanFactor.set(sid, 0.92 + rand() * 0.16);
      // Placeholder target (*): ~ the branch's 3-month average, split across the team.
      const value = Math.max(1e6, Math.round(((a.net3m / 3 / n) * (0.98 + rand() * 0.17)) / 1e6) * 1e6);
      targets.push({ period, salesmanId: sid, value });
    }

    // Real customers, biggest first, balanced over the team; TOP = top 20% of each portfolio by 3-month sales.
    const load = new Map(team.map((t) => [t, 0]));
    const portfolio = new Map(team.map((t) => [t, [] as Outlet[]]));
    for (const c of catalog.customers.filter((x) => x.area === a.key)) {
      const sid = [...load.entries()].sort((x, y) => x[1] - y[1])[0][0];
      load.set(sid, load.get(sid)! + c.net3m);
      const o: Outlet = { id: `O-${hash(c.key)}`, code: `C-${hash(c.key).slice(0, 6).toUpperCase()}`, name: c.name, type: c.group ? titleCaseGroup(c.group) : 'Outlet', channel: a.channel, dmaChannel: c.channel, areaId: id, distributorId: dist.id, salesmanId: sid, isTop: false, status: 'existing' };
      portfolio.get(sid)!.push(o);
      outlets.push(o);
    }
    for (const list of portfolio.values()) list.slice(0, Math.max(1, Math.ceil(list.length * 0.2))).forEach((o) => { o.isTop = true; });

    // A few placeholder prospects (*) for the new-outlet pipeline.
    team.forEach((sid, k) => {
      PROSPECT_STAGES.filter((_, i) => i <= k % 3).forEach((stage, i) => outlets.push({
        id: `P-${code}${k}${i}`, code: `PRS-${code}${k}${i}`, name: `${pick(OUTLET_GT)} ${pick(['Baru', 'Jaya', 'Indah', 'Lestari'])} ${pick(STREETS)} *`,
        type: 'Prospek', channel: a.channel, areaId: id, distributorId: dist.id, salesmanId: sid, isTop: false,
        status: stage === 'registered' ? 'existing' : 'prospek', stage,
      }));
    });
  }

  // Every region keeps a BRM; a region without DMA rows gets no area (its BRM sees an empty scope).
  const skus: Sku[] = catalog.products.map((p, i) => ({ id: `S-${hash(p.key)}`, code: p.key.slice(0, 18), name: p.name, brand: p.category, category: p.category, isFocus: i < 5 }));
  return { dataAsOf: catalog.asOf, regions, areas, users, distributors, outlets, skus, targets, history: [], sales: [], salesmanFactor };
}

const titleCaseGroup = (g: string) => g.toLowerCase().replace(/\b([a-z])/g, (x) => x.toUpperCase());

/**
 * Builds the demo database. With a DMA catalog, regions/areas/outlets/SKUs are the real DMA ones and actual sales come
 * from the DMA facts (db.sales stays empty); salesmen, targets and the operational history stay placeholders (*).
 */
export function buildSeed(todayStr: string, catalog?: DmaCatalog | null): Database {
  const rand = rng(20261228);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  let nameIdx = 0;
  const personName = () => `${FIRST[nameIdx % FIRST.length]} ${LAST[(nameIdx++ * 5) % LAST.length]}`;
  const now = `${todayStr}T08:00:00.000Z`;
  const period = periodOf(todayStr);

  // Working calendar: Mon–Sat, Sundays off, national holidays.
  const holidays = [`${period.slice(0, 4)}-12-24`, `${period.slice(0, 4)}-12-25`, `${period.slice(0, 4)}-01-01`, `${period.slice(0, 4)}-08-17`];
  const calendar = { holidays, workSaturday: true };

  const useDma = !!catalog && catalog.areas.length > 0 && !!catalog.asOf;
  const m = useDma ? dmaMaster(todayStr, catalog!, rand, pick, personName) : demoMaster(todayStr, rand, pick, personName, calendar);
  const { regions, areas, users, distributors, outlets, skus, targets, history, sales, salesmanFactor, dataAsOf } = m;
  const tm = 'U-TM';

  // Monthly action plans per area (GA-01), created by the region's BRM.
  const actionPlans: ActionPlan[] = [];
  const objectives = [
    ['Aktivasi 10 TOP outlet untuk Neem Face Wash', '10 outlet order focus SKU'],
    ['Tambah 8 outlet baru GT', '8 outlet registered'],
    ['Perbaiki display di 15 outlet MT', '15 display planogram'],
    ['Kejar outstanding order distributor', 'Fill rate ≥ 95%'],
  ];
  areas.forEach((area, i) => {
    const brm = users.find((u) => u.role === 'brm' && u.regionId === area.regionId)!;
    const team = users.filter((u) => u.role === 'salesman' && u.areaId === area.id);
    [0, 1].forEach((k) => {
      const [objective, target] = objectives[(i + k) % objectives.length];
      const progress = [70, 20][k] - (i % 3) * 5;
      actionPlans.push({
        id: `AP-${area.id}-${k + 1}`,
        period: periodOf(dataAsOf),
        areaId: area.id,
        objective,
        target,
        picId: k === 0 ? brm.id : team[k % team.length].id,
        dueDate: addDays(todayStr, [-2, 6][k] + (i % 3)),
        status: progress >= 100 ? 'done' : progress > 0 ? 'in_progress' : 'not_started',
        progress: Math.max(progress, 0),
        createdBy: brm.id,
        createdAt: `${periodOf(dataAsOf)}-01T02:00:00.000Z`,
      });
    });
  });

  // Weekly to-dos (GA-02) for the last 3 weeks + this week, written by the BRM for each salesman.
  const activities: Activity[] = [];
  const types = Object.keys({ distributor_followup: 1, outlet_visit: 1, new_outlet: 1, activation: 1, display: 1 }) as ActivityType[];
  const thisWeek = weekStart(todayStr);
  let actN = 0;
  for (const sls of users.filter((u) => u.role === 'salesman')) {
    const compliance = Math.min(0.98, 0.55 + (salesmanFactor.get(sls.id) ?? 1) * 0.35 + (rand() - 0.5) * 0.2);
    const mine = outlets.filter((o) => o.salesmanId === sls.id);
    for (let w = -3; w <= 0; w++) {
      const ws = addDays(thisWeek, w * 7);
      for (let k = 0; k < 5; k++) {
        const due = addDays(ws, k);
        if (!isWorkingDay(due, calendar)) continue;
        const type = types[(k + w + 9) % types.length];
        const outlet = type === 'new_outlet' ? mine.find((o) => o.status === 'prospek') ?? mine[0] : mine[(k * 3 + w + 12) % mine.length];
        const past = due < todayStr;
        const done = past ? rand() < compliance : due === todayStr ? rand() < 0.3 : false;
        const visit = type === 'outlet_visit' || type === 'display' || type === 'activation';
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
          checks: done && visit ? DEFAULT_VISIT_CHECKLIST.filter(() => rand() < 0.7) : undefined,
          loggedAt: done ? `${due}T09:30:00.000Z` : undefined,
          createdAt: `${ws}T01:00:00.000Z`,
        });
      }
    }
  }

  // Opportunities (GA-05), owned by each BRM.
  const opportunities = users.filter((u) => u.role === 'brm').flatMap((brm, i) => {
    const regionOutlets = outlets.filter((o) => o.status === 'existing' && users.find((u) => u.id === o.salesmanId)?.managerId === brm.id);
    if (!regionOutlets.length) return []; // region without DMA data
    return [0, 1].map((k) => ({
      id: `OPP-${i + 1}-${k + 1}`,
      type: (['activation', 'distribution', 'acceleration'] as const)[(i + k) % 3],
      outletId: regionOutlets[(k * 7 + i) % regionOutlets.length].id,
      description: ['Sampling Neem FW di event sekolah', 'Listing Baby Lotion di outlet existing', 'Bundling promo akhir tahun'][(i + k) % 3],
      estValue: (5 + ((i + k) % 4) * 4) * 1e6,
      status: (i + k) % 5 === 0 ? 'won' as const : 'open' as const,
      ownerId: brm.id,
      createdAt: `${addDays(todayStr, -((i + k) % 10) - 1)}T03:00:00.000Z`,
    }));
  });

  // Coaching (SC-01..04): BRMs coach their salesmen (and record the salesman's answers);
  // Trade Marketing coaches some BRMs (the BRM answers personally).
  const sessions: CoachingSession[] = [];
  const coachingActions: CoachingAction[] = [];
  let sesN = 0;
  let caN = 0;
  const topics = ['Achievement TOP outlet di bawah target', 'Compliance kunjungan rendah', 'Penetrasi focus SKU', 'Persiapan closing akhir bulan', 'Negosiasi outlet baru'];
  const pairs: { coach: User; coached: User }[] = [];
  users.filter((u) => u.role === 'brm').forEach((brm, bi) => {
    const team = users.filter((u) => u.managerId === brm.id);
    if (!team.length) return; // region without DMA data
    for (let k = 0; k < 2 + (bi % 2); k++) pairs.push({ coach: brm, coached: team[k % team.length] });
    if (bi % 2 === 0) pairs.push({ coach: users.find((u) => u.id === tm)!, coached: brm });
  });
  pairs.forEach(({ coach, coached }, ci) => {
    const date = addDays(todayStr, -((ci % 5) * 3 + 1));
    const stage = ci % 4; // 0 awaiting feedback, 1 aligned, 2 needs clarification, 3 closed
    const id = `CS-${++sesN}`;
    sessions.push({
      id,
      coachId: coach.id,
      coachedId: coached.id,
      date,
      areaId: coached.areaId ?? areas.find((a) => a.regionId === coached.regionId)!.id,
      topic: topics[ci % topics.length],
      type: (['field', 'review', '1on1'] as const)[ci % 3],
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
      rating: stage === 0 ? undefined : 3 + (ci % 3),
      closedAt: stage === 3 ? `${addDays(date, 6)}T10:00:00.000Z` : undefined,
      createdAt: `${date}T03:00:00.000Z`,
    });
    [
      ['Kunjungi ulang 3 TOP outlet yang belum order', 'Ketiga outlet order'],
      ['Pasang display Neem FW di 5 outlet', '5 foto display'],
    ].forEach(([description, successMeasure], ai) => {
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
  });

  return {
    version: SCHEMA_VERSION,
    master: useDma ? 'dma' : 'demo',
    dummy: { salesmen: true, targets: true, focusSkus: true, operational: true },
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
      visitChecklist: [...DEFAULT_VISIT_CHECKLIST],
    },
    actionPlans,
    activities,
    opportunities,
    sessions,
    coachingActions,
    notifications: [],
    audit: [{ id: 'AUD-0', at: now, userId: tm, entity: 'system', entityId: 'seed', action: 'seed', detail: `Demo data untuk ${period}` }],
    processedClientIds: [],
  };
}
