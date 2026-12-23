import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { headOffice, officeKnown, sameTown, townName } from '@/world/offices';
import { getPlayer, player, playerName } from '@/world/player';
import { activeSeat, seats } from '@/world/seats';
import { activePeople, getFirm, hq, runs } from './state';
import { giveOrder } from './talk';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place, Visit } from '@/contracts/outside';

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

/**
 * What the boss says in the building counts as much as what is typed in the console. It becomes a request there, so that
 * it is really carried out by whoever took it on, and one can read afterwards what came of it.
 */
export function ordersInTheRoom({ ref }: Pick<Visit, 'ref'>): Ability[] {
  const firm = ref ? getFirm(ref) : undefined;
  if (!firm || !runs(firm.id)) return [];
  const team = activePeople(firm);
  const read = (text = ''): { to?: Id; what: string } => {
    const [, name = '', rest = ''] = /^([^:\n]{3,60}):\s*([\s\S]+)$/.exec(text.trim()) ?? [];
    const said = name.trim().toLowerCase();
    const to = team.find(({ id }) => {
      const full = getActor(id)?.name.toLowerCase();
      return !!full && (full === said || full.split(' ')[0] === said);
    })?.id;
    const what = (to ? rest : text).trim();
    return { to, what: what.charAt(0).toUpperCase() + what.slice(1) };
  };
  return [
    {
      id: 'order_from_the_boss',
      what: 'whoever is told by the boss to do something for the company gets it going. Saying that it is being done does nothing, only this does. Use it the moment a clear order was given to somebody here (post, pin or delete something, change a page or a price, build, plan, hire, write to somebody), and not for a chat, a question or a loose idea. text: "full name of who takes it on: exactly what is to be done, complete, with every name, word and number that was said". The result comes later, in the console: nobody says that it is done, sent or online already, only that they do it now',
      allow: ({ text }) => (read(text).what.length > 7 ? true : 'text has to say who does what'),
      run: ({ text }) => {
        const { to, what } = read(text);
        const thread = giveOrder(firm.id, what, { to });
        if (!thread) return '';
        const who = (to && getActor(to)?.name) || firm.name;
        // A long order is not quoted in half: they have just said it themselves.
        const order = what.length <= 110 ? `: ${what.replace(/[.\u2026\s]+$/, '')}` : '';
        return `${who} is on it${order}. It stands under Requests in the console of ${firm.name}.`;
      }
    }
  ];
}

export function startOffice(): Unsubscribe {
  let stop: Unsubscribe | undefined;
  let stopped = false;
  // The other modules are starting too: the map is there a moment later.
  queueMicrotask(() => {
    if (!stopped) stop = tryService('outside')?.outcomes(KIND, ordersInTheRoom);
  });
  // Who has just been let in, or has just moved to town, finds the building on the map now and not at the next round.
  const door = (): string =>
    `${getPlayer()?.home.city} ${Object.values(hq.get().firms)
      .filter(({ id, stage }) => stage === 'ready' && activeSeat(id))
      .map(({ id }) => id)}`;
  let last = door();
  const look = (): void => {
    const now = door();
    if (now === last) return;
    last = now;
    queueMicrotask(() => !stopped && keepOffices());
  };
  const offs = [hq.subscribe(look), player.subscribe(look)];
  return () => {
    stopped = true;
    stop?.();
    for (const off of offs) off();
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
