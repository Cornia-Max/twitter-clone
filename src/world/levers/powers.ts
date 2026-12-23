import { clock, DAY } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { controls } from '../holdings';
import { oneLine } from '@/brain/quote';
import { grantPowers, NOT_DONE } from '../powers';
import { gripOf, modeOf } from './grips';
import { describe, lift, pull, untilWhen } from './hold';
import { hasGrip, isMine, meantBy, nameOf, neighbours, reachOver } from './reach';
import { holdsBy, levers } from './state';
import { saysNo } from './words';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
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
  'text, six parts with | between them: "company or product | what, one of the words before = | how, one of the words before the colon | days, or open when no end was named | what you say publicly | the real reason, which stays inside".';

function read(
  by: Id,
  text = ''
): { reach: Reach; mode: string; days: number; open?: boolean; said: string; truth: string } | string {
  const [who = '', what = '', how = '', days = '', said = '', ...truth] = text
    .split('|')
    .map((part) => part.trim());
  const on = meantBy(who, by);
  if (!on) return `nobody here is called ${who || 'that'}`;
  const wanted = `${what} ${how}`.toLowerCase();
  const reaches = reachOver(by, on);
  const reach =
    reaches.find(({ grip }) => wanted.startsWith(grip)) ??
    reaches.find(({ grip }) => wanted.includes(gripOf(grip).name.toLowerCase()));
  if (!reach) return `${nameOf(by)} holds nothing of that kind over ${nameOf(on)}`;
  if (said.length < 8) return 'say publicly why';
  if (saysNo(said)) return 'the public words have to say what is done, not that it is not done';
  const open = /open|until/i.test(days) || Number.parseFloat(days) >= 730;
  return {
    reach,
    mode: modeOf(reach.grip, how.toLowerCase()).id,
    days: open ? 730 : clamp(Math.round(Number.parseFloat(days)) || 14, 1, 365),
    ...(open && { open }),
    said,
    truth: truth.join(' ')
  };
}

/** For whom somebody works whose boss the player is. */
const employerOf = (actor: Actor): Id | undefined => {
  if (actor.kind === 'org') return undefined;
  const hq = tryService('hq');
  return hq?.firms().find(({ id }) => hasGrip(id) && hq.staff(id).some(({ actorId }) => actorId === actor.id))
    ?.id;
};

/** Said to a member of staff: an order is an order, a doubt is said once, and a refusal is said as one. */
const ORDER =
  'The boss runs the company and decides this alone: what they say here is the order, and nobody else has to confirm it, no paper and no ticket. It is one switch in the console of the company, needs no computer and works from this moment. Who has doubts names them once in the same answer and does it all the same: the boss carries the blame alone. Only whoever cannot square it with their conscience refuses, openly and once, and asks for no paper, no reason in writing and nobody else’s consent; when the boss then says it again, the doubt has been heard and it is done. Nobody says it is done, under way or being prepared without doing it here.';

/** `who`: the company itself on the player's order, one of its people who is told to, or one of the others. */
function leverPowers(by: Id, who: 'house' | 'staff' | 'other'): Power[] {
  const powers: Power[] = [];
  const name = nameOf(by);
  const mine = who !== 'other';
  const running = holdsBy(by).filter(({ rule }) => !rule);
  // Few at a time and others tomorrow: whoever comes to mind today.
  const near = mine || mayBegin() ? neighbours(by) : [];
  const day = Math.floor(clock.now() / DAY);
  const some = mine ? near : [...near].sort((a, b) => hash(`${a}${day}`) - hash(`${b}${day}`)).slice(0, 5);
  const reaches = some.flatMap((other) => reachOver(by, other));
  const when = { house: 'ordered', staff: 'talk', other: 'alone' }[who] as Power['when'];
  if (reaches.length)
    powers.push({
      id: 'use_grip',
      when,
      what: `hold back from another company something it needs from ${name}. ${
        {
          house: 'It works from this moment.',
          staff: `Only when the boss wants it done now. ${ORDER}`,
          other:
            'Rare and costly: it breaks trust, contracts and perhaps the law, one’s own customers are hit as well, and the other side hits back. Only for a reason weighty enough.'
        }[who]
      } ${summary(reaches)}. ${FORM}`,
      weight: 0.6,
      public: true,
      announces: true,
      allow: ({ text }) => {
        const wish = read(by, text);
        return typeof wish === 'string' ? wish : true;
      },
      run: ({ text }, moment) => {
        const wish = read(by, text);
        if (typeof wish === 'string') return `${NOT_DONE}${wish}`;
        const at = moment?.at ?? clock.now();
        const { reach, ...rest } = wish;
        const hold = pull({ ...reach, ...rest, by, notice: '', at });
        if (!mine) levers.set((s) => void (s.begunAt = at));
        return `${name} acts against ${hold.onName}: ${describe(hold)}, ${untilWhen(hold)}. Publicly: "${oneLine(hold.said)}"`;
      }
    });
  const letGo = mine ? running : running.filter(({ on }) => isMine(on));
  if (letGo.length)
    powers.push({
      id: 'let_go',
      when: { house: 'ordered', staff: 'talk', other: 'talk' }[who] as Power['when'],
      what: `stop holding back what is held up now: ${letGo.map((one, i) => `${i + 1} = ${describe(one)} (${one.onName})`).join('; ')}. Works at once.${
        {
          house: '',
          staff: ` Only when the boss wants it. ${ORDER}`,
          other:
            ' Only when it really is in your own interest now, because of what they offer, promise or threaten.'
        }[who]
      } amount: its number. text: on what terms, one sentence.`,
      weight: 0.5,
      public: true,
      allow: ({ amount }) => (letGo[Math.round(amount ?? 1) - 1] ? true : 'name its number'),
      run: ({ amount, text }, moment) => {
        const one = letGo[Math.round(amount ?? 1) - 1];
        const at = moment?.at ?? clock.now();
        const done =
          one && lift(one.id, `${name} let go of it${text?.trim() ? `: ${text.trim()}` : '.'}`, at);
        return done
          ? `${name} stopped holding up ${done.thing} of ${done.onName}.`
          : `${NOT_DONE}it is over already`;
      }
    });
  return powers;
}

function gripPowers(actor: Actor): Power[] {
  const firm = employerOf(actor);
  if (firm) return leverPowers(firm, 'staff');
  if (!hasGrip(actor.id)) return [];
  if (controls(actor.id)) return leverPowers(actor.id, 'house');
  return actor.kind === 'org' && actor.simulatable ? leverPowers(actor.id, 'other') : [];
}

export const startLeverPowers = (): Unsubscribe => grantPowers('levers', gripPowers);
