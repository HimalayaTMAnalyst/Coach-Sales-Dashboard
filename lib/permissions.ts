// Permission matrix. Two login roles:
//  - Trade Marketing (tm): national, sees & manages everything (incl. admin / master data).
//  - BRM (brm): one account per region; writes all activity, coaching and plans for the region's salesmen.
// Salesmen are master data (targets, outlets, activities) and cannot log in.

import type { Database, Role, User } from './types.ts';

export const ROLE_LABEL: Record<Role, string> = {
  tm: 'Trade Marketing',
  brm: 'BRM',
  salesman: 'Salesman',
};

/** Region whose manager is the NSM (National Sales Manager) instead of a BRM: Pusat (Key Account). */
export const NSM_REGION = 'R-PST';

/** Job title as shown: the Pusat manager is the NSM, other regional managers are BRMs. */
export function roleLabel(u: { role: Role; regionId?: string | null }): string {
  return u.role === 'brm' && u.regionId === NSM_REGION ? 'NSM' : ROLE_LABEL[u.role];
}

const MANAGERS: Role[] = ['tm', 'brm'];

export const can = {
  login: (u: User) => MANAGERS.includes(u.role),
  createActivity: (u: User) => MANAGERS.includes(u.role),
  createCoaching: (u: User) => MANAGERS.includes(u.role),
  /** BRMs are coached by TM and give their own feedback; salesmen's answers are entered by their BRM. */
  receiveCoaching: (u: User) => u.role === 'brm',
  viewDashboard: (u: User) => MANAGERS.includes(u.role),
  admin: (u: User) => u.role === 'tm',
  quickLog: (u: User) => MANAGERS.includes(u.role),
  /** TM sees every region and can switch between them. */
  allRegions: (u: User) => u.role === 'tm',
};

/** User ids visible to `user`: self plus every descendant (TM sees all). */
export function scopeUserIds(db: Database, user: User): Set<string> {
  if (user.role === 'tm') return new Set(db.users.map((u) => u.id));
  const ids = new Set([user.id]);
  let frontier = [user.id];
  while (frontier.length) {
    const next = db.users.filter((u) => u.managerId && frontier.includes(u.managerId)).map((u) => u.id);
    next.forEach((id) => ids.add(id));
    frontier = next;
  }
  return ids;
}

export function scopeSalesmen(db: Database, user: User): Set<string> {
  const ids = scopeUserIds(db, user);
  return new Set(db.users.filter((u) => u.role === 'salesman' && ids.has(u.id)).map((u) => u.id));
}

export function scopeRegionIds(db: Database, user: User): Set<string> {
  if (user.role === 'tm') return new Set(db.regions.map((r) => r.id));
  return new Set(user.regionId ? [user.regionId] : []);
}

export function scopeAreaIds(db: Database, user: User): Set<string> {
  const regions = scopeRegionIds(db, user);
  return new Set(db.areas.filter((a) => regions.has(a.regionId)).map((a) => a.id));
}

/** Users a coach may coach / assign work to: direct and indirect subordinates. */
export function subordinates(db: Database, user: User): User[] {
  const ids = scopeUserIds(db, user);
  ids.delete(user.id);
  return db.users.filter((u) => ids.has(u.id));
}

export function assignableUsers(db: Database, user: User): User[] {
  return [user, ...subordinates(db, user)];
}

/**
 * True when `user` may act on behalf of `targetId`: it is the user, or a salesman (no login) in the
 * user's scope — the BRM records the salesman's to-dos, feedback and action-plan progress.
 */
export function actsFor(db: Database, user: User, targetId: string): boolean {
  if (targetId === user.id) return true;
  const target = db.users.find((u) => u.id === targetId);
  return !!target && target.role === 'salesman' && scopeUserIds(db, user).has(targetId);
}
