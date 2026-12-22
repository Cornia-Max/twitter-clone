import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { rememberActor } from '@/world/actors';
import { money } from '@/world/money';
import { hurried } from '@/world/pace';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { callKind, ringPlayer } from '@/world/ringing';
import { emptyOut } from './deeds';
import { begin } from './incidents';
import { addressOf, strayCode } from './signals';
import { threats } from './state';
import type { TranscriptLine } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';

/* Somebody rings and says they are the bank. They have a name, a number and a story, and they need one thing that only
   the player can give them. What it costs depends on whether the player says it. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.ring': Record<string, never>;
  }
}

const KIND = 'threats.bank';
const PAUSE = 9 * DAY;

const DIGITS = 'zero one two three four five six seven eight nine'.split(' ');
/** The digits in what the player said, also when they said them as words. */
export const digitsSaid = (lines: TranscriptLine[]): string =>
  lines
    .filter(({ from }) => from === 'player')
    .map(({ text }) =>
      text
        .toLowerCase()
        .replace(/\boh\b/g, 'zero')
        .replace(/[a-z]+/g, (word) => (DIGITS.includes(word) ? String(DIGITS.indexOf(word)) : ' '))
        .replace(/\D/g, '')
    )
    .join(' ');

const codeOf = (actorId: Id): string | undefined => threats.get().codes?.[actorId];

function ring(): void {
  if (!Object.values(money.get().accounts).some((a) => a.institution === 'chase' && a.balanceCents > 20_000))
    return;
  threats.set((s) => void (s.rangAt = clock.now()));
  const crook = rememberActor({
    ...persona(`bank-caller:${Math.floor(clock.now() / PAUSE)}`),
    occupation: 'rings people all day and lives off those who believe them',
    voice: 'smooth, calm, call-center English, a little too fast when somebody hesitates'
  });
  ringPlayer({
    actorId: crook.id,
    number: `1-888-555-01${String(chaos.int(10, 99))}`,
    spam: true,
    as: undefined,
    why: `They are not from any bank. They say they are "Chase fraud prevention" under a made-up first name, with an alert they invented (a payment the player never made, in a city far away), and want the player to read out the code the bank texts, so that they can move money. They know only the name ${playerName()}, this number and that the account is with Chase; asked for more they bluff badly. They never admit what they are. Somebody who doubts, asks for the last digits of the account or wants to ring back gets hurried or threatened with a locked account, and when it is clear that nothing will come of it they just hang up.`,
    at: clock.now() + 5000,
    urgent: false,
    matter: { kind: KIND, ref: crook.id }
  });
}

export function startVishing(): Unsubscribe[] {
  return [
    callKind(KIND, {
      quiet: true,
      facts: (ref) =>
        codeOf(ref)
          ? 'The bank has texted the player a code just now. They cannot see it: the player would have to read it out.'
          : 'They have typed the name of the player into the sign-in page of the bank and can have a code sent to the player.',
      abilities: (ref, lines) => [
        {
          id: 'have_code_sent',
          what: 'make the real bank text the player a code, once the story is told and the player listens.',
          allow: () => (codeOf(ref) ? 'a code was sent already' : true),
          run: () => {
            const code = strayCode('chase', clock.now());
            threats.set((s) => void (s.codes = { ...s.codes, [ref]: code }));
            return 'The bank has texted the player a code.';
          }
        },
        {
          id: 'use_code',
          what: 'sign in with the code the player has just read out and send money from the account. Only when the player really said the six digits.',
          allow: () => {
            const code = codeOf(ref);
            if (!code) return 'no code was sent yet';
            return digitsSaid(lines).replace(/ /g, '').includes(code)
              ? true
              : 'the player has not said the right code';
          },
          run: () => {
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
              trace: `Signed in from ${addressOf(ref)} with a code that was read out on the phone.`
            });
            emptyOut(incident, at);
            return 'They are in the account and have sent themselves money. Now they want to end the call politely before the player notices.';
          }
        }
      ]
    }),
    onTask('threats.ring', (_, task) => {
      if (clock.now() - task.at < DAY / 4) ring();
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
