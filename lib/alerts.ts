// Modul 4 — rule engine for reminders & early warnings (RA-01 … RA-07).
// Idempotent: every notification has a dedupe key, so the daily job can run any number of times.
import type { AlertType, Database, Notification } from './types.ts';
import { diffDays, fmtShort, parseYmd, periodOf } from './dates.ts';
import { kpiFor, salesFor, salesmenWhere } from './analytics.ts';
import { elapsedWorkingDays, fmtIdr, fmtPct } from './kpi.ts';

export function runAlerts(db: Database, todayStr: string): number {
  const existing = new Set(db.notifications.map((n) => `${n.userId}|${n.key}`));
  let created = 0;
  const push = (type: AlertType, userId: string | null | undefined, key: string, n: Omit<Notification, 'id' | 'key' | 'type' | 'userId' | 'createdAt'>) => {
    if (!userId || existing.has(`${userId}|${key}`)) return;
    existing.add(`${userId}|${key}`);
    db.notifications.push({ id: `N-${db.notifications.length + 1}-${Date.now().toString(36)}`, key, type, userId, createdAt: new Date().toISOString(), ...n });
    created++;
  };
  const user = (id: string) => db.users.find((u) => u.id === id);
  // Only people who log in receive notifications (TM and BRMs); salesmen's alerts go to their BRM.
  const canReceive = (id: string | null | undefined) => !!id && user(id)?.role !== 'salesman';
  const recipient = (id: string | null | undefined) => (canReceive(id) ? id : id ? user(id)?.managerId : null);
  const period = periodOf(db.dataAsOf);
  const dayOfMonth = Number(todayStr.slice(8));
  const workday = elapsedWorkingDays(period, db.dataAsOf, db.calendar);

  // RA-01 TOP outlet belum order sampai hari ke-X; RA-02 focus SKU belum diambil TOP outlet.
  if (dayOfMonth >= db.settings.topOutletAlertDay) {
    const focus = db.skus.filter((s) => s.isFocus);
    for (const sls of db.users.filter((u) => u.role === 'salesman')) {
      const sales = salesFor(db, new Set([sls.id]));
      const tops = db.outlets.filter((o) => o.salesmanId === sls.id && o.isTop);
      const silent = tops.filter((o) => !sales.some((s) => s.outletId === o.id));
      if (silent.length) {
        const n = { title: `${silent.length} TOP outlet belum order`, body: `${silent.map((o) => o.name).join(', ')} belum order sampai ${fmtShort(db.dataAsOf)}.`, href: `/sales?level=salesman&id=${sls.id}` };
        push('RA-01', sls.managerId, `RA-01:${period}:${sls.id}`, { ...n, title: `${sls.name}: ${silent.length} TOP outlet belum order` });
      }
      const missing = tops.flatMap((o) => focus.filter((f) => !sales.some((s) => s.outletId === o.id && s.skuId === f.id)).map((f) => `${f.name.split(' ').slice(0, 3).join(' ')} @ ${o.name}`));
      if (missing.length) {
        const n = { title: `Focus SKU belum diambil (${missing.length})`, body: missing.slice(0, 4).join('; ') + (missing.length > 4 ? ` +${missing.length - 4} lagi` : ''), href: `/sales?level=salesman&id=${sls.id}` };
        push('RA-02', sls.managerId, `RA-02:${period}:${sls.id}`, { ...n, title: `${sls.name}: focus SKU belum diambil (${missing.length})` });
      }
    }
  }

  // RA-03 H-2 / H-1 before due date; RA-04 overdue + escalation.
  type Due = { id: string; kind: string; title: string; dueDate: string; pic: string; owner: string; href: string; done: boolean };
  const dues: Due[] = [
    ...db.activities.map((a) => ({ id: a.id, kind: 'Aktivitas', title: a.title, dueDate: a.dueDate, pic: a.assigneeId, owner: a.creatorId, href: `/activity?focus=${a.id}`, done: a.status === 'done' })),
    ...db.actionPlans.map((p) => ({ id: p.id, kind: 'Action plan area', title: p.objective, dueDate: p.dueDate, pic: p.picId, owner: p.createdBy, href: `/activity?tab=plans&focus=${p.id}`, done: p.status === 'done' })),
    ...db.coachingActions.map((c) => {
      const s = db.sessions.find((x) => x.id === c.sessionId);
      return { id: c.id, kind: 'Action plan coaching', title: c.description, dueDate: c.dueDate, pic: c.picId, owner: s?.coachId ?? c.picId, href: `/coaching/${c.sessionId}`, done: c.status === 'done' };
    }),
  ];
  const dueTomorrow = new Map<string, number>();
  for (const item of dues) {
    if (item.done) continue;
    const left = diffDays(todayStr, item.dueDate);
    if (item.kind === 'Aktivitas') {
      // One digest per BRM instead of one notification per salesman to-do.
      const to = recipient(item.pic);
      if (left === 1 && to) dueTomorrow.set(to, (dueTomorrow.get(to) ?? 0) + 1);
      continue;
    }
    if (left === 1 || left === 2) {
      const n = { title: `${item.kind} jatuh tempo H-${left}`, body: `${item.title} — due ${fmtShort(item.dueDate)}`, href: item.href, dueDate: item.dueDate };
      // A salesman PIC is represented by its BRM (duplicate keys per user are skipped).
      push('RA-03', recipient(item.pic), `RA-03:${item.id}:H${left}`, n);
      if (item.owner !== item.pic && item.kind !== 'Aktivitas') push('RA-03', recipient(item.owner), `RA-03:${item.id}:H${left}`, n);
    }
    // Activities that slip are captured by compliance (GA-08); only action plans escalate.
    if (left < 0 && item.kind !== 'Aktivitas') {
      const n = { title: `${item.kind} overdue ${-left} hari`, body: `${item.title} — due ${fmtShort(item.dueDate)}`, href: item.href, dueDate: item.dueDate };
      push('RA-04', recipient(item.pic), `RA-04:${item.id}`, n);
      push('RA-04', recipient(item.owner), `RA-04:${item.id}`, n);
      if (-left >= db.settings.escalationDays) {
        const boss = user(recipient(item.owner) ?? '')?.managerId; // BRM → Trade Marketing
        push('RA-04', boss, `RA-04:${item.id}:esc`, { ...n, title: `Eskalasi: ${item.kind} overdue ${-left} hari`, body: `${item.title} (PIC ${user(item.pic)?.name ?? '-'})` });
      }
    }
  }

  const tomorrow = dues.find((d) => diffDays(todayStr, d.dueDate) === 1)?.dueDate;
  dueTomorrow.forEach((count, to) => push('RA-03', to, `RA-03:todo:${todayStr}`, { title: `${count} to-do jatuh tempo besok`, body: `To-do tim untuk ${fmtShort(tomorrow ?? todayStr)} belum dilaporkan.`, href: '/activity?tab=todo', dueDate: tomorrow }));

  // RA-05 early warning: projected < threshold after workday N.
  if (workday >= db.settings.earlyWarningWorkday) {
    for (const area of db.areas) {
      const k = kpiFor(db, salesmenWhere(db, (u) => u.areaId === area.id));
      if (k.projectedPct >= db.settings.onTrackPct) continue;
      {
        const severity = k.projectedPct < db.settings.atRiskPct ? 'Off track' : 'At risk';
        const n = { title: `Early warning ${area.name}: ${severity}`, body: `Projected ${fmtPct(k.projectedPct)} · gap ${fmtIdr(k.gap)} · butuh ${fmtIdr(k.requiredRunRate)}/hari kerja`, href: `/sales?level=area&id=${area.id}` };
        const recipients = db.users.filter((u) => (u.role === 'brm' && u.regionId === area.regionId) || u.role === 'tm');
        recipients.forEach((u) => push('RA-05', u.id, `RA-05:${period}:${area.id}:${severity}`, n));
      }
    }
  }

  // RA-06 coached has not given feedback N days after the session.
  for (const s of db.sessions) {
    if (s.feedbackAt || s.closedAt) continue;
    if (diffDays(s.date, todayStr) >= db.settings.feedbackReminderDays) {
      // A salesman's answers are entered by the BRM who coached them.
      const to = canReceive(s.coachedId) ? s.coachedId : s.coachId;
      push('RA-06', to, `RA-06:${s.id}`, { title: 'Feedback coaching belum diisi', body: `Sesi "${s.topic}" — ${user(s.coachId)?.name} → ${user(s.coachedId)?.name} (${fmtShort(s.date)})`, href: `/coaching/${s.id}` });
    }
  }

  // RA-07 weekly digest on Monday for every coach.
  if (parseYmd(todayStr).getDay() === 1) {
    for (const coach of db.users.filter((u) => u.role === 'brm' || u.role === 'tm')) {
      const pending = db.coachingActions.filter((c) => c.status !== 'done' && db.sessions.find((s) => s.id === c.sessionId)?.coachId === coach.id).length
        + db.actionPlans.filter((p) => p.status !== 'done' && (p.createdBy === coach.id || p.picId === coach.id)).length;
      const k = kpiFor(db, salesmenWhere(db, (u) => coach.role === 'tm' || u.regionId === coach.regionId));
      push('RA-07', coach.id, `RA-07:${todayStr}`, { title: 'Weekly digest', body: `Achievement ${fmtPct(k.achievementPct)} · projected ${fmtPct(k.projectedPct)} · ${pending} action plan pending`, href: '/' });
    }
  }

  return created;
}
