'use client';

import { Printer } from 'lucide-react';

/** ST-07 PDF export via the browser's "Save as PDF" (print stylesheet hides chrome). */
export function PrintButton() {
  return <button className="btn sm" onClick={() => window.print()}><Printer />PDF</button>;
}
