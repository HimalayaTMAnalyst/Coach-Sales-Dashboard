import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BarChart3, ChevronLeft, MapPin, Star } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { assignableUsers, can, scopeSalesmen } from '@/lib/permissions.ts';
import { outletFacts } from '@/lib/analytics.ts';
import { addDays, fmtShort, today } from '@/lib/dates.ts';
import { fmtIdr } from '@/lib/kpi.ts';
import { dummyFlags, buildQuickLog, outletOptions, regionOptions, toTodo, userName } from '@/lib/view.ts';
import { Dummy, KpiCard, Panel } from '@/components/ui';
import { TodoList } from '@/components/todo-list';
import { LogOutletButton } from '@/components/quick-log';
import { AddTodoButton, AssignOutletButton } from '@/components/forms';

const OPP_LABEL = { activation: 'Potential activation', distribution: 'Distribution expansion', acceleration: 'Sales acceleration' } as const;

/** One outlet: who owns it, where it sits, and every activity linked to it. */
export default async function OutletPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const db = await loadDb();
  const o = db.outlets.find((x) => x.id === id);
  if (!o || !scopeSalesmen(db, user).has(o.salesmanId)) notFound();
  const t = today();
  const salesman = db.users.find((u) => u.id === o.salesmanId)!;
  const area = db.areas.find((a) => a.id === o.areaId);
  const region = db.regions.find((r) => r.id === salesman.regionId);
  const dist = db.distributors.find((d) => d.id === o.distributorId);
  const brm = db.users.find((u) => u.id === salesman.managerId);
  const manager = can.createActivity(user);

  const facts = outletFacts(db, o.id);
  const mtd = facts.mtd;
  const lastOrder = facts.last ?? undefined;
  const orderedThisMonth = facts.days > 0;
  const missingFocus = db.skus.filter((k) => k.isFocus && !facts.skus.includes(k.id));
  const acts = db.activities.filter((a) => a.outletId === o.id).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const open = acts.filter((a) => a.status === 'planned');
  const done = acts.filter((a) => a.status === 'done');
  const opps = db.opportunities.filter((x) => x.outletId === o.id);
  const regionSalesmen = db.users.filter((u) => u.role === 'salesman' && u.regionId === salesman.regionId && scopeSalesmen(db, user).has(u.id));
  const quick = buildQuickLog(db, user, t);
  const regionLink = `/activity?tab=outlet${user.role === 'tm' ? `&region=${region?.id}` : ''}`;

  return <div className="page">
    <Link className="link-btn" href={`${regionLink}&who=${salesman.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><ChevronLeft size={14} />Outlet {salesman.name.split(' ')[0]}</Link>
    <div className="hero-row" style={{ paddingTop: 12 }}>
      <div>
        <p className="section-kicker"><Link href={regionLink}>{region?.name}</Link> · {area?.name} · {o.channel}</p>
        <h2>{o.isTop && <Star size={18} fill="#e69c27" color="#e69c27" style={{ marginRight: 6, verticalAlign: 0 }} />}{o.name}</h2>
        <p className="lede">{o.code} · {o.status === 'prospek' ? `Prospek (${o.stage})` : o.type} · Salesman <b>{salesman.name}</b><Dummy on={dummyFlags(db).salesmen} why="Salesman & pembagian outletnya masih dummy" /> · BRM {brm?.name ?? '—'} · {dist?.name}</p>
      </div>
      {manager && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <LogOutletButton data={quick} outletId={o.id} />
        <AddTodoButton
          compact
          preset={{ outletId: o.id, assigneeId: salesman.id }}
          people={assignableUsers(db, user).filter((u) => u.id === user.id || u.id === salesman.id).map((p) => ({ id: p.id, name: p.id === user.id ? `${p.name} (saya)` : p.name }))}
          outlets={outletOptions(db, user, salesman.regionId)}
          regions={regionOptions(db, user).filter((r) => r.id === salesman.regionId)}
          defaultRegion={salesman.regionId ?? undefined}
          distributors={dist ? [{ id: dist.id, name: dist.name }] : []}
          defaultDate={addDays(t, 1)}
        />
        <AssignOutletButton outletId={o.id} salesmanId={salesman.id} salesmen={regionSalesmen.map((u) => ({ id: u.id, name: `${u.name} · ${u.channel} · ${db.areas.find((a) => a.id === u.areaId)?.name}` }))} />
      </div>}
    </div>

    <div className="kpi-grid">
      <KpiCard lead dummy={!dummyFlags(db).dma} label={dummyFlags(db).dma ? 'Sales MTD (DMA)' : 'Sales MTD'} value={fmtIdr(mtd)} note={`s/d ${fmtShort(db.dataAsOf)}`} />
      <KpiCard label="Order terakhir" value={lastOrder ? fmtShort(lastOrder) : '—'} tone={!orderedThisMonth && o.isTop ? 'red' : undefined} note={!orderedThisMonth ? 'Belum order bulan ini' : `${facts.days} hari order bulan ini`} />
      <KpiCard label="Aktivitas selesai" value={String(done.length)} note={done[0] ? `terakhir ${fmtShort(done[0].dueDate)}` : 'belum ada'} />
      <KpiCard label="To-do terbuka" value={String(open.length)} tone={open.some((a) => a.dueDate < t) ? 'amber' : undefined} note={open.some((a) => a.dueDate < t) ? 'ada yang terlewat' : undefined} />
    </div>

    <div className="grid-2">
      <Panel title="Riwayat aktivitas" sub="Semua to-do & kunjungan yang terhubung ke outlet ini · ketuk lingkaran untuk ceklis">
        <TodoList items={acts.slice(0, 40).map((a) => toTodo(db, user, a, t))} showAssignee visitChecklist={db.settings.visitChecklist} empty="Belum ada aktivitas di outlet ini." />
      </Panel>
      <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
        <Panel title="Focus SKU" sub="Yang belum diambil bulan ini">
          {missingFocus.length ? <div className="check-tags warn">{missingFocus.map((k) => <span key={k.id}>{k.name}</span>)}</div> : <p className="empty">✓ Semua focus SKU sudah diambil.</p>}
        </Panel>
        <Panel title="Opportunity">
          {opps.length ? <div className="list">{opps.map((x) => <div key={x.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div><div className="title">{x.description}</div><div className="sub">{OPP_LABEL[x.type]} · {fmtIdr(x.estValue)} · {userName(db, x.ownerId)}</div></div>
            <span className={`status ${x.status === 'won' ? 'done' : x.status === 'lost' ? 'closed' : 'in_progress'}`}>{x.status}</span>
          </div>)}</div> : <p className="empty">Belum ada opportunity.</p>}
        </Panel>
        <Panel title="Link">
          <div className="list">
            <Link className="list-item" href={`/sales?level=salesman&id=${salesman.id}`}><span className="lead-icon"><BarChart3 size={16} /></span><div><div className="title">Sales tracking {salesman.name}</div><div className="sub">Target, achievement & semua outlet salesman</div></div></Link>
            <Link className="list-item" href={regionLink}><span className="lead-icon"><MapPin size={16} /></span><div><div className="title">Outlet region {region?.name}</div><div className="sub">Mapping outlet per salesman</div></div></Link>
          </div>
        </Panel>
      </div>
    </div>
  </div>;
}
