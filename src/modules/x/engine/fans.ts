import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { setRegulars, setSpoke, setTalk } from '@/world/fans';
import { accountById, accountOfCompany, findAccount } from './accounts';
import { moveHead } from './head';
import { settleFollowers } from './metrics';
import { allPeople } from './population';
import { accounts, isMine, posts } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { StoredAccount } from './types';

/* What src/world/fans needs of X (who there is, what is said about a name), and what follows for the number of followers. */

/** What invented people have said about a name lately, newest first: somebody may take its side there. */
function talkedOf(name: string, names: string[]): { id: Id; by: string; text: string }[] {
  const now = clock.now();
  const words = [name, ...names].map((word) => word.toLowerCase()).filter((word) => word.length > 3);
  return Object.values(posts.get().byId)
    .filter(
      (post) =>
        post.provenance === 'fictional' &&
        post.status === 'live' &&
        !post.making &&
        !isMine(post.authorId) &&
        post.createdAt <= now &&
        now - post.createdAt < 2 * DAY &&
        words.some((word) => post.text.toLowerCase().includes(word))
    )
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6)
    .map((post) => ({ id: post.id, by: `@${accountById(post.authorId)?.handle ?? '?'}`, text: post.text }));
}

function saidBy(actorId: Id, names: string[], since: Ms): string | undefined {
  const words = names.map((word) => word.toLowerCase());
  return Object.values(posts.get().byId).find(
    ({ authorId, createdAt, text }) =>
      createdAt >= since &&
      accountById(authorId)?.actorId === actorId &&
      words.some((word) => text.toLowerCase().includes(word))
  )?.text;
}

const accountOf = (nameId: Id): StoredAccount | undefined => {
  const handle = getActor(nameId)?.handles.x;
  return accountOfCompany(nameId) ?? (handle ? findAccount(handle) : undefined);
};

/** Of a thousand followers so many come or go over a day or two when it is all anybody talks about. */
const PER_THOUSAND = 5;

function moved(nameId: Id, by: number, size: number, at: Ms): void {
  const account = accountOf(nameId);
  if (!account || account.followers < 500) return;
  const amount = Math.round(
    (account.followers * PER_THOUSAND * clamp(by, -1, 1) * clamp(size, 0, 1) * chaos.float(0.7, 1.3)) / 1000
  );
  if (!amount) return;
  accounts.set((s) => {
    const one = s.byId[account.id];
    if (!one) return;
    const { followers, growth } = settleFollowers(one.followers, one.growth ?? [], clock.now());
    one.followers = followers;
    one.growth = [...growth, { at, tau: 20 * HOUR, amount }];
  });
  moveHead(nameId, amount, at, 20 * HOUR);
}

const GOOD: Headline['kind'][] = ['model_release', 'product_launch', 'milestone', 'research', 'crowdfunding'];
const BAD: Headline['kind'][] = ['outage', 'incident', 'layoff', 'controversy', 'bankruptcy', 'legal'];

export function startFans(): Unsubscribe[] {
  setRegulars(allPeople);
  setTalk(talkedOf);
  setSpoke(saidBy);
  return [
    bus.on('fans.moved', ({ nameId, by, at }) => moved(nameId, by, 0.8, at)),
    // Whoever is not led by the player has nobody who is asked how they take it: the kind of news has to do.
    bus.on('headline', ({ actorId, kind, importance, at }) => {
      if (!actorId || importance < 0.2 || accountOfCompany(actorId)) return;
      const by = GOOD.includes(kind) ? 0.6 : BAD.includes(kind) ? -0.5 : 0;
      if (by) moved(actorId, by, importance, at);
    })
  ];
}
