import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { rememberActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { money } from '@/world/money';
import { hurried } from '@/world/pace';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { callKind, ringPlayer } from '@/world/ringing';
import { emptyOut } from './deeds';
import { begin } from './incidents';
import { addressOf, strayCode } from './signals';
import { threats } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { MachineHears } from '@/world/ringing';

/* A machine rings and says it is the bank. It has a name, a number and a story, and it needs one thing that only the
   player can give it. What it costs depends on whether they do. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.ring': Record<string, never>;
  }
}

const KIND = 'threats.bank';
const PAUSE = 9 * DAY;

const DIGITS = 'zero one two three four five six seven eight nine'.split(' ');
/** The digits in what was said, also when they were said as words. */
export const digitsIn = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\boh\b/g, 'zero')
    .replace(/[a-z]+/g, (word) => (DIGITS.includes(word) ? String(DIGITS.indexOf(word)) : ' '))
    .replace(/\D/g, '');

/** The payment that never was: another one for every call. */
function payment(ref: Id): { sum: string; where: string; when: string } {
  const r = rng(`invented:${ref}`);
  return {
    sum: `${r.int(3, 19) * 100 + r.int(11, 98)} dollars and ${r.int(11, 98)} cents`,
    where: r.pick([
      'an electronics store in Tukwila, Washington',
      'a jewelry store in Henderson, Nevada',
      'a tire shop in El Paso, Texas',
      'an online shop for gift cards',
      'a furniture outlet in Dayton, Ohio',
      'a phone store in Hialeah, Florida'
    ]),
    when: inHomeTime((threats.get().rangAt || clock.now()) - r.int(6, 50) * MINUTE, {
      hour: 'numeric',
      minute: '2-digit'
    })
  };
}

const ASK_CODE =
  'Please enter the six digit code we have just sent to this phone, using your keypad, or say it slowly.';

/** What the machine says next. It knows only its own few words, and that is one of the ways to tell. */
export function machineSays(
  heard: 'start' | 'silence' | MachineHears,
  {
    code,
    wrong,
    ref
  }: { /** The bank has sent one. */ code?: string; /** So often a wrong one came. */ wrong: number; ref: Id }
): { says: string[]; over?: boolean; does?: 'send' | 'use' | 'miss' } {
  const { sum, where, when } = payment(ref);
  const story = [
    `This is an automated call from the fraud prevention department of your bank, for ${playerName()}.`,
    `At ${when} a payment of ${sum} was attempted at ${where}. If you made this payment, press 1. If you did not make this payment, press 2.`
  ];
  if (heard === 'start') return { says: story };
  if (heard === 'silence')
    return { says: code ? [`We did not receive your code. ${ASK_CODE}`] : story.slice(1) };
  const { said } = heard;
  const digits = digitsIn(said);
  if (code) {
    if (digits.includes(code))
      return {
        does: 'use',
        over: true,
        says: [
          'Thank you. Your identity has been confirmed and the payment will be blocked.',
          'For your protection, please do not sign in to your account for the next twenty four hours. Goodbye.'
        ]
      };
    if (digits.length >= 4)
      return wrong >= 2
        ? { over: true, says: ['We were unable to verify your identity. Goodbye.'] }
        : { does: 'miss', says: [`The code you have entered is not valid. ${ASK_CODE}`] };
    return { says: [`Sorry, I did not understand. ${ASK_CODE}`] };
  }
  const no = digits === '2' || /\b(no|not|never|didn'?t|wasn'?t|stop|block)\b/i.test(said);
  const yes = digits === '1' || /\b(yes|yeah|yep|correct|i did|that was me)\b/i.test(said);
  if (no)
    return {
      does: 'send',
      says: [
        `Thank you. To block this payment we have to verify that you are the account holder. ${ASK_CODE}`
      ]
    };
  if (yes) return { over: true, says: ['Thank you. No further action is required. Goodbye.'] };
  return { says: ['Sorry, I did not understand.', ...story.slice(1)] };
}

const misses = new Map<Id, number>();

function play(ref: Id, heard: 'start' | 'silence' | MachineHears): { says: string[]; over?: boolean } {
  const code = threats.get().codes?.[ref];
  const { says, over, does } = machineSays(heard, { code, wrong: misses.get(ref) ?? 0, ref });
  if (does === 'send') {
    const sent = strayCode('chase', clock.now());
    threats.set((s) => void (s.codes = { ...s.codes, [ref]: sent }));
  } else if (does === 'miss') misses.set(ref, (misses.get(ref) ?? 0) + 1);
  else if (does === 'use') takeOver(ref);
  return { says, over };
}

function takeOver(ref: Id): void {
  const at = clock.now();
  threats.set((s) => void delete s.codes?.[ref]);
  const incident = begin({
    kind: 'fraud',
    actorId: ref,
    ref: 'chase',
    target: 'the Chase account',
    at,
    lastsMs: MINUTE,
    hold: { service: 'chase' },
    trace: `Signed in from ${addressOf(ref)} with a code that was given away on the phone.`
  });
  emptyOut(incident, at);
}

const hasBank = (): boolean =>
  Object.values(money.get().accounts).some((a) => a.institution === 'chase' && a.balanceCents > 20_000);

function ring(): void {
  if (!hasBank()) return;
  threats.set((s) => void (s.rangAt = clock.now()));
  const crook = rememberActor({
    ...persona(`bank-caller:${Math.floor(clock.now() / PAUSE)}`),
    occupation: 'lets a machine ring thousands of numbers a day and lives off those who believe it'
  });
  ringPlayer({
    actorId: crook.id,
    number: `1-888-555-01${String(chaos.int(10, 99))}`,
    spam: true,
    why: 'A machine that says it is the bank and wants a code.',
    at: clock.now() + 5000,
    matter: { kind: KIND, ref: crook.id }
  });
}

export function startVishing(): Unsubscribe[] {
  return [
    callKind(KIND, {
      quiet: true,
      recording: play,
      over: (ref) => {
        misses.delete(ref);
        // A code that was not given away is worth nothing afterwards.
        threats.set((s) => void delete s.codes?.[ref]);
      }
    }),
    onTask('threats.ring', (_, task) => {
      if (clock.now() - task.at < 6 * HOUR) ring();
    }),
    bus.on('money.txn', (txn) => {
      // Lists of people who move large sums are sold, too.
      if (txn.amountCents > -500_000 || txn.category !== 'transfer' || txn.status === 'declined') return;
      if (
        clock.now() - txn.at > DAY ||
        clock.now() - (threats.get().rangAt ?? 0) < PAUSE ||
        !chaos.chance(0.4)
      )
        return;
      schedule(
        'threats.ring',
        {},
        { in: (hurried() ? chaos.float(2, 5) : chaos.float(8, 90)) * MINUTE, key: 'threats.ring' }
      );
    })
  ];
}
