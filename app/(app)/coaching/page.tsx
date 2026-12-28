import Link from 'next/link';
import { ArrowRight, NotebookPen } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { actsFor, can, scopeUserIds } from '@/lib/permissions.ts';
import { isOverdue } from '@/lib/analytics.ts';
import { fmtShort, today } from '@/lib/dates.ts';
import { fmtPct } from '@/lib/kpi.ts';
import { dueLabel, sessionState, userName } from '@/lib/view.ts';
import { dummyFlags } from '@/lib/view.ts';
import type { CoachingSession } from '@/lib/types.ts';
import { Badge, Panel, initials } from '@/components/ui';
import { ProgressControl } from '@/components/forms';

type SP = Promise<Record<string, string | string[] | undefined>>;
const TYPE_LABEL = { field: 'Field coaching', review: 'Review performance', '1on1': '1-on-1' } as const;

export default async function CoachingPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const db = await loadDb();
  const sp = await searchParams;
  const t = today();
  const isCoach = can.createCoaching(user);
  const tabs = [
    ...(isCoach ? [['coach', 'Sebagai coach']] : []),
    ...(can.receiveCoaching(user) ? [['coached', 'Sebagai coached']] : []),
    ['actions', 'Action plan saya'],
    ['history', 'Riwayat & tren'],
  ] as [string, string][];
  const tab = tabs.some(([k]) => k === sp.tab) ? (sp.tab as string) : tabs[0][0];

  const asCoach = db.sessions.filter((s) => s.coachId === user.id);
  const asCoached = db.sessions.filter((s) => s.coachedId === user.id);
  const waitingMine = asCoached.filter((s) => !s.feedbackAt && !s.closedAt).length;
  // Includes actions whose PIC is a salesman of mine (the BRM updates progress on their behalf).
  const myActions = db.coachingActions.filter((a) => actsFor(db, user, a.picId) || (isCoach && db.sessions.find((s) => s.id === a.sessionId)?.coachId === user.id));

  return <div className="page">
    <div className="hero-row">
      <div><p className="section-kicker">Sales coaching</p><h2>Coaching yang accountable</h2>
        <p className="lede">BRM membuat sesi untuk salesman (dan mengisi jawaban salesman) · Trade Marketing coaching BRM → checklist & action plan → feedback → update progress → coach review & close.</p>{dummyFlags(db).operational && <p className="dummy-note"><sup className="dummy-mark">*</sup> Sesi & action plan coaching yang ada sekarang masih contoh (demo), termasuk nama salesman.</p>}</div>
      {isCoach && <Link className="btn primary" href="/coaching/new"><NotebookPen />Sesi baru</Link>}
    </div>
    <nav className="tabs">{tabs.map(([k, l]) => <Link key={k} href={`/coaching?tab=${k}`} className={tab === k ? 'active' : ''}>{l}{k === 'coached' && waitingMine > 0 && <span className="count">{waitingMine}</span>}</Link>)}</nav>

    {tab === 'coach' && <SessionList sessions={asCoach} who="coached" />}
    {tab === 'coached' && <SessionList sessions={asCoached} who="coach" />}
    {tab === 'actions' && <Panel title="Action plan" sub="Di mana saya / salesman saya PIC, atau dari sesi yang saya buat">
      {myActions.length ? <div className="list">{myActions.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.dueDate.localeCompare(b.dueDate)).map((a) => {
        const s = db.sessions.find((x) => x.id === a.sessionId)!;
        const coachOwns = s.coachId === user.id;
        return <div key={a.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
            <div><Link href={`/coaching/${s.id}`} className="title" style={{ textDecoration: 'none' }}>{a.description}</Link>
              <div className="sub">PIC {userName(db, a.picId)} · due {dueLabel(a.dueDate, t)} · ukuran sukses: {a.successMeasure || '—'} · sesi “{s.topic}”</div></div>
            <Badge kind={isOverdue(a, t) ? 'overdue' : a.status} />
          </div>
          {a.status !== 'done' && (actsFor(db, user, a.picId) || coachOwns) && <ProgressControl action="coachingAction.progress" id={a.id} value={a.progress} canClose={coachOwns} />}
        </div>;
      })}</div> : <p className="empty">Belum ada action plan.</p>}
    </Panel>}
    {tab === 'history' && <History />}
  </div>;

  function SessionList({ sessions, who }: { sessions: CoachingSession[]; who: 'coach' | 'coached' }) {
    if (!sessions.length) return <Panel><p className="empty">Belum ada sesi.</p></Panel>;
    return <Panel>
      <div className="list">{sessions.sort((a, b) => b.date.localeCompare(a.date)).map((s) => {
        const acts = db.coachingActions.filter((a) => a.sessionId === s.id);
        const other = who === 'coach' ? s.coachId : s.coachedId;
        return <Link key={s.id} href={`/coaching/${s.id}`} className="list-item">
          <span className="avatar sm">{initials(userName(db, other))}</span>
          <div><div className="title">{s.topic}</div>
            <div className="sub">{who === 'coach' ? 'Coach' : 'Coached'}: {userName(db, other)} · {TYPE_LABEL[s.type]} · {fmtShort(s.date)} · {acts.filter((a) => a.status === 'done').length}/{acts.length} action selesai</div></div>
          <Badge kind={sessionState(s)} />
        </Link>;
      })}</div>
    </Panel>;
  }

  /** SC-05: history per coached and per area, with session counts and on-time completion. */
  function History() {
    const scope = scopeUserIds(db, user);
    const sessions = db.sessions.filter((s) => scope.has(s.coachedId) || scope.has(s.coachId));
    const byCoached = new Map<string, CoachingSession[]>();
    sessions.forEach((s) => byCoached.set(s.coachedId, [...(byCoached.get(s.coachedId) ?? []), s]));
    const rows = [...byCoached.entries()].map(([id, list]) => {
      const acts = db.coachingActions.filter((a) => list.some((s) => s.id === a.sessionId));
      const doneOnTime = acts.filter((a) => a.status === 'done' && a.updatedAt.slice(0, 10) <= a.dueDate).length;
      const due = acts.filter((a) => a.dueDate < t || a.status === 'done').length;
      return { id, name: userName(db, id), sessions: list.length, last: list.map((s) => s.date).sort().at(-1)!, acts: acts.length, done: acts.filter((a) => a.status === 'done').length, onTime: due ? (doneOnTime / due) * 100 : null, overdue: acts.filter((a) => isOverdue(a, t)).length, rating: list.filter((s) => s.rating).reduce((a, s, _, arr) => a + s.rating! / arr.length, 0) };
    }).sort((a, b) => b.sessions - a.sessions);
    return <Panel title="Riwayat coaching per coached" sub="Jumlah sesi, action plan selesai, dan rating effectiveness (1–5)">
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Coached</th><th className="num">Sesi</th><th>Terakhir</th><th className="num">Action selesai</th><th className="num">Tepat waktu</th><th className="num">Overdue</th><th className="num">Rating</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>
          <td>{r.name}</td><td className="num">{r.sessions}</td><td>{fmtShort(r.last)}</td>
          <td className="num">{r.done}/{r.acts}</td><td className="num">{r.onTime === null ? '—' : fmtPct(r.onTime, 0)}</td>
          <td className="num">{r.overdue ? <span className="status overdue">{r.overdue}</span> : 0}</td>
          <td className="num">{r.rating ? r.rating.toFixed(1) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="panel-note"><Link className="link-btn" href="/dashboard">Lihat coaching effectiveness per coach <ArrowRight size={11} /></Link></p>
    </Panel>;
  }
}
