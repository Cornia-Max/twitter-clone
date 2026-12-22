import { clock, DAY } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { controls } from '../holdings';
import { oneLine } from '@/brain/quote';
import { grantPowers, NOT_DONE } from '../powers';
import { gripOf, modeOf } from './grips';
import { describe, lift, pull } from './hold';
import { hasGrip, isMine, meantBy, nameOf, neighbours, reachOver } from './reach';
import { holdsBy, levers } from './state';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '../powers';
import type { Reach } from './reach';

/** So seldom does one of the others begin by itself. */
export const REST = 5 * DAY;
export const mayBegin = (now = clock.now()): boolean => {
  const { begunAt, fights } = levers.get();
  return (
    now - begunAt > REST &&
    !fights.some((one) => !one.over && now - one.at < 30 * DAY && !isMine(one.a) && !isMine(one.b))
  );
};

/** What fits a few lines: every kind of thing they hold once, with those who need it. */
export function summary(reaches: Reach[], most = 9): string {
  const byGrip = Map.groupBy(reaches, ({ grip }) => grip);
  return [...byGrip]
    .slice(0, most)
    .map(
      ([id, list]) =>
        `${id} = ${gripOf(id).name} (${gripOf(id)
          .modes.map((mode) => `${mode.id}: ${mode.what}`)
          .join('; ')}) for ${[...new Set(list.map(({ target }) => target.name))].slice(0, 6).join(', ')}`
    )
    .join(' | ');
}

const FORM =
  'text, six parts with | between them: "company or product | what, one of the words before = | how, one of the words before the colon | days | what you say publicly | the real reason, which stays inside".';

function read(
  actor: Actor,
  text = ''
): { reach: Reach; mode: string; days: number; said: string; truth: string } | string {
  const [who = '', what = '', how = '', days = '', said = '', ...truth] = text
    .split('|')
    .map((part) => part.trim());
  const on = meantBy(who, actor.id);
  if (!on) return `nobody here is called ${who || 'that'}`;
  const wanted = `${what} ${how}`.toLowerCase();
  const reaches = reachOver(actor.id, on);
  const reach =
    reaches.find(({ grip }) => wanted.startsWith(grip)) ??
    reaches.find(({ grip }) => wanted.includes(gripOf(grip).name.toLowerCase()));
  if (!reach) return `${actor.name} holds nothing of that kind over ${nameOf(on)}`;
  if (said.length < 8) return 'say publicly why';
  return {
    reach,
    mode: modeOf(reach.grip, how.toLowerCase()).id,
    days: clamp(Math.round(Number.parseFloat(days)) || 14, 1, 365),
    said,
    truth: truth.join(' ')
  };
}

function gripPowers(actor: Actor): Power[] {
  if (!hasGrip(actor.id)) return [];
  const mine = controls(actor.id);
  if (!mine && !(actor.kind === 'org' && actor.simulatable)) return [];
  const powers: Power[] = [];
  const running = holdsBy(actor.id).filter(({ rule }) => !rule);
  // Few at a time and others tomorrow: whoever comes to mind today.
  const near = mine || mayBegin() ? neighbours(actor.id) : [];
  const day = Math.floor(clock.now() / DAY);
  const some = mine ? near : [...near].sort((a, b) => hash(`${a}${day}`) - hash(`${b}${day}`)).slice(0, 5);
  const reaches = some.flatMap((other) => reachOver(actor.id, other));
  if (reaches.length)
    powers.push({
      id: 'use_grip',
      when: mine ? 'ordered' : 'alone',
      what: `hold back from another company something it needs from ${actor.name}. ${
        mine
          ? 'It works from this moment.'
          : 'Rare and costly: it breaks trust, contracts and perhaps the law, one’s own customers are hit as well, and the other side hits back. Only for a reason weighty enough.'
      } ${summary(reaches)}. ${FORM}`,
      weight: 0.6,
      public: true,
      announces: true,
      allow: ({ text }) => {
        const wish = read(actor, text);
        return typeof wish === 'string' ? wish : true;
      },
      run: ({ text }, moment) => {
        const wish = read(actor, text);
        if (typeof wish === 'string') return `${NOT_DONE}${wish}`;
        const at = moment?.at ?? clock.now();
        const { reach, ...rest } = wish;
        const hold = pull({ ...reach, ...rest, by: actor.id, notice: rest.said, at });
        if (!mine) levers.set((s) => void (s.begunAt = at));
        return `${actor.name} acts against ${hold.onName}: ${describe(hold)}. Publicly: "${oneLine(hold.said)}"`;
      }
    });
  const letGo = mine ? running : running.filter(({ on }) => isMine(on));
  if (letGo.length)
    powers.push({
      id: 'let_go',
      when: mine ? 'ordered' : 'talk',
      what: `stop holding back what is held up now: ${letGo.map((one, i) => `${i + 1} = ${describe(one)} (${one.onName})`).join('; ')}. Works at once.${mine ? '' : ' Only when it really is in your own interest now, because of what they offer, promise or threaten.'} amount: its number. text: on what terms, one sentence.`,
      weight: 0.5,
      public: true,
      allow: ({ amount }) => (letGo[Math.round(amount ?? 1) - 1] ? true : 'name its number'),
      run: ({ amount, text }, moment) => {
        const one = letGo[Math.round(amount ?? 1) - 1];
        const at = moment?.at ?? clock.now();
        const done =
          one &&
          lift(one.id, `${actor.name} let go of it${text?.trim() ? `: ${text.trim()}` : ' by itself.'}`, at);
        return done
          ? `${actor.name} stopped holding up ${done.thing} of ${done.onName}.`
          : `${NOT_DONE}it is over already`;
      }
    });
  return powers;
}

export const startLeverPowers = (): Unsubscribe => grantPowers('levers', gripPowers);
