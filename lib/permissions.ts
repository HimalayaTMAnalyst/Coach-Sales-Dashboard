// Permission matrix from the PRD ("User & role permission").
// Rule: coaches (Supervisor, ASM, RSM) create activities & coaching; coached only give feedback.

import type { Database, Role, User } from './types.ts';

export const ROLE_LABEL: Record<Role, string> = {
  salesman: 'Salesman',
  supervisor: 'Sales Supervisor',
  asm: 'Area Sales Manager',
  rsm: 'Regional Sales Manager',
  nsm: 'National Sales Manager',
  admin: 'Admin Sales Ops',
};

const COACH_ROLES: Role[] = ['supervisor', 'asm', 'rsm'];

export const can = {
  createActivity: (u: User) => COACH_ROLES.includes(u.role),
  createCoaching: (u: User) => COACH_ROLES.includes(u.role),
  /** Feedback is possible for anyone who can be coached (salesman, supervisor, ASM, RSM). */
  receiveCoaching: (u: User) => ['salesman', 'supervisor', 'asm', 'rsm'].includes(u.role),
  viewDashboard: (u: User) => u.role !== 'salesman',
  fullDashboard: (u: User) => ['asm', 'rsm', 'nsm', 'admin'].includes(u.role),
  admin: (u: User) => u.role === 'admin',
  /** Can log activity results (assigned to-dos for salesman; ad-hoc for coaches). */
  quickLog: (u: User) => ['salesman', 'supervisor', 'asm', 'rsm'].includes(u.role),
};

/** User ids visible to `user`: self plus every descendant in the hierarchy (national roles see all). */
export function scopeUserIds(db: Database, user: User): Set<string> {
  if (user.role === 'nsm' || user.role === 'admin') return new Set(db.users.map((u) => u.id));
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

export function scopeAreaIds(db: Database, user: User): Set<string> {
  if (user.role === 'nsm' || user.role === 'admin') return new Set(db.areas.map((a) => a.id));
  if (user.role === 'rsm') return new Set(db.areas.filter((a) => a.regionId === user.regionId).map((a) => a.id));
  return new Set(user.areaId ? [user.areaId] : []);
}

/** Users a coach may coach / assign work to: direct and indirect subordinates. */
export function subordinates(db: Database, user: User): User[] {
  const ids = scopeUserIds(db, user);
  ids.delete(user.id);
  return db.users.filter((u) => ids.has(u.id));
}

/** PIC may be any internal user (PRD default v1), but we limit pickers to the coach's scope + self. */
export function assignableUsers(db: Database, user: User): User[] {
  return [user, ...subordinates(db, user)];
}
