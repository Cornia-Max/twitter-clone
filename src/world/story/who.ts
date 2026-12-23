import { tryService } from '@/kernel/services';
import { activeEmployees, currentCompany } from '../company';
import { actors, getActor } from '../actors';
import { whoIsCalled } from '../deeds';
import { leaderOf, officeOf, officialOf, officials } from '../governments';
import { orgOf } from '../orgs';
import { playerName } from '../player';
import { insideMark, setSides } from './door';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Party, Story } from './state';

/* Who somebody is to a story: named in it, in the house it is about, picked by the player, or nobody. */

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^the /, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export const same = (a: string, b: string): boolean => plain(a) === plain(b) && plain(a) !== '';

const WASHINGTON =
  /^(?:(?:us|u s|usa|united states|american|federal|us federal) (?:government|administration)|government of (?:the )?(?:us|usa|united states)(?: of america)?)$/;

/** The one who governs, when a name means one. */
const officialCalled = (name: string): { handle: string; name: string } | undefined =>
  // A government that is meant as a whole acts through this office, and somebody can be asked there.
  (WASHINGTON.test(plain(name)) ? officialOf('WhiteHouse') : undefined) ??
  officials().find((one) => one.handle && same(one.name, name)) ??
  // 'Trump': only when a single one is called that.
  (() => {
    const found = officials().filter(
      (one) => one.handle && one.kind !== 'office' && plain(one.name).split(' ').at(-1) === plain(name)
    );
    return new Set(found.map((one) => one.name)).size === 1 ? found[0] : undefined;
  })();

/** Finds the one behind a name. People and houses nobody has met yet are found when they turn up. */
export function settle(party: Party): Party {
  if (party.kind === 'player') return party;
  const official = officialCalled(party.name);
  if (official) {
    const met = Object.values(actors.get().byId).find(
      (actor) => actor.real && actor.handles.x?.toLowerCase() === official.handle.toLowerCase()
    );
    return {
      ...party,
      name: official.name,
      real: true,
      handle: official.handle,
      ...(met && { actorId: met.id })
    };
  }
  const actor = whoIsCalled(party.name);
  return actor
    ? {
        ...party,
        name: actor.name,
        real: party.real || actor.real,
        actorId: actor.id,
        handle: actor.handles.x
      }
    : party;
}

/** At the top of a house: nothing of this kind is signed without them. */
const TOP =
  /\b(chief|ceo|cto|coo|cfo|ciso|general counsel|founder|owner|managing director|chair(?:man|woman)?|(?<!vice )president)\b/i;
/** Leads the people whose work it is. */
const LEADS = /\b(head|director|vice president|vp|partner)\b/i;
const FILLER = new Set([
  'and',
  'the',
  'of',
  'team',
  'staff',
  'people',
  'office',
  'department',
  'head',
  'lead'
]);

interface Job {
  title: string;
  department: string;
}

/** Whether somebody's job is one of those named: a secret is known to the few who work on it, not to their whole floor. */
function worksOnIt({ title, department }: Job, who: string): boolean {
  if (/\b(everybody|everyone|all|whole)\b/i.test(who) || TOP.test(title)) return true;
  const jobs = plain(who)
    .split(' ')
    .filter((word) => word.length > 2 && !FILLER.has(word));
  const mine = plain(LEADS.test(title) ? `${title} ${department}` : title).replace(
    /\b(counsel|lawyer|attorney|solicitor)\b/g,
    'legal'
  );
  return jobs.some((job) => mine.includes(job.slice(0, 6)));
}

/** Their job in a house, when they have one there. */
function jobAt(actor: Actor, house: Party): Job | undefined {
  const own = currentCompany();
  if (own && (same(own.name, house.name) || same(own.legalName, house.name))) {
    const employee = activeEmployees().find(({ actorId }) => actorId === actor.id);
    if (employee) return { title: employee.title, department: '' };
  }
  const hq = tryService('hq');
  for (const firm of hq?.firms() ?? [])
    if (same(firm.name, house.name)) {
      const seat = hq?.staff(firm.id).find(({ actorId }) => actorId === actor.id);
      if (seat) return seat;
    }
  const job =
    actor.kind === 'org' || actor.kind === 'service' ? '' : (actor.occupation ?? actor.headline ?? '');
  return job && plain(job).includes(plain(house.name)) ? { title: job, department: '' } : undefined;
}

/** Whoever answers at the counter of a house is not told what its head has signed. */
const COUNTER = /\b(support|customer|help ?desk|sales development|receptionist)\b/i;

function partyOf(story: Story, actor: Actor): Party | undefined {
  const official = officeOf(actor);
  const office = official?.handle.toLowerCase();
  const org = actor.kind === 'org' ? orgOf(actor) : undefined;
  const own = story.parties.find((party) => {
    if (party.kind === 'player') return false;
    if (party.actorId === actor.id) return true;
    if (party.handle && (office ?? actor.handles.x?.toLowerCase()) === party.handle.toLowerCase())
      return true;
    if (same(party.name, actor.name) || (org && same(org.name, party.name))) return true;
    if (party.kind !== 'organisation') return false;
    const job = jobAt(actor, party);
    return !!job && worksOnIt(job, party.who);
  });
  // The White House does nothing of which its President would say that he never heard.
  return (
    own ??
    (official?.kind === 'leader' && leaderOf(official.country)?.handle === official.handle
      ? story.parties.find((party) => {
          const house = officialOf(party.handle);
          return house?.kind === 'office' && house.field === 'all' && house.country === official.country;
        })
      : undefined)
  );
}

export function side(story: Story, actor: Actor): Party | true | undefined {
  const party = partyOf(story, actor);
  if (story.witness?.actorId === actor.id) return true;
  if (story.known === 'picked')
    return story.picked.some(({ id }) => id === actor.id) ? (party ?? true) : undefined;
  if (story.known === 'everybody') return party;
  return party?.knows && !COUNTER.test(actor.occupation ?? '') ? party : undefined;
}

/** Everybody of this world who knows it now, as ids: for the memory of the world. */
export const knowers = (story: Story): Id[] =>
  story.known === 'me'
    ? []
    : [
        ...new Set([
          ...(story.witness ? [story.witness.actorId] : []),
          ...(story.known === 'picked'
            ? story.picked.map(({ id }) => id)
            : story.parties.flatMap(({ actorId, knows }) => (actorId && knows ? [actorId] : [])))
        ])
      ].filter((id) => getActor(id));

export const isPlayersOwn = (name: string): boolean => {
  const company = currentCompany();
  return (
    same(name, playerName()) || (!!company && (same(name, company.name) || same(name, company.legalName)))
  );
};

export const startSides = (): void => setSides(side);
export { insideMark };
