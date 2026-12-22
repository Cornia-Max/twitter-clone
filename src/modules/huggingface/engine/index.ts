import { contributeBrief } from '@/world/brief';
import { provide } from '@/kernel/services';
import { clock, DAY } from '@/kernel/clock';
import { startAccount } from './account';
import { checkTrending, startCommunity } from './community';
import { startGrants } from './grants';
import { startHubHands } from './hands';
import { startMembers } from './members';
import { lastMonth, totalAt } from './growth';
import { me } from './me';
import { startReleases } from './releases';
import { hubService } from './service';
import { liveRepos } from './state';
import type { Unsubscribe } from '@/contracts/common';

export function start(): Unsubscribe[] {
  provide('hub', hubService);
  contributeBrief('huggingface', () => {
    const now = clock.now();
    const account = me();
    const open = liveRepos().filter((repo) => repo.by === 'player' && !repo.private && repo.publishedAt);
    if (!account || !open.length) return null;
    return `On Hugging Face the player (${account.username}) has ${open
      .slice(0, 4)
      .map(
        (repo) =>
          `${repo.type} ${repo.id} (${lastMonth(repo.growth, now)} downloads last month, ${totalAt(repo.growth, 'likes', now)} likes)`
      )
      .join(', ')}${open.length > 4 ? ` and ${open.length - 4} more public repos` : ''}.`;
  });
  return [
    ...startCommunity(),
    ...startAccount(),
    ...startGrants(),
    ...startReleases(),
    ...startHubHands(),
    ...startMembers()
  ];
}

export const ticks = [{ everyMs: DAY / 6, run: (): void => void checkTrending().catch(() => undefined) }];
