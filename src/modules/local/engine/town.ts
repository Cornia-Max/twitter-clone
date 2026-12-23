import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { actors, getActor, rememberActor } from '@/world/actors';
import { askWhen, canCome, readWhen } from '@/world/appointment';
import { faces } from '@/world/faces';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { personaId } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { cash } from './money';
import { adjust, editAccount } from './billing';
import { complain, homeLoad } from './civic';
import { ownerPowers } from './property';
import { homeAccount, inWakingHours, local, owedOn } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { Petition } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The lists are handed in. */
    'local.petition': { petitionId: Id };
    /** The home has to be empty by then. */
    'local.leave': { landlordId: Id };
  }
}

const SYSTEM = `You invent the handful of ordinary people around one flat in a real town, for a life simulation. You get what is really there: an extract about the town and real places near the flat. Work out who lives and works around such a street in exactly this town, today.
Give eight people. One of them is the landlord named in the request, if there is one. The others differ in age, origin, money and temper, as neighbours do: somebody next door who hears everything, whoever runs the café or shop on the corner, a tradesperson, somebody from a school, somebody from the chamber of commerce or a trade association, a presenter or reporter of a small local station, and whoever else this street has.
- name: a name somebody of that age and origin there would really have. Never a real public person or business owner.
- role: what they are to the player, two to four words.
- job: what they do and where, concretely, with an invented name for a business. Real places may be mentioned as places.
- about: two sentences: their situation, and one thing they want or worry about at the moment that somebody else could have something to do with.
- voice: how they write a text message: length, spelling, dialect or language they mix in, habits.
- interests: three.
- hasNumber: whether they and the player would have each other's phone number.
- woman: whether they are a woman.
- warmth, temper, humour, distrust, tech: 0 to 10.
Real institutions stay what they are; you invent only people. Nobody exists to serve the player.`;

const Cast = z.object({
  people: z.array(
    z.object({
      name: z.string(),
      age: z.number(),
      role: z.string(),
      job: z.string(),
      about: z.string(),
      voice: z.string(),
      interests: z.array(z.string()),
      hasNumber: z.boolean(),
      woman: z.boolean(),
      warmth: z.number(),
      temper: z.number(),
      humour: z.number(),
      distrust: z.number(),
      tech: z.number()
    })
  )
});

async function whatIsThere(): Promise<string> {
  const { dwelling } = local.get();
  if (!dwelling) return '';
  const { place } = dwelling;
  const near = async (q: string): Promise<string[]> => {
    const query = new URLSearchParams({
      q,
      lat: String(place.lat),
      lon: String(place.lon),
      radius: '0.03',
      bounded: '1',
      limit: '6'
    });
    return fetch(`/api/mirror/places?${query}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ name: string }[]>) : []))
      .then((found) => found.map(({ name }) => name))
      .catch(() => []);
  };
  const about = await mirror.wikiSummary(place.city);
  const cafes = await near('[amenity=cafe]');
  const schools = await near('[amenity=school]');
  return [
    `Town: ${place.city}, ${place.region}, ${place.country}`,
    about && `About it: ${about.extract.slice(0, 900)}`,
    cafes.length && `Cafes nearby: ${cafes.join('; ')}`,
    schools.length && `Schools nearby: ${schools.join('; ')}`,
    `The flat: ${dwelling.address}, ${dwelling.tenure === 'rent' ? 'rented' : 'owned with a mortgage'}`
  ]
    .filter(Boolean)
    .join('\n');
}

const RETRY = 6 * HOUR;
let triedAt = 0;

let casting: { now: boolean; work: Promise<void> } | undefined;

/** Works out once who the neighbours are. They stay for good. `now`: something has just happened in the street, so somebody waits for them. */
export function castTown(at: Ms = clock.now(), now = false): Promise<void> {
  // Whoever is waited for does not stand in the queue of the background.
  if (casting && (casting.now || !now)) return casting.work;
  const mine = { now, work: Promise.resolve() };
  casting = mine;
  mine.work = cast(at, now).finally(() => {
    if (casting === mine) casting = undefined;
  });
  return mine.work;
}

async function cast(at: Ms, now: boolean): Promise<void> {
  const { dwelling, town } = local.get();
  if (!dwelling || town.place === dwelling.id || (!now && at - triedAt < RETRY) || !brainAvailable('ambient'))
    return;
  triedAt = at;
  const landlord = dwelling.landlordId ? getActor(dwelling.landlordId) : undefined;
  const { people } = await brain
    .json({
      task: 'local.town',
      lane: now ? 'react' : 'ambient',
      system: SYSTEM,
      prompt: `${await whatIsThere()}\n${landlord ? `Landlord: ${landlord.name}${landlord.age ? `, ${landlord.age}` : ''}` : 'There is no landlord.'}`,
      maxTokens: 3200,
      schema: Cast
    })
    .catch(() => ({ people: [] }));
  if (people.length < 4 || local.get().dwelling?.id !== dwelling.id || local.get().town.place === dwelling.id)
    return;
  const found: { id: Id; role: string }[] = [];
  people.slice(0, 9).forEach((one, i) => {
    const isLandlord = !!landlord && one.name.trim().toLowerCase() === landlord.name.toLowerCase();
    const seed = `town:${dwelling.id}:${i}`;
    const id = isLandlord ? landlord.id : personaId(seed);
    const share = (value: number): number => clamp(value / 10, 0.03, 0.97);
    const details = {
      occupation: one.job.trim().slice(0, 140),
      headline: one.job.trim().slice(0, 140),
      bio: `${one.role.trim()} of the player in ${dwelling.place.city}. ${one.about.trim()}`.slice(0, 420),
      voice: one.voice.trim().slice(0, 240),
      interests: one.interests.map((interest) => interest.trim()).slice(0, 4),
      traits: {
        warmth: share(one.warmth),
        temper: share(one.temper),
        humor: share(one.humour),
        skepticism: share(one.distrust),
        techSavvy: share(one.tech),
        generosity: share(one.warmth * 0.6),
        activity: 0.35 + rng(seed).next() * 0.3
      }
    };
    if (isLandlord) actors.set((s) => void Object.assign(s.byId[id], details));
    else {
      const mail = one.name
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z ]/g, '')
        .trim()
        .replace(/ +/g, '.');
      rememberActor({
        ...details,
        id,
        kind: 'persona',
        name: one.name.trim().slice(0, 50),
        real: false,
        simulatable: true,
        handles: {
          email: `${mail || id}@gmail.com`,
          ...(one.hasNumber && { phone: simulatedPhoneNumber(seed) })
        },
        avatarUrl: faces().any(seed, one.woman ? 'woman' : 'man', one.age),
        location: dwelling.place.city,
        age: Math.round(clamp(one.age, 16, 90)),
        reach: 120,
        relation: { sentiment: 6, familiarity: one.hasNumber ? 34 : 14, notes: [] }
      });
    }
    found.push({ id, role: one.role.trim().slice(0, 60) });
  });
  local.set((s) => void (s.town = { place: dwelling.id, people: found, at }));
}

export const townspeople = (): { actor: Actor; role: string }[] =>
  local.get().town.people.flatMap(({ id, role }) => {
    const actor = getActor(id);
    return actor ? [{ actor, role }] : [];
  });

/* ----------------------------------------------------- petitions -------------------------------------------------- */

const COLLECTING: Ms = 12 * DAY;
/** Most sign in the first days, when everybody still talks about it. */
export const signatures = ({ at, reach }: Petition, now: Ms): number =>
  Math.max(1, Math.round(reach * (1 - Math.exp(-Math.max(0, Math.min(now - at, COLLECTING)) / (3.2 * DAY)))));

onTask('local.petition', ({ petitionId }, { at }) => {
  const petition = local.get().petitions.find(({ id }) => id === petitionId);
  if (!petition || petition.answeredAt) return;
  local.set((s) => {
    const mine = s.petitions.find(({ id }) => id === petitionId);
    if (mine) mine.answeredAt = at;
  });
  const count = signatures(petition, at);
  const name = getActor(petition.byId)?.name ?? 'A neighbour';
  record({
    text: `${name} handed in a petition with ${count} signatures at the city hall of ${local.get().dwelling?.place.city}: ${petition.demand}`,
    who: [petition.byId],
    public: true,
    weight: 0.35,
    at,
    key: petitionId
  });
  if (count >= 25)
    publishHeadline({
      title: `${count} residents sign petition over ${playerName()}`,
      facts: `${name} collected ${count} signatures in ${local.get().dwelling?.place.city} and handed them in at the city hall. Demand: ${petition.demand}`,
      kind: 'controversy',
      about: 'player',
      importance: clamp(count / 1500, 0.03, 0.2),
      tags: ['local', 'petition'],
      at
    });
  complain(petition.byId, `${count} residents demand: ${petition.demand}`, at);
});

/* ------------------------------------------------- what neighbours can do ------------------------------------------ */

const sentence = (text: string | undefined): string => (text ?? '').trim().replace(/\s+/g, ' ').slice(0, 260);

function neighbourPowers(actor: Actor): Power[] {
  const { petitions, dwelling } = local.get();
  if (!dwelling) return [];
  const load = homeLoad();
  const mine = petitions.find(({ byId, answeredAt }) => byId === actor.id && !answeredAt);
  return [
    ...(load.drawn > 600
      ? [
          {
            id: 'complain_to_city',
            what: `file a complaint with the city about the player's servers at home. They draw ${(load.drawn / 1000).toFixed(1)} kW and hum day and night, about ${Math.round(load.decibels)} dB at the wall. text: the complaint, one sentence.`,
            weight: 0.3,
            allow: ({ text }: { text?: string }) =>
              !text
                ? 'a complaint needs words'
                : local
                      .get()
                      .complaints.some(({ byId, at }) => byId === actor.id && clock.now() - at < 14 * DAY)
                  ? 'you complained less than two weeks ago'
                  : true,
            run: ({ text }: { text?: string }, moment?: { at: Ms }) => {
              complain(actor.id, sentence(text), moment?.at);
              return `${actor.name} complained to the city about ${playerName()}: ${sentence(text)}`;
            }
          }
        ]
      : []),
    {
      id: 'start_petition',
      toPlayer: true,
      what: 'collect signatures in the neighbourhood for something the player should do or stop. Only over something that really bothers people here. text: the demand, one sentence.',
      when: 'alone',
      public: true,
      weight: 0.3,
      allow: ({ text }) =>
        !text
          ? 'a petition needs a demand'
          : mine || petitions.some(({ answeredAt }) => !answeredAt)
            ? 'a petition is already going round'
            : true,
      run: ({ text }, moment) => {
        const at = moment?.at ?? clock.now();
        const id = newId('petition');
        const reach = Math.round(rng(id).pareto(9, 1.1) * (1 + load.drawn / 4000));
        local.set(
          (s) =>
            void s.petitions.push({
              id,
              byId: actor.id,
              demand: sentence(text),
              at,
              reach: Math.min(900, reach)
            })
        );
        schedule('local.petition', { petitionId: id }, { at: at + COLLECTING });
        return `${actor.name} started a petition in ${dwelling.place.city}: ${sentence(text)}`;
      }
    },
    {
      id: 'tell_the_paper',
      toPlayer: true,
      what: 'tell the local paper something about the player that you know and that people here would want to read. text: what happened, one or two factual sentences.',
      when: 'alone',
      weight: 0.25,
      allow: ({ text }) => (text ? true : 'the paper wants to know what happened'),
      run: ({ text }, moment) => {
        publishHeadline({
          title: sentence(text).slice(0, 120),
          facts: `${actor.name}, ${actor.occupation ?? 'a resident'} in ${dwelling.place.city}, told the local paper: ${sentence(text)}`,
          kind: 'other',
          about: 'player',
          actorId: actor.id,
          importance: 0.06,
          tags: ['local'],
          at: moment?.at
        });
        return `${actor.name} told the local paper: ${sentence(text)}`;
      }
    },
    ...(tryService('outside') && actor.relation.familiarity >= 12
      ? [
          {
            id: 'invite_over',
            what:
              'invite the player to something in the neighbourhood: coffee, a game, a street party, a meeting of the association. text: ' +
              askWhen(dwelling.place.city, dwelling.place.timezone) +
              '; then what it is, a few words.',
            weight: 0.2,
            allow: ({ text = '' }: { text?: string }) =>
              readWhen(text).rest ? canCome(text, dwelling.place.timezone) : 'say what it is',
            run: async ({ text = '' }: { text?: string }, moment?: { at: Ms }) => {
              const outside = tryService('outside');
              if (!outside) return '';
              const { rest, at = inWakingHours((moment?.at ?? clock.now()) + DAY) } = readWhen(
                text,
                dwelling.place.timezone
              );
              outside.arrange({
                kind: 'town.invitation',
                title: sentence(rest).slice(0, 60),
                place: await outside.nearest('cafe', dwelling.place),
                at,
                until: at + 2 * HOUR,
                withIds: [actor.id],
                situation: `${actor.name} (${actor.occupation ?? 'neighbour'}) invited the player: ${sentence(rest)}`,
                note: sentence(rest)
              });
              return `${actor.name} invited ${playerName()}: ${sentence(rest)}`;
            }
          }
        ]
      : [])
  ];
}

function landlordPowers(actor: Actor): Power[] {
  const account = homeAccount('rent');
  if (!account?.fixed || account.issuerId !== actor.id) return [];
  const { fixed, currency } = account;
  const late = owedOn(account.id).filter(({ status }) => status !== 'open');
  return [
    ...(late.length
      ? [
          {
            id: 'grant_more_time',
            what: 'let the player pay the overdue rent later. amount: days, 3 to 30.',
            run: ({ amount = 7 }: { amount?: number }, moment?: { at: Ms }) => {
              const until = (moment?.at ?? clock.now()) + clamp(amount, 3, 30) * DAY;
              local.set((s) => {
                for (const bill of s.bills) if (late.some(({ id }) => id === bill.id)) bill.holdUntil = until;
              });
              return `${actor.name} gives the player until ${new Date(until).toDateString()} to pay the rent.`;
            }
          },
          {
            id: 'waive_late_fee',
            what: 'forget the late fee.',
            allow: () =>
              account.fees.some(({ label }) => /late/i.test(label)) ? true : 'there is no late fee',
            run: () => {
              editAccount(
                account.id,
                (draft) => void (draft.fees = draft.fees.filter(({ label }) => !/late/i.test(label)))
              );
              return `${actor.name} waived the late fee.`;
            }
          }
        ]
      : []),
    {
      id: 'change_rent',
      what: `change the monthly rent, now ${cash(fixed.amount, currency)}, from the month after next. amount: the new rent in ${currency}, at most 10% more than now, and only once a year.`,
      allow: ({ amount }) =>
        !amount || amount < fixed.amount * 0.5 || amount > fixed.amount * 1.1
          ? 'the law allows at most 10% more'
          : actor.relation.notes.some(
                ({ text, at }) => text.startsWith('Changed the rent') && clock.now() - at < 365 * DAY
              )
            ? 'you changed it less than a year ago'
            : true,
      run: ({ amount = fixed.amount }) => {
        editAccount(account.id, (draft) => {
          if (draft.fixed) draft.fixed.amount = Math.round(amount);
        });
        actors.set(
          (s) =>
            void s.byId[actor.id].relation.notes.push({
              at: clock.now(),
              text: `Changed the rent to ${cash(amount, currency)}`
            })
        );
        return `${actor.name} set the rent to ${cash(amount, currency)} a month.`;
      }
    },
    {
      id: 'pay_for_trouble',
      what: `take money off the next rent because something in the flat is broken or the player repaired it. amount: in ${currency}, at most half a month.`,
      allow: ({ amount }) => (amount && amount <= fixed.amount / 2 ? true : 'at most half a month'),
      run: ({ amount = 0 }) => {
        adjust(account.id, 'Rent reduction', -Math.round(amount));
        return `${actor.name} takes ${cash(amount, currency)} off the next rent.`;
      }
    },
    {
      id: 'end_tenancy',
      what: 'give the player 60 days to leave the flat. A big step: only over unpaid rent, repeated trouble with the house, or because the flat is really needed. text: the reason, one sentence.',
      weight: 0.6,
      allow: ({ text }) => (text ? true : 'notice needs a reason'),
      run: ({ text }, moment) => {
        schedule(
          'local.leave',
          { landlordId: actor.id },
          { at: (moment?.at ?? clock.now()) + 60 * DAY, key: 'local:leave' }
        );
        return `${actor.name} gave the player 60 days to leave the flat: ${sentence(text)}`;
      }
    }
  ];
}

onTask('local.leave', ({ landlordId }, { at }) => {
  const account = homeAccount('rent');
  // They moved out in time.
  if (account?.issuerId !== landlordId) return;
  editAccount(account.id, (draft) => {
    draft.status = 'cut';
    draft.since = at;
  });
  record({
    text: `${playerName()} lost the flat: the notice of ${getActor(landlordId)?.name} ran out.`,
    who: [landlordId],
    weight: 0.6,
    at
  });
  bus.emit('local.supply', { at });
});

/** What people around the player's home can really do. */
export function townPowers(actor: Actor): Power[] {
  const lives = local.get().town.people.some(({ id }) => id === actor.id);
  return [
    ...ownerPowers(actor),
    ...(actor.id === local.get().dwelling?.landlordId ? landlordPowers(actor) : []),
    ...(lives ? neighbourPowers(actor) : [])
  ];
}

/** Below this a computer at home is a computer at home. */
const HEARD = 600;
/** What people next door notice by themselves: it hums day and night, more than the last time somebody spoke of it. */
export async function hearServers(at: Ms): Promise<void> {
  const { drawn, decibels } = homeLoad();
  const before = local.get().heard;
  if (drawn < HEARD) {
    // Quiet for three weeks, and the next noise is news again.
    if (before && at - before.at > 21 * DAY) local.set((s) => void delete s.heard);
    return;
  }
  if (before && drawn < before.watts * 1.7) return;
  local.set((s) => void (s.heard = { watts: Math.round(drawn), at }));
  await castTown(at, true);
  const people = local.get().town.people.map(({ id }) => id);
  if (!people.length) return;
  const about = `Machines run in ${playerName()}'s home next to you, day and night${before ? ', and lately it has become more' : ' for some days now'}: a steady hum of roughly ${Math.round(decibels)} dB through the wall${drawn > 1500 ? ', and warm air at the back' : ''}. Nobody has told the neighbours what it is.`;
  tryService('agency')?.stir({ actorIds: rng(`${about}:${at}`).sample(people, 2), about, pressing: true });
}
