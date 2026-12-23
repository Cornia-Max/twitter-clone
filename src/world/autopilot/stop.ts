import { bus } from '@/kernel/bus';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { usd } from '@/world/money';
import { closeAsks, letDecide } from './asks';
import { cashOf } from './cash';
import { goodLimits } from './limits';
import { forget, lookIn } from './look';
import { isSign, showSign, tell } from './notice';
import { canUndo, undoIt } from './registry';
import { autopilot, changeLine, changePilot, lineOf, pilotOf, running } from './state';
import { planDay } from './daily';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Limits, LogLine } from './types';

/* On, off, and taking back. Off is one step that happens at once, before anything is awaited. */

export function startPilot(companyId: Id, name: string, limits: Limits): void {
  autopilot.set((s) => {
    const { rules = [], mine = [], handled = {}, ownDay, seenAt } = s.pilots[companyId] ?? {};
    s.pilots[companyId] = {
      companyId,
      rules,
      mine,
      handled,
      ownDay,
      seenAt,
      wishes: {},
      ...limits,
      name,
      aim: limits.aim.trim(),
      on: true,
      run: newId('run'),
      since: clock.now()
    };
  });
  showSign();
  planDay(companyId);
  lookIn(companyId, 2 * SECOND);
}

/** What was set last time, otherwise what fits the company. */
export function limitsFor(companyId: Id): Limits {
  const known = pilotOf(companyId);
  if (!known) return goodLimits(cashOf(companyId));
  const { aim, perDecisionCents, perDayCents, perDealCents, areas, share, accept, free } = known;
  return { aim, perDecisionCents, perDayCents, perDealCents, areas, share, accept, free };
}

/** The one switch. On needs no form before it, off is the same as Stop. Returns what to tell the player. */
export function turn(companyId: Id, name: string, on: boolean): string {
  if (!on) return stopPilot(companyId);
  if (!pilotOf(companyId)?.on) startPilot(companyId, name, limitsFor(companyId));
  return `Autopilot runs ${name} now. It reads what came in.`;
}

export const setLimits = (companyId: Id, change: Partial<Limits>): void => {
  changePilot(companyId, (p) => void Object.assign(p, change));
  showSign();
};

/** "Accept by itself", also before it was ever turned on. What is open is gone through at once, the oldest first. */
export function setAccept(companyId: Id, name: string, accept: boolean): void {
  if (!pilotOf(companyId))
    autopilot.set((s) => {
      s.pilots[companyId] = {
        companyId,
        name,
        ...limitsFor(companyId),
        rules: [],
        mine: [],
        handled: {},
        wishes: {},
        on: false,
        run: newId('off'),
        since: clock.now()
      };
    });
  setLimits(companyId, { accept });
  if (!accept) return;
  for (const { id, status, companyId: of } of [...autopilot.get().asks].reverse())
    if (of === companyId && status === 'open') letDecide(id);
}

const clockOf = (at: number): string => inHomeTime(at, { hour: 'numeric', minute: '2-digit' });
/** 'Paid $120.00 to Hetzner (2:14 PM)' */
const short = (l: LogLine): string =>
  `${l.what}${l.cents && !l.what.includes('$') ? ` ${usd(l.cents)}` : ''} (${l.title.split(': ')[0]}, ${clockOf(l.doneAt ?? l.at)})`;

function partingOf(lines: LogLine[], calledOff: number): string {
  const first =
    calledOff > 0 ? `${calledOff === 1 ? 'One thing was' : `${calledOff} things were`} called off. ` : '';
  if (!lines.length) return `${first}Nothing went out in the last 24 hours that you cannot take back.`;
  const shown = lines.slice(0, 4).map(short).join('; ');
  return `${first}Already out and not to be taken back: ${shown}${lines.length > 4 ? `, and ${lines.length - 4} more in the log` : ''}.`;
}

export function stopPilot(companyId: Id): string {
  const pilot = pilotOf(companyId);
  if (!pilot?.on) return pilot?.parting ?? '';
  const now = clock.now();
  const { run, since } = pilot;
  const planned = autopilot.get().log.filter((l) => l.companyId === companyId && l.status === 'planned');
  autopilot.set((s) => {
    const p = s.pilots[companyId];
    Object.assign(p, { on: false, run: newId('off'), stoppedAt: now, quiet: undefined });
    for (const line of s.log)
      if (line.companyId === companyId && line.status === 'planned') {
        line.status = 'called_off';
        // What was called off is not made up for later.
        p.handled[line.matter] = line.stamp;
      }
  });
  forget(companyId);
  for (const { id } of planned) cancelTask(`autopilot.do:${id}`);
  cancelTask(`autopilot.day:${companyId}`);
  closeAsks(companyId);
  let called = planned.length;
  const out: LogLine[] = [];
  for (const line of autopilot.get().log) {
    if (line.companyId !== companyId || line.status !== 'done' || line.act === 'spam') continue;
    if (line.run !== run || line.at < since) continue;
    // A mail that is still in its last seconds never leaves.
    if (line.undo?.kind === 'mail' && undoIt(line.undo)) {
      changeLine(line.id, { status: 'called_off', undo: undefined });
      called++;
    } else if (!canUndo(line.undo) && now - (line.doneAt ?? line.at) < DAY) out.push(line);
  }
  const parting = partingOf(out, called);
  changePilot(companyId, (p) => void (p.parting = parting));
  showSign();
  tell(companyId, 'Autopilot has stopped', parting);
  return parting;
}
export const stopAll = (): void => running().forEach(({ companyId }) => stopPilot(companyId));

/* ----------------------------------------------------- taking back ----------------------------------------------- */

/** Calls off what is planned, or takes back what was done where that is really possible. */
export function takeBack(lineId: Id): boolean {
  const line = lineOf(lineId);
  if (line?.status === 'planned') {
    cancelTask(`autopilot.do:${lineId}`);
    changeLine(lineId, { status: 'called_off' });
    return true;
  }
  if (line?.status !== 'done' || !line.undo || !undoIt(line.undo)) return false;
  changeLine(lineId, { status: 'taken_back', cents: 0 });
  return true;
}
export const mayTakeBack = (line: LogLine): boolean =>
  line.status === 'planned' || (line.status === 'done' && canUndo(line.undo));

export function addRule(companyId: Id, text: string, from: 'player' | 'taught' = 'player'): void {
  const words = text.trim();
  if (!words) return;
  changePilot(companyId, (p) => {
    if (p.rules.some((r) => r.text.toLowerCase() === words.toLowerCase())) return;
    p.rules.push({ id: newId('rule'), text: words, from, at: clock.now() });
  });
}
export const dropRule = (companyId: Id, id: Id): void =>
  changePilot(companyId, (p) => void (p.rules = p.rules.filter((r) => r.id !== id)));

/**
 * "I would have done it differently." What can still be taken back is, the lesson becomes a rule, and the matter is
 * decided once more as long as it is open.
 */
export function teach(lineId: Id, text: string): 'again' | 'noted' {
  const line = lineOf(lineId);
  const words = text.trim();
  if (!line || !words) return 'noted';
  const back = takeBack(lineId) || line.status !== 'done';
  changeLine(lineId, { taught: words });
  addRule(line.companyId, words, 'taught');
  if (!back || !pilotOf(line.companyId)?.on) return 'noted';
  changePilot(line.companyId, (p) => {
    delete p.handled[line.matter];
    p.wishes[line.matter] = words;
    if (line.matter.startsWith('own:')) delete p.ownDay;
  });
  lookIn(line.companyId, 1000);
  return 'again';
}

export const keepMine = (companyId: Id, id: Id, label: string, on: boolean): void =>
  changePilot(companyId, (p) => {
    p.mine = p.mine.filter((one) => one.id !== id);
    if (on) p.mine.push({ id, label });
  });

export const startStop = (): Unsubscribe[] => [
  bus.on('notification.action', ({ item, action }) => {
    if (action === 'stop' && isSign(item.group)) stopPilot(item.group!.split(':').slice(2).join(':'));
  })
];
