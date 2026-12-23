import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { dismissNotifications, notify } from '@/world/comms';
import { judge } from './limits';
import { lookIn, ownMatter, plan, write } from './look';
import { HOME, pathOf } from './notice';
import { matterOf } from './registry';
import { askOf, autopilot, changeLine, changePilot, pilotOf, usedToday } from './state';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { Ask, Choice, Matter, Pilot } from './types';

/*
 * What it does not decide alone. One question per matter; nobody answering is an answer too, and then only what neither
 * costs nor binds may happen.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'autopilot.askdue': { askId: Id };
  }
}

const groupOf = (askId: Id): string => `autopilot:ask:${askId}`;
const LEAVE: Choice = { id: 'leave', label: 'Leave it', acts: [] };

const change = (id: Id, patch: Partial<Ask>): void =>
  autopilot.set((s) => {
    const ask = s.asks.find((a) => a.id === id);
    if (ask) Object.assign(ask, patch);
  });

export function createAsk(
  pilot: Pilot,
  matter: Matter,
  input: {
    because: string;
    why: string;
    cents: Cents;
    would: Omit<Choice, 'id'>;
    held?: string;
    careful?: Omit<Choice, 'id'> | null | false;
  }
): Ask {
  const now = clock.now();
  const would = { ...input.would, label: input.would.label.replace(/[.\s]+$/, '') };
  const choices: Choice[] = [{ id: 'would', ...would }];
  if (input.careful && input.careful.label !== input.would.label)
    choices.push({ id: 'careful', ...input.careful });
  choices.push(LEAVE);
  // Early enough that an answer still counts.
  const dueAt = Math.min(
    now + DAY,
    Math.max(now + HOUR, matter.dueAt ? matter.dueAt - 2 * HOUR : Number.POSITIVE_INFINITY)
  );
  const ask: Ask = {
    id: newId('ask'),
    companyId: pilot.companyId,
    run: pilot.run,
    at: now,
    title: matter.title,
    what: (matter.story || matter.theirs || '').replace(/\s+/g, ' ').trim().slice(0, 600),
    why: input.why,
    because: input.because,
    ...(input.held && { held: input.held }),
    choices,
    careful: choices.some(({ id }) => id === 'careful') ? 'careful' : undefined,
    dueAt,
    matter: matter.id,
    stamp: matter.stamp,
    area: matter.area,
    actorId: matter.actorId,
    cents: input.cents,
    app: matter.app,
    path: matter.path,
    status: 'open'
  };
  autopilot.set((s) => void s.asks.unshift(ask));
  schedule('autopilot.askdue', { askId: ask.id }, { at: dueAt, key: `autopilot.askdue:${ask.id}` });
  notify({
    appId: HOME,
    title: `${pilot.name}: ${matter.title}`,
    body: `I would: ${would.label}. ${input.why} ${input.because} By ${inHomeTime(dueAt, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`,
    path: `${pathOf(pilot.companyId)}?ask=${ask.id}`,
    group: groupOf(ask.id),
    actions: choices.map(({ id, label }) => ({ id, label }))
  });
  return ask;
}

function close(id: Id, patch: Partial<Ask>): void {
  change(id, patch);
  cancelTask(`autopilot.askdue:${id}`);
  dismissNotifications(({ group }) => group === groupOf(id));
}

/** The matter as the list wants it, as long as it still is there. */
const still = async (pilot: Pilot, ask: Ask): Promise<Matter | undefined> =>
  ask.matter.startsWith('own:') ? ownMatter(pilot, ask.stamp) : matterOf(pilot, ask.matter);

/** Puts what was chosen on the list. `approved`: the player said so, and no limit counts any more. */
async function follow(ask: Ask, choice: Choice, approved: boolean): Promise<void> {
  const pilot = pilotOf(ask.companyId);
  if (!pilot) return;
  const matter = await still(pilot, ask);
  const line = { label: choice.label, why: approved ? 'You decided it.' : ask.why, act: { id: 'leave' } };
  const place = matter ?? { ...ask, id: ask.matter };
  if (!choice.acts.length)
    return void write(pilot, place, line, { status: 'left', input: {}, cents: 0, approved });
  const steps = choice.acts.flatMap(({ act: id, input }) => {
    const act = matter?.acts.find((a) => a.id === id);
    // What they tapped is their own word: on the phone it counts like that.
    const own = approved && id === 'ring' ? { ...input, wish: input.text } : input;
    return act ? [{ d: { ...line, act }, input: own, cents: act.cents?.(input) ?? 0 }] : [];
  });
  if (!matter || steps.length < choice.acts.length)
    return void write(pilot, place, line, {
      status: 'failed',
      input: {},
      cents: 0,
      note: 'It was settled in the meantime.'
    });
  // They have written again since: what was chosen may no longer fit.
  if (matter.stamp !== ask.stamp) {
    changePilot(ask.companyId, (p) => {
      delete p.handled[ask.matter];
      if (approved) p.wishes[ask.matter] = `They chose "${choice.label}" before the newest message came.`;
    });
    return lookIn(ask.companyId, 1000);
  }
  // What it had meant to write after the call, "before we can decide", no longer fits their word.
  if (approved && ask.matter.startsWith('call:'))
    for (const { id, matter: of, status } of autopilot.get().log)
      if (of === ask.matter && status === 'planned')
        changeLine(id, { status: 'called_off', note: 'You have decided it.' });
  plan(pilot, matter, steps, { approved });
}

export async function answerAsk(id: Id, choiceId: string): Promise<void> {
  const ask = askOf(id);
  const choice = ask?.choices.find((c) => c.id === choiceId);
  if (ask?.status !== 'open' || !choice) return;
  close(id, { status: 'answered', answer: choice.label });
  await follow(ask, choice, true);
}

/** The player says in their own words what is to be done. */
export function answerFreely(id: Id, text: string): void {
  const ask = askOf(id);
  const words = text.trim();
  if (ask?.status !== 'open' || !words) return;
  close(id, { status: 'answered', answer: words });
  changePilot(ask.companyId, (p) => {
    p.wishes[ask.matter] = words;
    delete p.handled[ask.matter];
  });
  lookIn(ask.companyId, 1000);
}

/** The player gives one question back: this once it decides what it would have asked about. */
export function letDecide(id: Id): void {
  const ask = askOf(id);
  if (ask?.status !== 'open') return;
  close(id, { status: 'answered', answer: 'Autopilot decides' });
  changePilot(ask.companyId, (p) => {
    (p.given ??= {})[ask.matter] = ask.stamp;
    delete p.handled[ask.matter];
    if (ask.matter.startsWith('own:')) delete p.ownDay;
  });
  lookIn(ask.companyId, 1000);
}

/** The company was taken out of its hands: what it wanted to know is of no use any more. */
export function closeAsks(companyId: Id): void {
  for (const { id, status, companyId: of } of autopilot.get().asks)
    if (status === 'open' && of === companyId) close(id, { status: 'called_off' });
}

async function lapse(id: Id): Promise<void> {
  const ask = askOf(id);
  const pilot = ask && pilotOf(ask.companyId);
  if (ask?.status !== 'open' || !pilot?.on) return;
  const careful = ask.choices.find((c) => c.id === ask.careful);
  const matter = careful && (await still(pilot, ask));
  if (askOf(id)?.status !== 'open') return;
  const fine =
    !!matter &&
    careful!.acts.every(({ act: actId, input }) => {
      const act = matter.acts.find((a) => a.id === actId);
      return (
        !!act &&
        !act.cents &&
        !act.binds &&
        judge({ ...pilot, mine: [] }, usedToday(pilot.companyId), {
          matter: { ...matter, theirs: '' },
          act,
          input,
          kind: 'routine',
          costsUsd: 0,
          comesIn: false,
          sure: true
        }).go === 'do'
      );
    });
  close(id, { status: 'lapsed', answer: fine ? careful!.label : undefined });
  if (fine)
    return follow({ ...ask, why: 'You did not answer in time, so I took the careful way.' }, careful!, false);
  write(
    pilot,
    { ...ask, id: ask.matter },
    {
      label: 'Nothing done',
      why: 'You did not answer in time, so I left it as it is.',
      act: { id: 'leave' }
    },
    { status: 'left', input: {}, cents: 0 }
  );
}

export const startAsks = (): Unsubscribe[] => [
  onTask('autopilot.askdue', ({ askId }) => lapse(askId)),
  bus.on('notification.action', ({ item, action }) => {
    if (item.group?.startsWith('autopilot:ask:')) void answerAsk(item.group.slice(14), action);
  })
];
