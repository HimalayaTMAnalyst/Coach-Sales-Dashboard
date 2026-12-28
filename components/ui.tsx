import Link from 'next/link';
import { AlertTriangle, CheckCircle2, CircleDashed, Clock3, XCircle, Inbox } from 'lucide-react';
import type { AreaStatus } from '@/lib/kpi.ts';
import { STATUS_LABEL } from '@/lib/kpi.ts';

/** Small * after a value that is still placeholder data (target, salesman split, …); the title says why. */
export function Dummy({ on = true, why = 'Data dummy / contoh — belum dari sumber resmi' }: { on?: boolean; why?: string }) {
  return on ? <sup className="dummy-mark" title={why} aria-label="(data dummy)">*</sup> : null;
}

/** Footnote for a page that shows starred values. */
export function DummyNote({ show, children }: { show: boolean; children?: React.ReactNode }) {
  return show ? <p className="dummy-note"><sup className="dummy-mark">*</sup> {children ?? 'Data dummy / contoh (target, pembagian salesman, dll.). Angka sales aktual dari DMA.'}</p> : null;
}

/** Status is never colour-only: icon + label + colour (dataviz rule). */
export function StatusBadge({ status, dummy }: { status: AreaStatus; dummy?: boolean }) {
  const Icon = status === 'on_track' ? CheckCircle2 : status === 'at_risk' ? AlertTriangle : status === 'off_track' ? XCircle : CircleDashed;
  return <span className={`status ${status}`}><Icon aria-hidden />{STATUS_LABEL[status]}{dummy && <Dummy why="Status dihitung dari target dummy" />}</span>;
}

export type WorkBadge = 'not_started' | 'in_progress' | 'done' | 'overdue' | 'waiting' | 'aligned' | 'clarify' | 'closed' | 'info';
const WORK_LABEL: Record<WorkBadge, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
  overdue: 'Overdue',
  waiting: 'Menunggu feedback',
  aligned: 'Aligned',
  clarify: 'Perlu klarifikasi',
  closed: 'Closed',
  info: 'Info',
};
export function Badge({ kind, label }: { kind: WorkBadge; label?: string }) {
  const Icon = kind === 'done' || kind === 'aligned' ? CheckCircle2 : kind === 'overdue' || kind === 'clarify' ? AlertTriangle : kind === 'in_progress' || kind === 'waiting' ? Clock3 : CircleDashed;
  return <span className={`status ${kind}`}><Icon aria-hidden />{label ?? WORK_LABEL[kind]}</span>;
}

export function KpiCard({ label, value, note, icon, tone, lead, href, dummy }: { label: string; value: string; note?: string; icon?: React.ReactNode; tone?: 'amber' | 'red'; lead?: boolean; href?: string; dummy?: boolean }) {
  const body = <>
    <div className="kpi-head"><span>{label}<Dummy on={!!dummy} /></span>{icon && <span className="mini-icon">{icon}</span>}</div>
    <strong>{value}</strong>
    {note && <small>{note}</small>}
  </>;
  const cls = `kpi-card ${tone ?? ''} ${lead ? 'lead' : ''}`;
  return href ? <Link className={cls} href={href}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function Bar({ pct, tone, marker }: { pct: number; tone?: string; marker?: number }) {
  return <div className="bar-track" role="presentation">
    <div className={`bar-fill ${tone ?? ''}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    {marker !== undefined && <span className="marker" style={{ left: `${Math.max(0, Math.min(100, marker))}%` }} />}
  </div>;
}

export function Progress({ value }: { value: number }) {
  return <div className="progress-line"><Bar pct={value} tone={value >= 100 ? '' : value >= 50 ? '' : 'amber'} /><b>{value}%</b></div>;
}

export function Empty({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return <div className="empty">{icon ?? <Inbox size={26} />}{children}</div>;
}

export function Panel({ title, sub, action, children, className, id }: { title?: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`panel ${className ?? ''}`}>
    {(title || action) && <div className="panel-head"><div>{title && <h3>{title}</h3>}{sub && <p>{sub}</p>}</div>{action}</div>}
    {children}
  </section>;
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'HM';
}
