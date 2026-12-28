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
    // DMA mode: actual sales come from the DMA sync only; uploading sales lines would mix sources.
    if (kind !== 'targets' && db.master === 'dma') return { imported: 0, replaced: 0, errors: ['Data sales diambil otomatis dari DMA (Sales Dashboard). Upload sales dinonaktifkan.'] };
    const r = kind === 'targets' ? importTargets(db, rows) : importSales(db, rows);
    // Real targets for the data month remove the * from targets and everything derived from them.
    if (kind === 'targets' && r.imported) db.dummy = { ...(db.dummy ?? { salesmen: true, focusSkus: true, operational: true, targets: true }), targets: false };
    if (r.imported) {
      audit(db, { userId: user.id, entity: 'upload', entityId: kind, action: 'import', detail: `${file.name}: ${r.imported} baris` });
      runAlerts(db, today());
    }
    return r;
  });
  return NextResponse.json(result, { status: result.imported ? 200 : 422 });
}
