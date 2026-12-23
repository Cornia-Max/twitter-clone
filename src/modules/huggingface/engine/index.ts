import { contributeBrief } from '@/world/brief';
import { bus } from '@/kernel/bus';
import { provide } from '@/kernel/services';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { startAccount } from './account';
import { checkTrending, startCommunity } from './community';
import { settle, startEndpoints } from './endpoints';
import { startGrants } from './grants';
import { startHubHands } from './hands';
import { startHosting } from './hosting';
import { startMembers } from './members';
import { startIssuer } from './issuer';
import { lastMonth, totalAt } from './growth';
import { me } from './me';
import { startHouse } from './house';
import { startReal } from './real';
import { startHeld } from './held';
import { startReleases } from './releases';
import { clearSpaces } from './running';
import { hubService } from './service';
import { liveRepos } from './state';
import { startStaticSpaces } from './static-spaces';
import { compareContested } from './twins';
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
          `${repo.type} ${repo.id} (${repo.disabled ? 'taken down by Hugging Face, nobody can open it; ' : ''}${lastMonth(repo.growth, now)} downloads last month, ${totalAt(repo.growth, 'likes', now)} likes)`
      )
      .join(', ')}${open.length > 4 ? ` and ${open.length - 4} more public repos` : ''}.`;
  });
  return [
    ...startReal(),
    startHeld(),
    ...startHouse(),
    ...startCommunity(),
    ...startAccount(),
    ...startGrants(),
    startHosting(),
    bus.on('world.booted', clearSpaces),
    bus.on('world.booted', compareContested),
    ...startIssuer(),
    ...startReleases(),
    ...startHubHands(),
    ...startMembers(),
    ...startEndpoints(),
    startStaticSpaces()
  ];
}

export const ticks = [
  { everyMs: DAY / 6, run: (): void => void checkTrending().catch(() => undefined) },
  { everyMs: 2 * SECOND, run: (now: number): void => settle(now) }
];
export const catchUp = (_from: number, to: number): void => settle(to);
