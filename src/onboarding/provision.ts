import { clock, SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { cardLimitFor, wireIn } from '@/world/capital';
import { getActor } from '@/world/actors';
import { receiveSms, sms } from '@/world/comms';
import { answerMove } from '@/world/head-office';
import { controls } from '@/world/holdings';
import { issueCard, money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { checkBirthday } from './birthday';
import { setup } from './state';
import type { MoneyAccount } from '@/contracts/money';

const WIRE = 'setup:wire';
const CARRIER_SMS = '611';

/**
 * Writes the player as known so far. It exists before the end of setup because signing up for a Google account sends a
 * code to the phone number; `setupComplete` stays false until everything is in place.
 */
export function savePlayer(): void {
  const { place, firstName, lastName, birth, phone, carrier, capitalCents } = setup.get();
  const birthday = checkBirthday(birth);
  if (!place || !firstName.trim() || !birthday.ok || !phone) return;
  player.set((s) => {
    s.me = {
      createdAt: clock.now(),
      setupComplete: false,
      ...s.me,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      birthday: birthday.iso,
      phone,
      carrier,
      home: place,
      startingCapitalCents: capitalCents
    };
  });
}

const chase = (kind: MoneyAccount['kind']): MoneyAccount | undefined =>
  Object.values(money.get().accounts).find((a) => a.institution === 'chase' && a.kind === kind);
const cardOf = (accountId: string): boolean =>
  Object.values(money.get().cards).some((card) => card.accountId === accountId);

export interface Job {
  id: string;
  label: string;
  /** Resolves false when it could not be done now and will happen later by itself. */
  run: () => boolean | Promise<boolean>;
}

/** Slow or unreachable mirrors must not hold the phone back: they keep loading in the background. */
const patience = (work: Promise<unknown>[]): Promise<boolean> =>
  Promise.race([
    Promise.all(work).then((answers) =>
      answers.some((a) => (Array.isArray(a) ? a.length > 0 : a !== null && a !== undefined))
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 14 * SECOND))
  ]).catch(() => false);

/**
 * What "getting your phone ready" does. Every job looks at the world first and does only what is missing, so a reload
 * in the middle never pays the wire twice.
 */
export function jobs(): Job[] {
  const { place, capitalCents, carrier, phone, role, companyId } = setup.get();
  const employer = role === 'head' && companyId ? getActor(companyId) : undefined;
  const country = place?.countryCode || 'US';
  return [
    {
      id: 'player',
      label: 'Saving your details',
      run: () => {
        savePlayer();
        return player.get().me !== null;
      }
    },
    {
      id: 'sim',
      label: 'Activating your number',
      run: () => {
        if (!sms.get().messages.some((m) => m.thread === CARRIER_SMS))
          receiveSms({
            thread: CARRIER_SMS,
            threadName: carrier,
            body: `Welcome to ${carrier}! Your number is ${phone}. Unlimited talk, text and data are active on this line.`
          });
        return true;
      }
    },
    {
      id: 'bank',
      label: 'Opening your Chase account',
      run: () => {
        const checking =
          chase('checking') ??
          openAccount({ kind: 'checking', institution: 'chase', name: 'Total Checking' });
        if (!money.get().txns.some((t) => t.ref === WIRE)) {
          wireIn({ account: checking, cents: capitalCents, memo: 'Starting capital', ref: WIRE });
        }
        return true;
      }
    },
    {
      id: 'cards',
      label: 'Issuing your debit and credit cards',
      run: () => {
        const checking = chase('checking');
        if (!checking) return false;
        if (!cardOf(checking.id)) issueCard({ accountId: checking.id, kind: 'debit', label: 'Chase Debit' });
        const line =
          chase('credit') ??
          openAccount({
            kind: 'credit',
            institution: 'chase',
            name: 'Freedom Unlimited',
            creditLimitCents: cardLimitFor(capitalCents),
            aprBps: 2249
          });
        if (!cardOf(line.id)) issueCard({ accountId: line.id, kind: 'credit', label: 'Freedom Unlimited' });
        return true;
      }
    },
    ...(employer
      ? [
          {
            id: 'seat',
            label: `Telling the board of ${employer.name} that you accept`,
            run: () => {
              const done = controls(employer.id) || !!tryService('hq')?.seats.take(employer.id).ok;
              const { from, stays } = setup.get();
              if (done && (from || stays)) answerMove(employer.id, from ? 'moved' : 'stays');
              return done;
            }
          }
        ]
      : []),
    {
      id: 'news',
      label: 'Fetching today\u2019s news and trends',
      run: () =>
        patience([
          mirror.trends(country),
          mirror.news({ countryCode: country, limit: 12 }),
          mirror.hackerNews('top', 12)
        ])
    },
    {
      id: 'place',
      label: `Checking the weather in ${place?.city || 'your area'}`,
      run: () =>
        place ? patience([mirror.weather(place.lat, place.lon), mirror.hazards(place.lat, place.lon)]) : false
    },
    {
      id: 'ai',
      label: 'Looking up GPU prices and AI models',
      run: () =>
        patience([
          mirror.gpuPrices(),
          mirror.aiModels(),
          mirror.hfList('models', { sort: 'trending', limit: '30' })
        ])
    }
  ];
}

export async function completeSetup(): Promise<void> {
  player.set((s) => void (s.me && (s.me.setupComplete = true)));
  setup.reset();
  // Otherwise a browser that runs short of space may throw the world away. Firefox asks, the others decide by themselves.
  void navigator.storage?.persist?.().catch(() => false);
  await slices.flushAll();
}
