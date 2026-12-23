import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type {} from '@/contracts/events';
import type { Company, Employee } from '@/contracts/company';
import type { Id } from '@/contracts/common';

export const companies = createSlice('companies', () => ({
  items: {} as Record<Id, Company>,
  currentId: null as Id | null,
  employees: {} as Record<Id, Employee>
}));

export function currentCompany(): Company | null {
  const { items, currentId } = companies.get();
  return currentId ? (items[currentId] ?? null) : null;
}

export const useCompany = (): Company | null =>
  companies.use(({ items, currentId }) => ({ company: currentId ? (items[currentId] ?? null) : null }))
    .company;

/** The company of the player's own behind an actor: its mind carries its id with 'co:' in front. */
export function founded(actorId: Id): Company | undefined {
  const company = companies.get().items[actorId.replace(/^co:/, '')];
  return company?.status === 'dissolved' ? undefined : company;
}

/** Adds or replaces a company and tells the world. The first one becomes the current one. */
export function saveCompany(
  company: Company,
  event: 'filed' | 'incorporated' | 'updated' | 'bankruptcy' | 'dissolved' = 'updated'
): void {
  const previous = companies.get().items[company.id];
  companies.set((s) => {
    s.items[company.id] = company;
    s.currentId ??= company.id;
  });
  bus.emit('company.changed', { company, event, previous });
}

export const activeEmployees = (): Employee[] =>
  Object.values(companies.get().employees).filter(
    ({ status }) => status === 'active' || status === 'on_leave'
  );

export const useEmployees = (): Employee[] =>
  companies.use(({ employees }) =>
    Object.values(employees).filter(({ status }) => status === 'active' || status === 'on_leave')
  );

/** Someone's first day. They need a remembered actor (src/world/actors.ts) before this. */
export function employ(employee: Employee): void {
  companies.set((s) => void (s.employees[employee.id] = { ...employee, status: 'active' }));
  bus.emit('employee.joined', companies.get().employees[employee.id]);
}

export function endEmployment(id: Id, reason: 'resigned' | 'fired', note?: string): void {
  if (!companies.get().employees[id]) return;
  companies.set((s) => {
    s.employees[id].status = reason;
    s.employees[id].endedAt = clock.now();
  });
  bus.emit('employee.left', { employee: companies.get().employees[id], reason, note });
}

/** Combined strength of the team in a skill, with diminishing returns: 0 nobody, ~1 one expert, ~2.5 a real team. */
export function teamSkill(skill: string): number {
  const total = activeEmployees()
    .filter(({ status }) => status === 'active')
    .reduce((sum, { skills, morale }) => sum + (skills[skill] ?? 0) * (0.5 + morale / 2), 0);
  return Math.log2(1 + total) * 1.2;
}
