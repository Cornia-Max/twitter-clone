import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { comeUnder } from '@/world/fans';
import { holdingOf } from '@/world/holdings';
import { accountOfCompany, isBrought, patchAccount, playerAccounts } from './accounts';
import { addFollowers, welcome } from './consequences';
import { progress, settleFollowers } from './metrics';
import { systemNote } from './notify';
import { life } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { StoredAccount } from './types';

/*
 * Whoever is put at the head of a place everybody knows is followed for it on their own account: by some of a hundred
 * who follow the place in the first days, by others over the next weeks. When they lose the chair no more come, and some
 * of them leave.
 */

const RUSH: Ms = 1.2 * DAY;
const LATER: Ms = 16 * DAY;
/** The first ones come with a name if Claude knows the place by then; nobody else waits for that. */
const PATIENCE: Ms = 40_000;
/** What a verified organisation gives its people on X: the blue check and its own logo next to the name. */
function wear(place: StoredAccount, own: StoredAccount): void {
  if (own.affiliation || !['gold', 'grey'].includes(place.verified)) return;
  patchAccount(own.id, (account) => {
    if (account.verified === 'none') account.verified = 'blue';
    account.affiliation = { name: place.name, avatarUrl: place.avatarUrl, handle: place.handle };
  });
  life.set((s) => void (s.heads[place.companyId!].badge = place.handle));
  systemNote(
    own.id,
    'system',
    `@${place.handle} added you as an affiliate. Its badge is next to your name now.`
  );
}

/** The logo belongs to the job. The check mark stays with whoever pays for it themselves. */
function takeOff(own: StoredAccount, badge: string): void {
  if (own.affiliation?.handle !== badge) return;
  patchAccount(own.id, (account) => {
    delete account.affiliation;
    if (!account.plan || account.plan === 'basic') account.verified = 'none';
  });
}

/** Below this nobody follows a place for who runs it. */
const KNOWN = 5000;

/** The account the player speaks from in their own name. */
export const personalAccount = (): StoredAccount | undefined =>
  playerAccounts().find(({ companyId, suspended }) => !companyId && !suspended);

const asked = new Set<Id>();
async function follow(placeId: Id): Promise<void> {
  const place = accountOfCompany(placeId);
  // What belongs to a place the player runs has people of its own at the top.
  if (!place || !isBrought(place) || holdingOf(placeId)?.parent || place.followers < KNOWN) return;
  if (life.get().heads[placeId] || asked.has(placeId) || !personalAccount()) return;
  asked.add(placeId);
  const fans = await Promise.race([
    comeUnder(placeId, { count: 7, seed: 'head' }).catch(() => undefined),
    new Promise<undefined>((late) => setTimeout(late, PATIENCE))
  ]);
  asked.delete(placeId);
  const own = personalAccount();
  if (!own || life.get().heads[placeId] || !accountOfCompany(placeId)) return;
  const r = rng(`head:${placeId}:${own.id}`);
  const at = clock.now();
  const first = Math.round(place.followers * r.float(0.018, 0.04));
  life.set((s) => void (s.heads[placeId] = { at, first }));
  wear(place, own);
  welcome(own.id, {
    ...{ at, tau: RUSH, count: first, joining: fans?.people ?? [] },
    text: `${place.name} ${getActor(placeId)?.interests.join(' ') ?? ''}`
  });
  addFollowers(own.id, Math.round(place.followers * r.float(0.015, 0.035)), at, LATER, { placeId });
}

/** Whoever came for the chair and not for the person leaves with it, a few at a time. */
function rise(placeId: Id): void {
  const head = life.get().heads[placeId];
  const own = personalAccount();
  if (!head || !own) return;
  const now = clock.now();
  life.set((s) => void delete s.heads[placeId]);
  if (head.badge) takeOff(own, head.badge);
  patchAccount(own.id, (account) => {
    const { followers, growth } = settleFollowers(account.followers, account.growth ?? [], now);
    const coming = growth.filter((wave) => wave.placeId === placeId);
    account.growth = growth.filter((wave) => wave.placeId !== placeId);
    account.followers =
      followers +
      Math.round(coming.reduce((sum, { at, tau, amount }) => sum + amount * progress(at, tau, now), 0));
  });
  addFollowers(own.id, -Math.round(head.first * progress(head.at, RUSH, now) * 0.2), now, 5 * DAY);
}

/** What makes people follow or leave a place is said of its head as well. */
export function moveHead(placeId: Id, amount: number, at: Ms, tau: Ms): void {
  const own = life.get().heads[placeId] && personalAccount();
  if (own) addFollowers(own.id, Math.round(amount * (amount > 0 ? 0.1 : 0.04)), at, tau);
}

/** Every place the player runs whose account they have. */
export function followHeads(): void {
  const own = personalAccount();
  for (const { companyId, handle, avatarUrl } of playerAccounts()) {
    if (companyId) void follow(companyId).catch((error: unknown) => console.error('[x]', error));
    // With a new picture of the place its badge is a new one too.
    if (companyId && own?.affiliation?.handle === handle && own.affiliation.avatarUrl !== avatarUrl)
      patchAccount(own.id, (account) => void (account.affiliation!.avatarUrl = avatarUrl));
  }
}

export const startHead = (): Unsubscribe[] => [
  bus.on('holding.changed', ({ holding: { companyId, control } }) => {
    if (!control) rise(companyId);
  })
];
