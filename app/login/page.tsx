import Image from 'next/image';
import { redirect } from 'next/navigation';
import { currentUser, demoPassword } from '@/lib/auth.ts';
import { loadDb } from '@/lib/store.ts';
import { ROLE_LABEL } from '@/lib/permissions.ts';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await currentUser()) redirect('/');
  const db = await loadDb();
  // Demo shortcuts (one account per role). Off unless SHOW_DEMO_ACCOUNTS=true — never on a public URL.
  const showDemo = process.env.SHOW_DEMO_ACCOUNTS === 'true';
  const pickRole = (role: string, pred: (u: (typeof db.users)[number]) => boolean = () => true) => db.users.find((u) => u.role === role && pred(u));
  const demo = [
    pickRole('salesman', (u) => u.areaId === 'A3'),
    pickRole('supervisor', (u) => u.areaId === 'A3'),
    pickRole('asm', (u) => u.areaId === 'A3'),
    pickRole('rsm', (u) => u.regionId === 'R2'),
    pickRole('nsm'),
    pickRole('admin'),
  ].filter((u) => showDemo && u).map((u) => ({ username: u!.username, label: ROLE_LABEL[u!.role], name: u!.name }));
  return (
    <main className="login-page">
      <section className="login-brand-panel">
        <Image src="/himalaya-logo.png" alt="Himalaya Wellness" width={172} height={63} priority />
        <div>
          <p className="section-kicker">Himalaya Indonesia</p>
          <h1>Sales Activity &amp; Coaching Monitor</h1>
          <p className="lede">Pantau achievement harian, aktivitas Go-to-Market, dan coaching yang accountable — sinyal dini sebelum akhir bulan.</p>
        </div>
        <div className="login-modules">
          <span><b>Sales tracking</b>Target vs actual, run rate & projected per area</span>
          <span><b>Go-to-Market</b>To-do, quick log, action plan & opportunity</span>
          <span><b>Coaching</b>Checklist coach × coached, action plan terukur</span>
          <span><b>Early warning</b>TOP outlet, focus SKU & area at risk</span>
        </div>
      </section>
      <section className="login-form-panel">
        <LoginForm demo={demo} demoPassword={showDemo ? demoPassword() : undefined} />
        <small className="login-foot">Himalaya Indonesia · Sistem Internal</small>
      </section>
    </main>
  );
}
