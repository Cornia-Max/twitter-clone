import { DAY } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';
import type { Design, HallPlan, Listing, WorkTask } from '@/contracts/property';

/* The critical path of a building site. Pure: the same tasks and delays always give the same dates. */

type Draft = Pick<WorkTask, 'id' | 'title' | 'trade' | 'days' | 'after' | 'outside'>;

/** The works as a contractor plans them. Lead times: transformers and switchgear 2026, prefabricated modules as quoted. */
export function tasksFor(
  listing: Listing,
  plan: HallPlan,
  design: Design,
  { permitDays, utilityDays }: { permitDays: number; utilityDays: number }
): Draft[] {
  const { itKw, meterKw } = design;
  const boxes = plan.shape === 'containers';
  const land = listing.kind === 'land';
  const pace = (days: number): number => Math.max(2, Math.round(days * (plan.nightShifts ? 0.66 : 1)));
  const root = Math.sqrt(itKw / 1000);
  const list: (Draft | false)[] = [
    { id: 'design', title: 'Detailed design', trade: 'design', days: Math.round(18 + root * 26), after: [] },
    { id: 'permit', title: 'Permits', trade: 'permit', days: permitDays, after: ['design'] },
    {
      id: 'gear',
      title: 'Switchgear and UPS on order',
      trade: 'supply',
      days: Math.round(boxes ? 70 + root * 40 : 84 + root * 98),
      after: ['design']
    },
    {
      id: 'coolers',
      title: 'Coolers on order',
      trade: 'supply',
      days: Math.round((plan.cooling === 'liquid' ? 98 : 70) + root * 42),
      after: ['design']
    },
    design.generators.units > 0 && {
      id: 'engines',
      title: 'Generators on order',
      trade: 'supply',
      days: Math.round(design.generators.unitKw >= 1000 ? 340 : 56 + design.generators.unitKw * 0.18),
      after: ['design']
    },
    {
      id: 'ground',
      title: land ? 'Earthworks and foundations' : 'Clearing out, slab and openings',
      trade: 'civil',
      days: pace((land ? 32 : 14) + design.hallM2 * 0.025),
      after: ['permit'],
      outside: true
    },
    land &&
      !boxes && {
        id: 'shell',
        title: 'Shell and roof',
        trade: 'civil',
        days: pace(70 + design.hallM2 * 0.05),
        after: ['ground'],
        outside: true
      },
    {
      id: 'pads',
      title: 'Yard: pads, tanks, sound walls',
      trade: 'civil',
      days: pace(12 + design.yardM2 * 0.02),
      after: ['ground'],
      outside: true
    },
    boxes
      ? {
          id: 'fitout',
          title: 'Setting the modules',
          trade: 'civil',
          days: pace(5 + Math.ceil(plan.racks / 18) * 2),
          after: ['pads', 'gear'],
          outside: true
        }
      : {
          id: 'fitout',
          title: 'Raised floor, containment, fire protection',
          trade: 'civil',
          days: pace(18 + design.hallM2 * 0.035),
          after: [land ? 'shell' : 'ground']
        },
    {
      id: 'electrical',
      title: 'Switchgear, busbars and cables',
      trade: 'electrical',
      days: pace(16 + root * 34),
      after: ['gear', 'fitout']
    },
    {
      id: 'cooling',
      title: 'Coolers and pipework',
      trade: 'mechanical',
      days: pace(14 + root * 28),
      after: ['coolers', 'pads'],
      outside: true
    },
    design.generators.units > 0 && {
      id: 'power',
      title: 'Generators set and wired',
      trade: 'electrical',
      days: pace(7 + design.generators.units * 2),
      after: ['engines', 'pads'],
      outside: true
    },
    plan.solarKwp > 0 && {
      id: 'solar',
      title: 'Solar panels',
      trade: 'electrical',
      days: pace(6 + plan.solarKwp / 25),
      after: ['fitout'],
      outside: true
    },
    {
      id: 'fibre',
      title: `Fibre: ${plan.carriers} ${plan.carriers === 1 ? 'carrier digs' : 'carriers dig'}`,
      trade: 'fibre',
      days: 55 + plan.carriers * 14,
      after: ['permit'],
      outside: true
    },
    utilityDays > 0 && {
      id: 'utility',
      title: 'Connection by the utility',
      trade: 'utility',
      days: Math.ceil(utilityDays),
      after: []
    },
    {
      id: 'security',
      title: 'Cameras, doors, fire alarm',
      trade: 'electrical',
      days: pace(8 + plan.racks * 0.05),
      after: ['fitout']
    },
    {
      id: 'tests',
      title: 'Load tests',
      trade: 'testing',
      days: Math.round(7 + Math.sqrt(meterKw / 1000) * 9),
      after: ['electrical', 'cooling', 'power', 'security', 'fibre', 'utility']
    },
    { id: 'inspection', title: 'Final inspection', trade: 'permit', days: 4, after: ['tests'] }
  ];
  const all = list.filter((task): task is Draft => !!task);
  return all.map((task) => ({
    ...task,
    after: task.after.filter((id) => all.some((other) => other.id === id))
  }));
}

/** Days a task takes with everything that has happened to it. */
export const daysOf = (task: Pick<WorkTask, 'days' | 'delays'>): number =>
  task.days + task.delays.reduce((sum, { days }) => sum + days, 0);

/** Puts dates on the tasks. What is finished keeps its date; the rest follows from what it waits for. */
export function layOut(tasks: (Draft & Partial<WorkTask>)[], start: Ms): WorkTask[] {
  const done = new Map<string, WorkTask>();
  const visit = (id: string): WorkTask => {
    const known = done.get(id);
    if (known) return known;
    const draft = tasks.find((task) => task.id === id);
    if (!draft) throw new Error(`No task ${id}`);
    const { delays = [] } = draft;
    const startAt = draft.startedAt ?? Math.max(start, ...draft.after.map((before) => visit(before).endAt));
    const task: WorkTask = {
      ...draft,
      delays,
      startAt,
      endAt: draft.doneAt ?? startAt + daysOf({ days: draft.days, delays }) * DAY
    };
    done.set(id, task);
    return task;
  };
  const laid = tasks.map(({ id }) => visit(id));
  // Backwards: what may not slip by an hour without moving the end.
  const end = Math.max(...laid.map(({ endAt }) => endAt));
  const latest = new Map<string, Ms>();
  const lastOf = (task: WorkTask): Ms => {
    const known = latest.get(task.id);
    if (known !== undefined) return known;
    const followers = laid.filter(({ after }) => after.includes(task.id));
    const last = Math.min(end, ...followers.map((next) => lastOf(next) - (next.endAt - next.startAt)));
    latest.set(task.id, last);
    return last;
  };
  return laid.map((task) => ({ ...task, critical: lastOf(task) - task.endAt < 60_000 }));
}
export const finishOf = (tasks: WorkTask[]): Ms => Math.max(...tasks.map(({ endAt }) => endAt));

/** Share of the work that is done at a moment, by days of work. */
export function progressAt(tasks: WorkTask[], at: Ms): number {
  const total = tasks.reduce((sum, task) => sum + daysOf(task), 0);
  const done = tasks.reduce((sum, task) => sum + daysOf(task) * partOf(task, at), 0);
  return total ? done / total : 0;
}
export const partOf = ({ startAt, endAt, doneAt }: WorkTask, at: Ms): number =>
  doneAt !== undefined && doneAt <= at
    ? 1
    : Math.min(1, Math.max(0, (at - startAt) / Math.max(1, endAt - startAt)));
