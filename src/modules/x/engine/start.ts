import { startPageTalk } from './about-pages';
import { bus } from '@/kernel/bus';
import { HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { accountsOf } from '@/world/accounts';
import { contributeBrief } from '@/world/brief';
import { keepPace } from '@/world/pace';
import { secrets, settings } from '@/world/settings';
import { openPlayerAccount, wakeCompanies } from './accounts';
import { ambient, startAmbient } from './ambient';
import { noticeClaude } from './claude-task';
import { startCompanies } from './companies';
import { startConsequences } from './consequences';
import { askAgain, correctHandles } from './counts';
import { startDelegates } from './delegates';
import { startDms } from './dms';
import { followHeads, startHead } from './head';
import { startHelping } from './helper';
import { startFamous } from './famous';
import { startFans } from './fans';
import { refillFeed } from './feed';
import { startHandsRoom } from './hands';
import { hastenReactions } from './hasten';
import { startModeration } from './moderation';
import { startNotes } from './notes';
import { startPictures } from './pictures';
import { castRegulars } from './population';
import { startPublishing } from './publish';
import { startReactions } from './react';
import { xBrief } from './reputation';
import { social } from './service';
import { tidy, worldSeed, xInFront } from './state';
import { fillFeed, rotate } from './sync';
import { refreshTrends } from './trends';
import { startWaves } from './waves';
import type { ModuleDef } from '@/contracts/module';
import type { Unsubscribe } from '@/contracts/common';

export function startX(): Unsubscribe[] {
  worldSeed();
  wakeCompanies();
  correctHandles();
  provide('social', social);
  contributeBrief('x', xBrief);
  for (const login of accountsOf('x')) openPlayerAccount(login);
  followHeads();
  return [
    bus.on('account.created', (login) => {
      if (login.service !== 'x') return;
      openPlayerAccount(login);
      followHeads();
    }),
    keepPace(hastenReactions),
    secrets.subscribe(noticeClaude),
    settings.subscribe(noticeClaude),
    startPageTalk(),
    ...startConsequences(),
    ...startReactions(),
    ...startWaves(),
    ...startFamous(),
    ...startFans(),
    ...startHead(),
    ...startModeration(),
    ...startNotes(),
    ...startDms(),
    ...startHelping(),
    ...startHandsRoom(),
    ...startDelegates(),
    ...startPublishing(),
    ...startAmbient(),
    ...startPictures(),
    ...startCompanies(),
    // Whoever opens X after days that were skipped finds what was written today.
    bus.on('world.skipped', ({ from, at }) => {
      if (at - from < HOUR) return;
      quietly(castRegulars().then(() => ambient(at)));
      quietly(fillFeed(() => undefined, 12));
    })
  ];
}

const quietly = (work: Promise<unknown>): void =>
  void work.catch((error: unknown) => console.error('[x]', error));

export const xTicks: NonNullable<ModuleDef['ticks']> = [
  {
    everyMs: 20 * SECOND,
    run: (now) => {
      noticeClaude();
      quietly(castRegulars().then(() => ambient(now)));
      quietly(
        rotate().then((found) => {
          if (found && xInFront()) refillFeed('foryou');
        })
      );
    }
  },
  { everyMs: 5 * MINUTE, run: () => void (xInFront() && quietly(refreshTrends())) },
  { everyMs: 5 * MINUTE, run: askAgain },
  { everyMs: 15 * MINUTE, run: tidy }
];
