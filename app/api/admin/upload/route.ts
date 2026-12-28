import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth.ts';
import { can } from '@/lib/permissions.ts';
import { audit, mutateDb } from '@/lib/store.ts';
import { importSales, importTargets, parseCsv } from '@/lib/csv.ts';
import { runAlerts } from '@/lib/alerts.ts';
import { today } from '@/lib/dates.ts';

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user || !can.admin(user)) return NextResponse.json({ error: 'Hanya Trade Marketing.' }, { status: 403 });
  const form = await request.formData();
  const kind = String(form.get('kind'));
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'File wajib.' }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'Maksimal 10 MB.' }, { status: 413 });
  const rows = parseCsv(await file.text());
  const result = await mutateDb((db) => {
    const r = kind === 'targets' ? importTargets(db, rows) : importSales(db, rows);
    if (r.imported) {
      audit(db, { userId: user.id, entity: 'upload', entityId: kind, action: 'import', detail: `${file.name}: ${r.imported} baris` });
      runAlerts(db, today());
    }
    return r;
  });
  return NextResponse.json(result, { status: result.imported ? 200 : 422 });
}
