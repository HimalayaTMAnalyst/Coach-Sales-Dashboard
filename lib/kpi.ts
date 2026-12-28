// KPI formulas from the PRD ("Formula KPI"). All run-rate math uses EFFECTIVE working days.
// T = monthly target, A = actual MTD, d = working days elapsed, D = total working days.

import type { Calendar, Settings } from './types.ts';
import { daysInPeriod, parseYmd } from './dates.ts';

export function isWorkingDay(date: string, calendar: Calendar): boolean {
  const dow = parseYmd(date).getDay();
  if (dow === 0) return false;
  if (dow === 6 && !calendar.workSaturday) return false;
  return !calendar.holidays.includes(date);
}

export function workingDays(period: string, calendar: Calendar): string[] {
  return daysInPeriod(period).filter((d) => isWorkingDay(d, calendar));
}

/** d — working days whose data is in (dates <= dataAsOf). */
export function elapsedWorkingDays(period: string, dataAsOf: string, calendar: Calendar): number {
  return workingDays(period, calendar).filter((d) => d <= dataAsOf).length;
}

export type AreaStatus = 'on_track' | 'at_risk' | 'off_track' | 'pending';

export interface Kpi {
  target: number;
  actual: number;
  achievementPct: number;
  gap: number;
  runRate: number;
  requiredRunRate: number;
  projected: number;
  projectedPct: number;
  elapsed: number;
  total: number;
  status: AreaStatus;
}

export function computeKpi(T: number, A: number, d: number, D: number, settings: Pick<Settings, 'onTrackPct' | 'atRiskPct' | 'statusFromWorkday'>): Kpi {
  const remaining = Math.max(D - d, 0);
  const runRate = d > 0 ? A / d : 0;
  const gap = T - A;
  const requiredRunRate = remaining > 0 ? Math.max(gap, 0) / remaining : 0;
  const projected = A + runRate * remaining;
  const achievementPct = T > 0 ? (A / T) * 100 : 0;
  const projectedPct = T > 0 ? (projected / T) * 100 : 0;
  return {
    target: T,
    actual: A,
    achievementPct,
    gap,
    runRate,
    requiredRunRate,
    projected,
    projectedPct,
    elapsed: d,
    total: D,
    status: statusFor(projectedPct, d, settings),
  };
}

export function statusFor(projectedPct: number, d: number, settings: Pick<Settings, 'onTrackPct' | 'atRiskPct' | 'statusFromWorkday'>): AreaStatus {
  if (d < settings.statusFromWorkday) return 'pending';
  if (projectedPct >= settings.onTrackPct) return 'on_track';
  if (projectedPct >= settings.atRiskPct) return 'at_risk';
  return 'off_track';
}

export const STATUS_LABEL: Record<AreaStatus, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  off_track: 'Off track',
  pending: 'Belum dinilai',
};

export function fmtIdr(value: number, compact = true): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (!compact) return `${sign}Rp ${Math.round(abs).toLocaleString('en-US')}`;
  // English units: B (billion), Mn (million), K (thousand), decimal point.
  if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 })} B`;
  if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} Mn`;
  if (abs >= 1e3) return `${sign}Rp ${(abs / 1e3).toLocaleString('en-US', { maximumFractionDigits: 0 })} K`;
  return `${sign}Rp ${Math.round(abs)}`;
}

export function fmtPct(value: number, digits = 1): string {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}
