import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { headOffice, officeKnown, sameTown, townName } from '@/world/offices';
import { getPlayer, playerName } from '@/world/player';
import { activeSeat, seats } from '@/world/seats';
import { activePeople, getFirm } from './state';
import type { Place } from '@/contracts/outside';
import type { Id, Ms } from '@/contracts/common';

const KIND = 'hq.office';
const asking = new Set<Id>();
const MOVED_OUT = 'The office has moved.';

/** The building one goes to in the morning, where the organisation really is. */
async function buildingOf(companyId: Id, name: string): Promise<Place | null> {
  const office = await headOffice(companyId).catch(() => null);
  if (!office) return null;
  const found = office.spot
    ? undefined
    : (
        await tryService('outside')
          ?.search(`${name}, ${townName(office.place)}`)
          .catch(() => [])
      )?.find((place) => sameTown(place, office.place) && place.name.includes(name));
  return {
    ...office.place,
    ...(office.spot ?? (found && { lat: found.lat, lon: found.lon })),
    id: `office:${companyId}`,
    name,
    kind: 'office',
    category: 'Corporate office',
    ...((office.address ?? found?.address) && { address: office.address ?? found?.address })
  };
}

/** After a move nobody waits behind the old door. The new one opens with the next look, see below. */
export function leaveOldOffice(companyId: Id): void {
  const outside = tryService('outside');
  for (const visit of outside?.visits() ?? [])
    if (visit.kind === KIND && visit.ref === companyId && visit.status === 'open')
      outside?.cancel(visit.id, MOVED_OUT);
}

/** The head of a company has a desk there: the door is open to them and people they know are in. Nobody waits for them. */
export function keepOffices(now: Ms = clock.now()): void {
  const outside = tryService('outside');
  const me = getPlayer();
  if (!outside || !me) return;
  for (const { companyId } of Object.values(seats.get().byId)) {
    const firm = getFirm(companyId);
    if (!activeSeat(companyId) || firm?.stage !== 'ready' || asking.has(companyId)) continue;
    // Whoever lives elsewhere runs it from there; the building is not down their road.
    const known = officeKnown(companyId);
    if (known && !sameTown(known.place, me.home)) continue;
    const mine = outside
      .visits()
      .filter(({ kind, ref }) => kind === KIND && ref === companyId)
      // The door they left behind when they moved says nothing about the new one.
      .filter((visit) => (visit as { summary?: string }).summary !== MOVED_OUT);
    // Once it was called off, nobody insists. After a day there, the next one begins tomorrow.
    if (mine.some(({ status }) => status === 'open' || status === 'here' || status === 'cancelled')) continue;
    if (mine.some((visit) => now - ((visit as { endedAt?: Ms }).endedAt ?? 0) < DAY / 2)) continue;
    asking.add(companyId);
    void buildingOf(companyId, firm.name)
      .then((place) => {
        if (!place || !activeSeat(companyId) || !sameTown(place, getPlayer()?.home ?? place)) return;
        const people = activePeople(firm).slice(0, 12);
        const day = Math.floor(now / DAY);
        const staffed = people.map((one) => `${getActor(one.id)?.name}, ${one.title}`).join('; ');
        const near = [0, 1, 2]
          .map((n) => people[(day * 3 + n) % Math.max(1, people.length)])
          .filter((one, i, all) => one && all.indexOf(one) === i);
        outside.arrange({
          kind: KIND,
          title: `Your office at ${firm.name}`,
          place,
          withIds: near.map(({ id }) => id),
          ref: companyId,
          note: 'Go in whenever you like. The people you know from the console are there.',
          situation: `The head office of ${firm.name}, invented for this world: a reception where one is greeted by name, floors where people work, a kitchen where they talk. The visitor is ${playerName()}, who runs ${firm.name}: this is their own house, and everybody in it knows the face and the name. They have a badge for every door and every floor; nobody asks who they are, whom they want to see or to sign in. What they decide there counts at once, said out loud is enough. They come in unannounced on an ordinary day. Who else works there and could be called over or found on another floor: ${staffed}. No other name works there. ${near.map((one) => `${getActor(one.id)?.name} is ${one.title}`).join('. ')}. They are in the middle of their own work, say what is on their mind about it, and behave as people do when the boss walks past: not all of them are glad.`
        });
      })
      .finally(() => asking.delete(companyId));
  }
}
