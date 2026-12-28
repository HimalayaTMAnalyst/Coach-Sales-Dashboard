import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { actsFor, scopeUserIds, subordinates } from '@/lib/permissions.ts';
import { isOverdue } from '@/lib/analytics.ts';
import { fmtDate, today } from '@/lib/dates.ts';
import { dueLabel, sessionState, userName } from '@/lib/view.ts';
import { Badge, Panel } from '@/components/ui';
import { ProgressControl } from '@/components/forms';
import { ChecklistEditor, FeedbackForm, AddActionButton, CloseSessionButton } from './session-view';

const TYPE_LABEL = { field: 'Field coaching', review: 'Review performance', '1on1': '1-on-1' } as const;

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const db = await loadDb();
  const s = db.sessions.find((x) => x.id === id);
  // Visible to coach, coached, and anyone above them in the hierarchy.
  if (!s || !(s.coachId === user.id || s.coachedId === user.id || scopeUserIds(db, user).has(s.coachedId))) notFound();
  const t = today();
  const isCoach = s.coachId === user.id;
  const coachee = db.users.find((u) => u.id === s.coachedId);
  // A BRM answers personally; a salesman's answers are entered by the BRM / TM on their behalf.
  const isCoached = actsFor(db, user, s.coachedId);
  const onBehalf = isCoached && s.coachedId !== user.id ? coachee?.name : undefined;
  const closed = Boolean(s.closedAt);
  const state = sessionState(s);
  const actions = db.coachingActions.filter((a) => a.sessionId === s.id);
  const ids = new Set([s.id, ...actions.map((a) => a.id)]);
  const trail = db.audit.filter((a) => ids.has(a.entityId)).sort((a, b) => b.at.localeCompare(a.at));
  const pics = isCoach ? [db.users.find((u) => u.id === s.coachedId)!, user, ...subordinates(db, user).filter((u) => u.id !== s.coachedId)].map((u) => ({ id: u.id, name: u.name })) : [];

  return <div className="page">
    <Link className="link-btn" href="/coaching" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><ChevronLeft size={14} />Coaching</Link>
    <div className="hero-row" style={{ paddingTop: 12 }}>
      <div>
        <p className="section-kicker">{TYPE_LABEL[s.type]} · {fmtDate(s.date, true)} · {db.areas.find((a) => a.id === s.areaId)?.name}</p>
        <h2>{s.topic}</h2>
        <p className="lede">Coach <b>{userName(db, s.coachId)}</b> → Coached <b>{userName(db, s.coachedId)}</b></p>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Badge kind={state} />
        {isCoach && !closed && <CloseSessionButton id={s.id} />}
      </div>
    </div>

    <div className="grid-2" style={{ marginTop: 0 }}>
      <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
        <Panel title="Indicator checklist" sub="Y di kedua kolom = aligned · berbeda = perlu klarifikasi">
          {isCoach && !closed
            ? <ChecklistEditor id={s.id} items={s.checklist} />
            : <div className="checklist">{s.checklist.map((c) => (
              <div key={c.indicator} className={`check-item ${c.coached !== null && c.coach !== c.coached ? 'mismatch' : ''}`}>
                <div className="head"><strong>{c.indicator}</strong>
                  <div className="answers">
                    <label>Coach <YN v={c.coach} /></label>
                    <label>Coached <YN v={c.coached} /></label>
                  </div>
                </div>
                {c.text && <p>{c.text}</p>}
              </div>))}</div>}
        </Panel>
        <Panel title="Feedback coached">
          {isCoached && !closed
            ? <FeedbackForm id={s.id} items={s.checklist} feedback={s.feedback ?? ''} rating={s.rating} onBehalf={onBehalf} />
            : s.feedbackAt
              ? <><p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>“{s.feedback}”</p><p className="panel-note">{fmtDate(s.feedbackAt.slice(0, 10))}{s.rating ? ` · rating effectiveness ${s.rating}/5` : ''}</p></>
              : <p className="empty">Menunggu feedback dari {userName(db, s.coachedId)}.</p>}
        </Panel>
      </div>

      <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
        <Panel title="Action plan" sub={`${actions.filter((a) => a.status === 'done').length}/${actions.length} selesai`} action={isCoach && !closed ? <AddActionButton sessionId={s.id} people={pics} /> : undefined}>
          {actions.length ? <div className="list">{actions.map((a) => (
            <div key={a.id} className="list-item" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <div><div className="title">{a.description}</div><div className="sub">PIC {userName(db, a.picId)} · due {dueLabel(a.dueDate, t)}{a.successMeasure ? ` · sukses: ${a.successMeasure}` : ''}</div></div>
                <Badge kind={isOverdue(a, t) ? 'overdue' : a.status} />
              </div>
              {(actsFor(db, user, a.picId) || isCoach) && a.status !== 'done'
                ? <ProgressControl action="coachingAction.progress" id={a.id} value={a.progress} canClose={isCoach} />
                : <div className="progress-line"><div className="bar-track" style={{ flex: 1 }}><div className={`bar-fill ${isOverdue(a, t) ? 'red' : ''}`} style={{ width: `${a.progress}%` }} /></div><b>{a.progress}%</b></div>}
            </div>))}</div> : <p className="empty">Belum ada action plan.</p>}
        </Panel>
        <Panel title="Audit trail" sub="Siapa, kapan, apa">
          {trail.length ? <div className="timeline">{trail.slice(0, 20).map((a) => (
            <div key={a.id}><time>{new Date(a.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}</time><span><b>{userName(db, a.userId)}</b> · {a.entity} {a.action}{a.detail ? ` — ${a.detail}` : ''}</span></div>
          ))}</div> : <p className="empty">Belum ada perubahan tercatat.</p>}
        </Panel>
      </div>
    </div>
  </div>;
}

function YN({ v }: { v: boolean | null }) {
  return <span className={`status ${v === null ? 'pending' : v ? 'done' : 'overdue'}`} style={{ minWidth: 34, justifyContent: 'center' }}>{v === null ? '—' : v ? 'Y' : 'N'}</span>;
}
