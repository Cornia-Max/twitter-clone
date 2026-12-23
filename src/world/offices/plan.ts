import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { describeCompany, isAbroad } from '@/world/companies';
import { getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { activeEmployees, companies } from '@/world/company';
import { sameTown, townName } from '@/world/head-office';
import { getPlayer } from '@/world/player';
import { knownFacts } from '@/world/public-facts';
import { headOffice, placeText } from './state';
import type { Cents, GeoPlace, Id } from '@/contracts/common';
import type { MoveKind, MovePlan } from './state';

const SYSTEM = `An organisation looks at moving its head office, or at opening another one, and somebody who knows both places works out what it really means. Be concrete and true to life: real rents, real taxes and real law of these two places as you know them, no advertising for either.
- desk_now, desk_there: what one desk in an ordinary good office costs there per month in US dollars, all in.
- moving_one: what relocating one member of staff costs the company in US dollars (movers, flights, a month of temporary flat, visa if a border lies between).
- weeks: from the decision until the day, with lease, permits, notice periods and building work. A handful of people need 2 to 8 weeks, thousands need 26 to 60.
- taxes: two short sentences in plain words: what the company pays there and no longer pays here, with the rates. What stays taxed where it was.
- law: one or two short sentences: which law and which authorities it lives under from then on, and what does NOT change (a company stays registered where it was founded until it files something else).
- papers: the real filings this needs, each under 14 words with the real name of the office or form, in order. 2 to 5.
- people: every one of the staff listed, by exact name. Each decides from their own life (family, flat, partner's job, visa, age, how they feel about the company) whether they come. In any real move a good part says no. says: one sentence in their own voice, spoken to the boss.
- share: how many of all the other staff come, 0 to 1. Far away, across a border or from a loved city it is low.
- welcome: who there would court them (the office, not a private name: "The mayor of Austin"), and what that office says.
- farewell: who in the old place takes it badly (governor, mayor, a trade union), and what that office says. Politicians want something: votes, taxes, somebody to blame.
- landlord: one sentence, how the owner of the old building takes it, with what the lease says.
- left: one sentence about those who stay behind: the cafe, the cleaners, the families.
Plain words, short, no polite padding. People may be angry.`;

const Voice = z.object({ who: z.string(), says: z.string().describe('one sentence') });
const Plan = z.object({
  desk_now: z.number(),
  desk_there: z.number(),
  moving_one: z.number(),
  weeks: z.number(),
  taxes: z.string(),
  law: z.string(),
  papers: z.array(z.string()),
  people: z.array(z.object({ name: z.string(), comes: z.boolean(), says: z.string() })),
  share: z.number(),
  welcome: Voice,
  farewell: Voice,
  landlord: z.string(),
  left: z.string()
});

/** Who sits in it, as far as this world knows. */
interface Subject {
  companyId: Id;
  name: string;
  about: string;
  heads: number;
  staff: { actorId: Id; name: string; title: string }[];
}

export function subjectOf(companyId: Id): Subject | null {
  const inside = tryService('hq')?.inside(companyId);
  const own = companies.get().items[companyId];
  const actor = getActor(companyId);
  const name = inside?.name ?? own?.name ?? actor?.name;
  if (!name) return null;
  const team = own
    ? activeEmployees().map(({ actorId, title }) => ({ actorId, title }))
    : (tryService('hq')?.staff(companyId) ?? []);
  const published = knownFacts(companyId)?.facts.numbers.find(({ of }) => of === 'staff')?.value;
  return {
    companyId,
    name,
    about: oneLine(
      [
        inside?.description ?? own?.description ?? actor?.bio ?? '',
        own && (isAbroad(own) ? `${describeCompany(own)}.` : `${own.type}, registered in ${own.state}.`)
      ]
        .filter(Boolean)
        .join(' ')
    ).slice(0, 400),
    heads: Math.max(1, Math.round(own ? team.length + 1 : (inside?.headcount ?? published ?? 200))),
    staff: team.slice(0, 10).flatMap(({ actorId, title }) => {
      const who = getActor(actorId);
      return who ? [{ actorId, name: who.name, title }] : [];
    })
  };
}

/** The town somebody typed or named: 'Austin', 'Austin, Texas', 'London'. Null when no map knows it. */
export async function townOf(text: string): Promise<GeoPlace | null> {
  const wanted = oneLine(text).trim().slice(0, 80);
  if (!wanted) return null;
  const [first] = await mirror.searchPlace(wanted).catch(() => []);
  if (first) return first;
  const [short] = await mirror.searchPlace(wanted.split(',')[0]).catch(() => []);
  return short ?? null;
}

const dollars = (value: number, least: number, most: number): Cents =>
  Math.round(clamp(Number.isFinite(value) ? value : least, least, most) * 100);

/** A place to rent there: a real office building or street of that town, always the same one. */
async function buildingIn(place: GeoPlace, seed: string): Promise<Pick<MovePlan, 'address' | 'spot'>> {
  const found = await tryService('outside')
    ?.find('[building=office]', place, 6000, 12)
    .catch(() => []);
  const good = (found ?? []).filter(({ address }) => address && /\d/.test(address));
  const one = good.length
    ? rng(`office:${seed}:${place.city}`).pick(good)
    : await tryService('outside')
        ?.nearest('office', place)
        .catch(() => undefined);
  if (!one || !sameTown({ ...one, city: one.city || place.city }, place)) return {};
  return {
    ...(one.address && { address: one.address.split(',')[0] }),
    spot: { lat: one.lat, lon: one.lon }
  };
}

/** What it would mean, before anybody says yes. One call. */
export async function planMove(
  companyId: Id,
  to: GeoPlace,
  kind: Exclude<MoveKind, 'close'>,
  options: { why?: string; lane?: 'live' | 'react' | 'ambient' } = {}
): Promise<MovePlan> {
  const subject = subjectOf(companyId);
  if (!subject) throw new Error('Nobody knows this company.');
  const now = await headOffice(companyId).catch(() => null);
  const desks = kind === 'move' ? subject.heads : Math.max(2, Math.round(subject.heads * 0.08));
  const [said, building] = await Promise.all([
    brain.json({
      task: 'offices.plan',
      lane: options.lane ?? 'live',
      system: SYSTEM,
      schema: Plan,
      maxTokens: 1800,
      prompt: [
        worldBrief({ news: 3 }),
        `Organisation: ${subject.name}. ${subject.about}`,
        `Now: ${now ? placeText(now.place) : 'works from the home of its owner'}. Staff: about ${subject.heads}.`,
        kind === 'move'
          ? `It wants to move its head office to ${placeText(to)}.`
          : `It wants to open one more office in ${placeText(to)}, for about ${desks} people. Its head office stays. "people" says who would go there, "farewell" who at home grumbles.`,
        options.why && `Why: ${oneLine(options.why).slice(0, 400)}`,
        subject.staff.length
          ? `Staff to ask:\n${subject.staff.map(({ name, title }) => `- ${name}, ${title}`).join('\n')}`
          : 'Nobody works there but the owner: "people" stays empty.',
        `Date: ${new Date(clock.now()).toDateString()}`
      ]
        .filter(Boolean)
        .join('\n\n')
    }),
    buildingIn(to, companyId)
  ]);
  const deskCents = dollars(said.desk_there, 40, 3000);
  const deskNowCents = now ? dollars(said.desk_now, 40, 3000) : 0;
  const share = clamp(said.share, 0, 1);
  const staff = subject.staff.map(({ actorId, name, title }) => {
    const answer = said.people.find((one) => one.name.trim().toLowerCase() === name.toLowerCase());
    return {
      actorId,
      name,
      title,
      comes: answer?.comes ?? false,
      says: oneLine(answer?.says ?? 'I have not decided.').slice(0, 240)
    };
  });
  const coming = Math.round(
    kind === 'move'
      ? staff.filter(({ comes }) => comes).length + Math.max(0, subject.heads - staff.length - 1) * share
      : desks * 0.4
  );
  const costs = [
    {
      what: `Deposit and first month for ${desks === 1 ? 'one desk' : `${desks.toLocaleString('en-US')} desks`}`,
      cents: deskCents * desks * 3
    },
    {
      what: coming === 1 ? 'Moving one person' : `Moving ${coming.toLocaleString('en-US')} people`,
      cents: dollars(said.moving_one, 200, 60_000) * coming
    },
    { what: 'Furniture, network and building work', cents: Math.round(deskCents * desks * 1.6) },
    kind === 'move' &&
      deskNowCents > 0 && { what: 'Notice period of the old lease', cents: deskNowCents * desks * 3 },
    { what: 'Lawyers, filings and permits', cents: Math.round(150_000 + 9_000 * Math.sqrt(desks) * 10) }
  ].filter((row): row is { what: string; cents: Cents } => !!row && row.cents > 0);
  const quote = ({ who, says }: { who: string; says: string }) => ({
    who: oneLine(who).slice(0, 80),
    says: oneLine(says)
      .replace(/^["“]|["”]$/g, '')
      .slice(0, 300)
  });
  // Without an office it is run from the home of its owner.
  const from = now?.place ?? (companies.get().items[companyId] ? getPlayer()?.home : undefined);
  return {
    to,
    ...(from && { from }),
    ...building,
    deskCents,
    deskNowCents,
    desks,
    costs,
    totalCents: costs.reduce((sum, { cents }) => sum + cents, 0),
    weeks: Math.round(clamp(said.weeks, 1, 78)),
    taxes: oneLine(said.taxes).slice(0, 500),
    law: oneLine(said.law).slice(0, 500),
    papers: said.papers.slice(0, 6).map((paper) => oneLine(paper).slice(0, 160)),
    staff,
    share,
    welcome: quote(said.welcome),
    farewell: quote(said.farewell),
    landlord: oneLine(said.landlord).slice(0, 300),
    left: oneLine(said.left).slice(0, 300)
  };
}

export { townName };
