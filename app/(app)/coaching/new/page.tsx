import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { can, subordinates } from '@/lib/permissions.ts';
import { addDays, today } from '@/lib/dates.ts';
import { ROLE_LABEL } from '@/lib/permissions.ts';
import { NewSessionForm } from './session-form';

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function NewCoachingPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  if (!can.createCoaching(user)) redirect('/coaching');
  const db = await loadDb();
  const sp = await searchParams;
  // BRM coaches its salesmen; TM coaches BRMs (and may coach any salesman).
  const people = subordinates(db, user)
    .sort((a, b) => Number(a.role === 'salesman') - Number(b.role === 'salesman') || (a.regionId ?? '').localeCompare(b.regionId ?? '') || a.name.localeCompare(b.name))
    .map((u) => ({ id: u.id, name: `${u.name} · ${ROLE_LABEL[u.role]}${user.role === 'tm' ? ` · ${db.regions.find((r) => r.id === u.regionId)?.name ?? ''}` : ''}` }));
  // SC-06: coaching created straight from an At-risk node keeps the concern as topic.
  const coached = typeof sp.coached === 'string' ? sp.coached : '';
  return <div className="page">
    <div className="hero-row"><div><p className="section-kicker">Sales coaching</p><h2>Sesi coaching baru</h2></div></div>
    <NewSessionForm
      people={people}
      template={db.settings.checklistTemplate}
      defaults={{ coachedId: people.some((p) => p.id === coached) ? coached : (db.users.find((u) => u.managerId === coached)?.id ?? people[0]?.id ?? ''), topic: typeof sp.topic === 'string' ? sp.topic : '', date: today(), due: addDays(today(), 7) }}
    />
  </div>;
}
