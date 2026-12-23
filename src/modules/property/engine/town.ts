import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard } from '@/world/actors';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { rulesAt } from './country';
import { callFlexible, plannerOf } from './grid';
import { clerkOf } from './holding';
import { pay } from './money';
import {
  dayOf,
  editHolding,
  editProject,
  fullAddress,
  holdingById,
  holdings,
  live,
  projectById
} from './state';
import { letter, person, tellPeople } from './voice';
import type {} from '@/contracts/government';
import type { Ability, Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Visit } from '@/contracts/outside';
import type { Holding, Listing, Project } from '@/contracts/property';
import type { Power } from '@/world/powers';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'property.decide': { projectId: Id };
    /** How the people around the hall live with it. */
    'property.town': { holdingId: Id };
  }
}

/* -------------------------------------------------- who lives next door ------------------------------------------- */

const NEIGHBOURS = [
  {
    job: 'Nurse on early shifts',
    bio: 'Needs her sleep, writes to the town when something is wrong, brings others along.'
  },
  {
    job: 'Retired electrician',
    bio: 'Knows what a transformer sounds like, measures noise with his phone, has time.'
  },
  {
    job: 'Owner of a small bakery',
    bio: 'Starts at three in the morning; a power cut ruins the whole day. Speaks for the shops on the street.'
  },
  {
    job: 'Teacher with two small children',
    bio: 'Active in the residents\u2019 association, friendly until not taken seriously.'
  }
];
export const neighboursOf = ({ place, address, area }: Listing): Actor[] =>
  NEIGHBOURS.map(({ job, bio }, i) =>
    person(`neighbour:${place.lat.toFixed(3)},${place.lon.toFixed(3)}:${i}`, {
      job,
      place,
      domain: 'residents.example',
      bio: `Lives near ${address.replace(/^\d+ /, '')}, ${area}. ${bio}`
    })
  );
/** They hear of it; what they do about it is their business. */
export function tellNeighbours({ listing }: Holding, about: string, count = 3): void {
  if (listing.homesM > 700) return;
  const people = neighboursOf(listing).slice(0, listing.homesM < 200 ? count : 1);
  for (const { id } of people) tellPeople([id], about);
  tryService('agency')?.stir({ actorIds: people.map(({ id }) => id), about, within: 6 * DAY });
}

/* -------------------------------------------------------- permits ------------------------------------------------- */

const needsHearing = (project: Project, { listing }: Holding): boolean =>
  listing.zoning.dataHall !== 'allowed' || project.design.homesDb > project.design.nightLimitDb;

export function fileTown(projectId: Id, at: Ms): void {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (!project || !holding) return;
  const rules = rulesAt(holding.listing.place);
  const r = rng(`permit:${projectId}:${at}`);
  const hearing = needsHearing(project, holding);
  // Governments make offices faster or slower.
  const pace = tryService('government')?.factor('permits', holding.listing.place.countryCode) ?? 1;
  const days = Math.round((r.int(...rules.permitDays) + (hearing ? 25 : 0)) * pace);
  const decideAt = at + days * DAY;
  editProject(
    projectId,
    (p) =>
      void (p.permit = {
        status: hearing ? 'hearing' : 'filed',
        filedAt: at,
        decideAt,
        conditions: [],
        objections: []
      })
  );
  const clerk = clerkOf(holding.listing);
  const what = `${playerName()} applied to turn ${fullAddress(holding.listing)} (zone ${holding.listing.zoning.code}) into a data hall: ${project.design.itKw} kW, ${project.design.coolers.units} cooling units, ${project.design.generators.units} generators with ${project.design.generators.litres} litres of diesel, about ${project.design.homesDb} dB at the nearest homes ${holding.listing.homesM} m away, ${project.design.nightLimitDb} dB allowed by night.`;
  tellPeople([clerk.id], what, at, 0.5);
  schedule('property.decide', { projectId }, { at: decideAt, key: `property:decide:${projectId}` });
  tellNeighbours(holding, `${what} Residents can object at the town until ${dayOf(decideAt - 5 * DAY)}.`);
  if (hearing) arrangeHearing(project, holding, decideAt - 2 * DAY, what);
}
function arrangeHearing(project: Project, holding: Holding, at: Ms, what: string): void {
  const outside = tryService('outside');
  if (!outside) return;
  const { place } = holding.listing;
  const hall = tryService('locality')?.townHall(place);
  const hour = (((at / HOUR + place.lon / 15) % 24) + 24) % 24;
  const evening = Math.round((at + (18.5 - hour) * HOUR) / (30 * MINUTE)) * 30 * MINUTE;
  void outside
    .nearest('government', place)
    .catch(() => ({
      ...place,
      id: `hall:${place.city}`,
      name: hall?.name ?? 'Town hall',
      kind: 'government' as const
    }))
    .then((where) => {
      const visit = outside.arrange({
        kind: 'property.hearing',
        title: `Council hearing: ${project.name}`,
        place: where,
        at: evening,
        until: evening + HOUR,
        withIds: [
          clerkOf(holding.listing).id,
          ...neighboursOf(holding.listing)
            .slice(0, 2)
            .map(({ id }) => id)
        ],
        situation: `Public hearing of the council. ${what} The council hears the applicant and the residents and then decides. ${objectionsText(project.id)}`,
        ref: project.id,
        byVideo: true
      });
      editProject(project.id, (p) => void (p.permit && (p.permit.visitId = visit.id)));
    });
}
const objectionsText = (projectId: Id): string => {
  const list = projectById(projectId)?.permit?.objections ?? [];
  return list.length
    ? `Objections so far: ${list.map(({ name, text }) => `${name}: ${text}`).join(' / ')}`
    : 'No written objections so far.';
};

function decide(
  projectId: Id,
  decision: { grant: boolean; conditions: string[]; why: string },
  at: Ms
): void {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (!project?.permit || !holding || project.permit.status === 'granted') return;
  const { grant, conditions, why } = decision;
  editProject(projectId, (p) => {
    if (!p.permit) return;
    Object.assign(p.permit, { status: grant ? 'granted' : 'refused', conditions, why });
    p.log.push({
      at,
      text: grant
        ? `Permit granted${conditions.length ? ` with ${conditions.length} conditions` : ''}`
        : 'Permit refused'
    });
  });
  const hall = tryService('locality')?.townHall(holding.listing.place).name ?? 'The town';
  const facts = `${hall} ${grant ? 'granted' : 'refused'} the permit for the data hall at ${fullAddress(holding.listing)}. ${why}${conditions.length ? ` Conditions: ${conditions.join('; ')}.` : ''}`;
  record({ text: facts, public: true, weight: 0.55, at });
  if (project.permit.status === 'hearing' || !grant)
    publishHeadline({
      title: `${grant ? 'Council approves' : 'Council rejects'} data hall on ${holding.listing.address.replace(/^\d+ /, '')}`,
      facts,
      kind: 'other',
      about: 'player',
      importance: 0.12,
      tags: ['data center', holding.listing.place.city],
      at
    });
  void letter(clerkOf(holding.listing).id, {
    subject: `Permit ${grant ? 'granted' : 'refused'}: ${project.name}`,
    facts,
    at,
    plain: true
  });
}

onTask('property.decide', async ({ projectId }, { at }) => {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (
    !project?.permit ||
    !holding ||
    !live(holding) ||
    project.permit.status === 'granted' ||
    project.permit.status === 'refused'
  )
    return;
  const contested = project.permit.status === 'hearing' || project.permit.objections.length > 0;
  if (!contested)
    return decide(
      projectId,
      { grant: true, conditions: [], why: 'The use is allowed in this zone and nobody objected.' },
      at
    );
  if (!brainAvailable('react')) return { retryIn: 3 * HOUR };
  const clerk = clerkOf(holding.listing);
  const ruling = await brain.json({
    task: 'property.council',
    lane: 'react',
    system:
      'You are the elected council of a town and decide about a building application after a public hearing. Weigh the law of the zone, noise, traffic, jobs, the power supply of the street and what residents say. Councils approve most sound projects, often with conditions, and refuse those that break limits or where the applicant did not take residents seriously. Answer with the decision, one sentence of reasons and at most three short conditions.',
    prompt: `${actorCard(clerk)}\n<application>${project.design.itKw} kW data hall at ${fullAddress(holding.listing)}, zone ${holding.listing.zoning.code} (${holding.listing.zoning.dataHall === 'variance' ? 'not foreseen there, needs an exception' : holding.listing.zoning.dataHall === 'hearing' ? 'possible after a hearing' : 'allowed'}). Noise at the nearest homes ${project.design.homesDb} dB, limit ${project.design.nightLimitDb} dB by night. ${project.design.generators.units} diesel generators. Water ${project.design.waterM3Day} m³ a day. Line ${holding.grid.feeder.name}: ${holding.grid.feeder.othersKw} of ${holding.grid.feeder.limitKw} kW used by ${holding.grid.feeder.homes} homes.</application>\n<hearing>The applicant did not attend. ${objectionsText(projectId)}</hearing>`,
    schema: z.object({ grant: z.boolean(), reason: z.string(), conditions: z.array(z.string()) }),
    maxTokens: 260
  });
  decide(
    projectId,
    { grant: ruling.grant, conditions: ruling.conditions.slice(0, 3), why: ruling.reason },
    at
  );
});

/** What the council can do in the room. */
export function hearingOutcomes(visit: Visit): Ability[] {
  const project = projectById(visit.ref ?? '');
  if (project?.permit?.status !== 'hearing' && project?.permit?.status !== 'filed') return [];
  const at = clock.now();
  return [
    {
      id: 'grant_permit',
      what: 'the council approves the data hall. text: conditions, separated by semicolons, or "none"',
      run: ({ text = '' }) => {
        const conditions = /^none\.?$/i.test(text.trim())
          ? []
          : text
              .split(';')
              .map((c) => c.trim())
              .filter(Boolean)
              .slice(0, 4);
        decide(project.id, { grant: true, conditions, why: 'Decided after a public hearing.' }, at);
        return `The council approved ${project.name}.`;
      }
    },
    {
      id: 'refuse_permit',
      what: 'the council rejects the data hall. text: the reason in one sentence',
      run: ({ text = '' }) => {
        decide(project.id, { grant: false, conditions: [], why: text }, at);
        return `The council rejected ${project.name}. ${text}`;
      }
    }
  ];
}

/* ------------------------------------------------- living next to it ---------------------------------------------- */

export const planTown = (holdingId: Id, at: Ms): void =>
  void schedule('property.town', { holdingId }, { at: at + 11 * DAY, key: `property:town:${holdingId}` });
onTask('property.town', ({ holdingId }, { at }) => {
  const holding = holdingById(holdingId);
  if (!holding?.siteId || !live(holding)) return;
  planTown(holdingId, at);
  const noise = tryService('halls')?.chain(holding.siteId)?.noise;
  if (!noise) return;
  const limit = rulesAt(holding.listing.place).nightDb;
  if (noise.homesDb > limit)
    tellNeighbours(
      holding,
      `At night the coolers of the data hall of ${playerName()} at ${fullAddress(holding.listing)} are heard at ${Math.round(noise.homesDb)} dB in the bedrooms next door, ${limit} dB are allowed. It goes on for days.`,
      holding.complaints.length > 2 ? 4 : 2
    );
});

/** A line sags or fails: everybody on it notices, not only the hall. */
export function streetEvent(event: {
  feeder: { id: string; name: string; utility: string; homes: number; sensitive?: string };
  state: string;
  at: Ms;
  cause?: string;
  hours?: number;
  siteId?: Id;
}): void {
  const { feeder, state, at, cause, hours = 2, siteId } = event;
  const near = holdings().filter((h) => h.grid.feeder.id === feeder.id);
  const holding = near.find((h) => h.siteId === siteId) ?? near[0];
  if (!holding) return;
  const { listing } = holding;
  if (state === 'sagging' && siteId) {
    callFlexible(siteId, at);
    tellPeople(
      [plannerOf(listing).id],
      `The voltage on line ${feeder.name} fell on ${dayOf(at)} because of the load at ${fullAddress(listing)}.`,
      at
    );
  }
  if (state !== 'failed') return;
  const mine = !!siteId;
  const text = `${feeder.homes} homes around ${listing.address.replace(/^\d+ /, '')} in ${listing.place.city} lost power for about ${Math.round(hours)} hours: ${cause ?? 'a fault on the line'}.${feeder.sensitive ? ` ${feeder.sensitive[0].toUpperCase()}${feeder.sensitive.slice(1)} is on the same line.` : ''}${mine ? ` The data hall of ${playerName()} hangs on it.` : ''}`;
  record({ text, who: neighboursOf(listing).map(({ id }) => id), public: true, weight: 0.6, at });
  publishHeadline({
    title: `Power cut hits ${feeder.homes.toLocaleString('en-US')} homes in ${listing.place.city}`,
    facts: text,
    kind: 'outage',
    about: mine ? 'player' : 'world',
    importance: mine ? 0.22 : 0.08,
    tags: ['power', listing.place.city],
    at
  });
  const home = tryService('locality')?.home();
  if (
    home &&
    Math.hypot(
      home.lat - listing.place.lat,
      (home.lon - listing.place.lon) * Math.cos((home.lat * Math.PI) / 180)
    ) *
      111 <
      1.6
  )
    tryService('locality')?.cutHome({ cause: cause ?? 'a fault on the line', hours, at });
  if (!mine) return;
  tryService('agency')?.stir({
    actorIds: [
      plannerOf(listing).id,
      ...neighboursOf(listing)
        .slice(0, 3)
        .map(({ id }) => id)
    ],
    about: text,
    within: DAY
  });
}

/** What residents and the town can do. */
export function neighbourPowers(actor: Actor): Power[] {
  const holding = holdings().find(({ listing }) => neighbourIds(listing).includes(actor.id));
  if (!holding) return [];
  const project = holding.projectId ? projectById(holding.projectId) : undefined;
  const where = fullAddress(holding.listing);
  const list: (Power | false | undefined)[] = [
    project?.permit &&
      ['filed', 'hearing'].includes(project.permit.status) &&
      !project.permit.objections.some(({ actorId }) => actorId === actor.id) && {
        id: 'object_to_works',
        what: `object at the town to the data hall planned at ${where}. text: your reason in one or two sentences.`,
        weight: 0.4,
        public: true,
        allow: ({ text }) => (text?.trim() ? true : 'say why'),
        run: ({ text = '' }, moment) => {
          editProject(
            project.id,
            (p) =>
              void p.permit?.objections.push({
                actorId: actor.id,
                name: actor.name,
                text: text.slice(0, 300),
                at: moment?.at ?? clock.now()
              })
          );
          return `${actor.name} objected to the data hall at ${where}: ${text}`;
        }
      },
    !!holding.siteId && {
      id: 'complain_about_hall',
      what: `file a complaint with the town about the data hall at ${where}. text: what bothers you, one or two sentences.`,
      weight: 0.4,
      public: true,
      allow: ({ text }) =>
        !text?.trim()
          ? 'say what is wrong'
          : holding.complaints.some((c) => c.actorId === actor.id && clock.now() - c.at < 9 * DAY)
            ? 'you complained only days ago'
            : true,
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        editHolding(
          holding.id,
          (h) => void h.complaints.push({ at, actorId: actor.id, name: actor.name, text: text.slice(0, 300) })
        );
        const count = holding.complaints.length + 1;
        const clerk = clerkOf(holding.listing);
        void letter(clerk.id, {
          subject: `Complaint about ${holding.title}`,
          facts: `A resident complained about the data hall at ${where}: "${text}". It is complaint number ${count}.`,
          at,
          plain: true
        });
        if (count >= 3)
          tryService('agency')?.stir({
            actorIds: [clerk.id],
            about: `${count} residents' complaints about the data hall of ${playerName()} at ${where}. Latest: ${text}`
          });
        return `${actor.name} complained to the town about the data hall at ${where}: ${text}`;
      }
    }
  ];
  return list.filter((p): p is Power => !!p);
}
const neighbourIds = (listing: Listing): Id[] => neighboursOf(listing).map(({ id }) => id);

export function townPowers(actor: Actor, stopWorks: (projectId: Id, why: string, at: Ms) => void): Power[] {
  const holding = holdings().findLast(({ listing }) => clerkOf(listing).id === actor.id);
  if (!holding) return [];
  const project = holding.projectId ? projectById(holding.projectId) : undefined;
  const where = fullAddress(holding.listing);
  const noise = holding.siteId ? tryService('halls')?.chain(holding.siteId)?.noise : undefined;
  const limit = rulesAt(holding.listing.place).nightDb;
  const list: (Power | false | undefined)[] = [
    project?.stage === 'building' && {
      id: 'stop_building_works',
      what: `stop the building works at ${where} for three weeks because rules were broken or residents are in danger. text: the reason, one sentence.`,
      weight: 0.55,
      public: true,
      allow: () =>
        holding.complaints.length || project.permit?.objections.length ? true : 'there is no ground for it',
      run: ({ text = 'Order of the town' }, moment) => {
        stopWorks(project.id, `The town stopped the works: ${text}`, moment?.at ?? clock.now());
        return `The town stopped the works at ${where}: ${text}`;
      }
    },
    !!noise && {
      id: 'fine_for_noise',
      what: `fine the player for noise at ${where}: ${Math.round(noise.homesDb)} dB measured, ${limit} dB allowed by night. amount: dollars, 250 to 25000.`,
      weight: 0.5,
      public: true,
      allow: ({ amount = 0 }) =>
        noise.homesDb <= limit
          ? 'the measurement is within the limit'
          : amount >= 250 && amount <= 25_000
            ? true
            : 'outside of the scale of fines',
      run: ({ amount = 250 }, moment) => {
        const cents = Math.round(clamp(amount, 250, 25_000) * 100);
        const at = moment?.at ?? clock.now();
        const hall = tryService('locality')?.townHall(holding.listing.place).name ?? 'The town';
        if (
          !pay({
            source: holding.payWith,
            amountCents: cents,
            merchant: hall,
            memo: `Noise at ${holding.title}`,
            category: 'fees',
            at
          }).ok
        )
          editHolding(holding.id, (h) => void (h.owedCents += cents));
        return `${hall} fined ${playerName()} ${usd(cents)} for noise at ${where}.`;
      }
    }
  ];
  return list.filter((p): p is Power => !!p);
}

export function followStreet(): Unsubscribe {
  return bus.on('feeder.state', streetEvent);
}
