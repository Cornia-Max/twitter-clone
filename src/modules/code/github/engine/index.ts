import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { SERVICE } from './account';
import { startActions } from './actions/runner';
import { checkMilestones, startCommunity } from './community';
import { startReleaseTalk } from './release-talk';
import { startCollaborators } from './collaborators';
import { startGrants } from './grants';
import { startGitHubHands } from './hands';
import { startIssuer } from './issuer';
import { githubService } from './service';
import { myRepos } from './repos';
import { stop } from './growth';
import { patchRepo } from './state';
import { startReal } from './real';
import { startHeld } from './held';
import { startHouse } from './house';
import './replies';
import { startPreviewComments } from './preview-comment';
import type { Unsubscribe } from '@/contracts/common';
import type { ModuleDef } from '@/contracts/module';

export function startGitHub(): Unsubscribe[] {
  provide('github', githubService);
  return [
    ...startReal(),
    startHeld(),
    ...startHouse(),
    ...startActions(),
    ...startCommunity(),
    ...startReleaseTalk(),
    ...startGrants(),
    ...startCollaborators(),
    ...startGitHubHands(),
    ...startIssuer(),
    startPreviewComments(),
    // The repositories of a suspended account cannot be found by anybody.
    bus.on('account.restricted', (account) => {
      if (account.service !== SERVICE || account.restriction?.kind === 'limited') return;
      for (const { key } of myRepos().filter(({ accountId }) => accountId === account.id))
        patchRepo(key, (r) => void (r.growth = stop(r.growth, account.restriction?.since ?? clock.now())));
    })
  ];
}

export const githubTicks: NonNullable<ModuleDef['ticks']> = [{ everyMs: 5 * MINUTE, run: checkMilestones }];
