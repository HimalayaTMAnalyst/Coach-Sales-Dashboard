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
  const people = subordinates(db, user).filter((u) => u.role !== 'admin' && u.role !== 'nsm').map((u) => ({ id: u.id, name: `${u.name} · ${ROLE_LABEL[u.role]}` }));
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
