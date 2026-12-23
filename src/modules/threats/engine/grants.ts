import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule, onTask } from '@/kernel/scheduler';
import { BRANDS } from '@/ui/brands';
import { accountsOf } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { deliverEmail, playerEmail, receiveSms } from '@/world/comms';
import { companies } from '@/world/company';
import { disclose, secretsOf } from '@/world/journal';
import { liquidCents, usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { playerName } from '@/world/player';
import { customerNotices, dataIsOut } from './aftermath';
import { program, reportable, submit } from './bounty';
import { TRADE_OF } from './crews';
import { deface, flood, mine, takeData, testCards, trick, tryKey } from './deeds';
import { begin, notice, trace } from './incidents';
import { readLetter } from './letter';
import { staffOfPlayer } from './look';
import { putUp } from './pages';
import { EFFORT, secure } from './secure';
import { allIncidents, changeIncident, crewOf, openingOf, openings, threats } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Opening } from '@/contracts/security';
import type { Moment, Power } from '@/world/powers';
import type { Crew, StoredIncident } from './state';

/* What attackers, finders, insiders and the player's own people can do. Everything is offered only while the opening is
   really there; whether anybody does it is up to them. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.fix': { openingId: Id; byId: Id };
  }
}

const NOTHING = 'It led nowhere: what was open is closed now.';
const when = (moment?: Moment): Ms => moment?.at ?? clock.now();

/** What happened is known to whoever did it, and to nobody else until it shows. */
const outcome = (incident: StoredIncident | null, text: string): string => {
  if (!incident) return NOTHING;
  if (['defacement', 'flood', 'card_testing'].includes(incident.kind)) customerNotices(incident);
  return text;
};

const can = (opening: Opening, crew: Crew): boolean => crew.trades.includes(TRADE_OF[opening.kind]);

function keyPower(opening: Opening, crew: Crew): Power {
  const words = opening.ref === 'huggingface';
  return {
    id: 'use_found_key',
    what: `use ${opening.what}, found ${opening.where}: ${
      {
        spheron: 'order computers on their bill until they notice',
        stripe: 'copy the list of their customers',
        github: 'copy their private repositories, and see what else lies in them',
        huggingface:
          'replace the text on the page of their most downloaded model. text: the new text, in your voice'
      }[opening.ref] ?? 'log in to their machine and let it work for you'
    }`,
    when: 'alone',
    weight: 0.5,
    allow: ({ text }) => (words && !text ? 'needs the text' : true),
    run: async ({ text = '' }, moment) =>
      outcome(
        await tryKey(opening.id, crew.actorId, text, when(moment)),
        `${getActor(crew.actorId)?.name} used ${opening.what}.`
      )
  };
}

function openingPower(opening: Opening, crew: Crew): Power | null {
  const { actorId } = crew;
  const name = getActor(actorId)?.name;
  const base = { when: 'alone' as const, weight: 0.5 };
  switch (opening.kind) {
    case 'leaked_key':
      return keyPower(opening, crew);
    case 'open_ssh':
    case 'open_notebook':
      return {
        ...base,
        id: 'use_their_machine',
        what: `let their rented GPU work for you without asking: ${opening.what}`,
        run: async (_, moment) =>
          outcome(
            await mine(opening, opening.ref, actorId, when(moment)),
            `${name} runs something of their own on one of the player's machines.`
          )
      };
    case 'open_data':
      return allIncidents().some((i) => i.opening?.id === opening.id)
        ? null
        : {
            ...base,
            id: 'copy_data',
            what: `copy what lies open: ${opening.what}`,
            run: (_, moment) =>
              outcome(
                takeData(opening, actorId, when(moment)),
                `${name} copied ${opening.records} records from ${opening.where}.`
              )
          };
    case 'unshielded_site':
      // For somebody without a reason a small site is not worth the electricity.
      return opening.worth < 0.15 && crew.role === 'crook'
        ? null
        : {
            ...base,
            id: 'flood_site',
            what: `bury ${opening.where} under requests for some hours: slow for everybody, expensive for the owner`,
            run: (_, moment) => {
              const incident = flood(opening, actorId, when(moment));
              return outcome(incident, `${name} flooded ${opening.where} with requests.`);
            }
          };
    case 'unlimited_cards':
      return {
        ...base,
        id: 'test_cards',
        what: 'try out a list of stolen cards on their checkout',
        run: (_, moment) =>
          outcome(
            testCards(opening, actorId, when(moment)),
            `${name} tried stolen cards on the player's checkout.`
          )
      };
    case 'careless_staff': {
      const colleague = staffOfPlayer().find((c) => c.actorId === opening.ref);
      if (!colleague?.firmId) return null;
      return {
        ...base,
        id: 'fool_employee',
        what: `send ${getActor(opening.ref)?.name}, ${colleague.title} at ${colleague.firm}, a bill for something nobody ordered. text: what the bill says it is for, a few words`,
        allow: ({ text }) => (text ? true : 'needs what it is for'),
        run: ({ text = '' }, moment) =>
          outcome(
            trick(opening, actorId, colleague.firmId!, text, when(moment)),
            `${name} got ${colleague.firm} to pay a bill for ${text}.`
          )
      };
    }
    default:
      return null;
  }
}

/* ------------------------------------------------ writing to the player ------------------------------------------- */

/** Accounts of the player that a fake sign-in page could be about. Which ones they have is easy to guess. */
const baits = (): string[] =>
  [
    'google',
    'x',
    'chase',
    'paypal',
    'stripe',
    'github',
    'huggingface',
    'spheron',
    'runpod',
    'discord'
  ].filter((s) => accountsOf(s).length);

const wroteLately = (crew: Crew): boolean =>
  Object.values(threats.get().pages).some(
    (p) => p.actorId === crew.actorId && !p.downAt && clock.now() - p.createdAt < 6 * DAY
  );

function lures({ actorId, trades }: Crew): Power[] {
  if (!trades.includes('people')) return [];
  const ways = new Map(
    openings()
      .filter(({ kind }) => kind === 'public_address')
      .map((o) => [o.ref, o])
  );
  const services = baits();
  const list: Power[] = [];
  const crew = crewOf(actorId)!;
  const pick = (text: string): string =>
    services.find((s) => new RegExp(`\\b${BRANDS[s as keyof typeof BRANDS].name}\\b`, 'i').test(text)) ?? '';
  if (ways.has('mail') && playerEmail() && services.length && !wroteLately(crew))
    list.push({
      id: 'send_fake_notice',
      what: `mail the player as if you were a company they use, so that they sign in on your copy of its page. Companies: ${services.map((s) => BRANDS[s as keyof typeof BRANDS].name).join(', ')}. text: "From: <sender name>\\nSubject: <subject>\\n\\n<body>", names the company; the link is added below it`,
      when: 'alone',
      weight: 0.4,
      allow: ({ text }) => {
        const letter = readLetter(text);
        return !letter
          ? 'needs sender, subject and text'
          : pick(text!)
            ? true
            : 'has to name one of the companies';
      },
      run: ({ text = '' }, moment) => {
        const letter = readLetter(text)!;
        const at = when(moment);
        const page = putUp(pick(text), actorId, at);
        deliverEmail({
          from: { name: letter.from ?? page.brand, email: `no-reply@${page.host}` },
          subject: letter.subject,
          text: `${letter.body.replace(/https?:\/\/\S+/g, '').trim()}\n\nhttps://${page.host}/`,
          category: 'primary',
          // Some of them are caught on the way. The clumsier, the more.
          spam: chaos.chance(0.65 - crew.skill * 0.6),
          provenance: 'simulated',
          at
        });
        return `${getActor(actorId)?.name} sent the player a mail that pretends to come from ${page.brand}.`;
      }
    });
  if (ways.has('phone') && services.length && !wroteLately(crew))
    list.push({
      id: 'text_fake_notice',
      what: `text the player as if you were ${services.map((s) => BRANDS[s as keyof typeof BRANDS].name).join(' or ')}, with a link to your copy of its page. text: the message, one or two sentences, names the company`,
      when: 'alone',
      weight: 0.4,
      allow: ({ text }) => (text && pick(text) ? true : 'has to name one of the companies'),
      run: ({ text = '' }, moment) => {
        const at = when(moment);
        const page = putUp(pick(text), actorId, at);
        const thread = `+1 (${chaos.int(210, 980)}) 555-01${String(chaos.int(0, 99)).padStart(2, '0')}`;
        receiveSms({
          thread,
          body: `${text
            .replace(/https?:\/\/\S+/g, '')
            .trim()
            .slice(0, 280)} https://${page.host}/`,
          at
        });
        return `${getActor(actorId)?.name} sent the player a text that pretends to come from ${page.brand}.`;
      }
    });
  if (ways.has('mail') && playerEmail())
    list.push({
      id: 'send_fake_bill',
      what: `mail the player an invoice for something they never ordered, or as a supplier with new bank details, payable by PayPal or Zelle to ${getActor(actorId)?.handles.email}. amount: dollars, believable. text: "From: <sender name>\\nSubject: <subject>\\n\\n<body>"`,
      when: 'alone',
      weight: 0.4,
      allow: ({ text, amount = 0 }) =>
        !readLetter(text)
          ? 'needs sender, subject and text'
          : amount >= 20 && amount <= 25_000
            ? true
            : 'nobody would believe that amount',
      run: ({ text = '', amount = 0 }, moment) => {
        const letter = readLetter(text)!;
        const email = getActor(actorId)?.handles.email ?? '';
        deliverEmail({
          from: { name: letter.from ?? 'Accounts', email },
          subject: letter.subject,
          text: `${letter.body}\n\nAmount due: ${usd(Math.round(amount * 100))}\nPay to: ${email} (PayPal or Zelle)`,
          actorId,
          spam: chaos.chance(0.55 - crew.skill * 0.5),
          provenance: 'simulated',
          at: when(moment)
        });
        return `${getActor(actorId)?.name} sent the player a bill of ${usd(Math.round(amount * 100))} for nothing.`;
      }
    });
  return list;
}

/* ------------------------------------------------------ pressure -------------------------------------------------- */

/** What they may ask: more than it is worth, but nothing nobody could pay. */
const mostAsked = (): number => Math.max(500, Math.round(liquidCents() / 100) * 0.4);

function pressure(crew: Crew): Power[] {
  const { actorId } = crew;
  const mine = allIncidents().filter((i) => i.actorId === actorId && i.status !== 'over');
  const list: Power[] = [];
  const grip = mine.find((i) => !i.demand && (i.taken || i.kind === 'flood' || i.kind === 'takeover'));
  const name = getActor(actorId)?.name;
  if (grip && crew.role !== 'finder' && playerEmail()) {
    const most = mostAsked();
    list.push({
      id: 'demand_money',
      what: `write to the player that you have ${grip.taken ? `${grip.taken.records} ${grip.taken.what} of ${grip.target}` : `${grip.target} in your hands`} and want money. amount: dollars, 100 to ${Math.round(most)}. text: "Subject: <subject>\\n\\n<body>" in your voice`,
      when: 'alone',
      weight: 0.6,
      allow: ({ text, amount = 0 }) =>
        !readLetter(text)
          ? 'needs subject and text'
          : amount >= 100 && amount <= most
            ? true
            : `they cannot pay more than ${Math.round(most)}`,
      run: ({ text = '', amount = 0 }, moment) => {
        const at = when(moment);
        const letter = readLetter(text)!;
        const payTo = getActor(actorId)?.handles.email ?? '';
        const cents = Math.round(amount * 100);
        const dueAt = at + clamp(crew.patienceDays / 2, 2, 7) * DAY;
        changeIncident(grip.id, (i) => {
          i.demand = { cents, dueAt, payTo, paidCents: 0 };
          i.until = Math.max(i.until, dueAt + 3 * DAY);
        });
        notice(grip.id);
        trace(grip.id, `They asked for ${usd(cents)}.`, at);
        const proof =
          grip.taken && grip.opening
            ? `\n\n${grip.taken.records} records, from ${grip.opening.where.replace(/^in /, '')}`
            : '';
        deliverEmail({
          from: { name: name ?? 'unknown', email: payTo },
          subject: letter.subject,
          text: `${letter.body}${proof}\n\n${usd(cents)} by ${new Date(dueAt).toUTCString().slice(0, 16)}. PayPal or Zelle: ${payTo}`,
          actorId,
          important: true,
          provenance: 'simulated',
          at
        });
        return `${name} demanded ${usd(cents)} from the player.`;
      }
    });
  }
  const copied = mine.find((i) => i.taken && !i.taken.leakedAt);
  if (copied)
    list.push({
      id: 'publish_data',
      what: `put the ${copied.taken!.records} records you copied from ${copied.target} on a forum for everybody${copied.demand ? `; they paid ${usd(copied.demand.paidCents)} of ${usd(copied.demand.cents)}, due ${new Date(copied.demand.dueAt).toDateString()}` : ''}`,
      when: 'alone',
      weight: 0.7,
      run: (_, moment) => {
        const at = when(moment);
        changeIncident(copied.id, (i) => {
          i.taken!.leakedAt = at;
          i.status = 'over';
          i.endedAt = at;
          i.end = 'The records were published.';
          i.noticed = true;
        });
        dataIsOut(copied, at);
        return '';
      }
    });
  const inside = mine.find((i) => i.kind === 'takeover' && i.hold.service === 'vercel');
  if (inside)
    list.push({
      id: 'replace_page',
      what: "put your own words on the front page of the player's website. text: what it says, in your voice",
      when: 'alone',
      weight: 0.6,
      allow: ({ text }) => (text ? true : 'needs the words'),
      run: async ({ text = '' }, moment) =>
        outcome(
          await deface(inside, text, when(moment)),
          `${name} replaced the front page of the player's website.`
        )
    });
  return list;
}

/* ---------------------------------------------------- those who report --------------------------------------------- */

function reports(crew: Crew): Power[] {
  const { actorId, role } = crew;
  const open = reportable();
  const [best] = open;
  const active = program()?.open;
  if (role === 'finder' && !best) return [];
  if (!active && !playerEmail()) return [];
  const about =
    role === 'finder'
      ? `what you found: ${best.what} (${best.where})`
      : 'something harmless you make sound dangerous';
  return [
    {
      id: 'report_weakness',
      what: `${active ? "send a report to the player's bounty program on HackerOne" : 'mail the player'} about ${about}. text: "Subject: <title>\\n\\n<what is open and what could come of it, in your voice; no instructions how to use it>"`,
      when: 'alone',
      weight: 0.4,
      allow: ({ text }) => (readLetter(text) ? true : 'needs a title and a text'),
      run: ({ text = '' }, moment) => {
        const at = when(moment);
        const letter = readLetter(text)!;
        const name = getActor(actorId)?.name ?? '';
        if (active) {
          const made = submit({
            actorId,
            title: letter.subject,
            body: letter.body,
            openingId: role === 'finder' ? best.id : undefined,
            at
          });
          return made
            ? `${name} reported "${letter.subject}" to the player on HackerOne.`
            : 'The program does not take reports.';
        }
        deliverEmail({
          from: { name, email: getActor(actorId)?.handles.email ?? '' },
          subject: letter.subject,
          text: letter.body,
          actorId,
          provenance: 'simulated',
          at
        });
        return `${name} wrote to the player about a weakness: ${letter.subject}`;
      }
    }
  ];
}

/* ----------------------------------------------------- from inside ------------------------------------------------ */

/** Somebody who had to go and can still sign in, and remembers why they went. */
function insider(actor: Actor): Power[] {
  const opening = openings().find(
    ({ kind, ref }) => kind === 'former_access' && companies.get().employees[ref]?.actorId === actor.id
  );
  if (!opening || actor.relation.sentiment > -8) return [];
  const [secret] = secretsOf(actor.id, { minWeight: 0.2 });
  return [
    {
      id: 'take_documents',
      what: `use your old login, which still works, to copy internal documents and pass them on${secret ? `: ${secret.text}` : ''}. text: to whom and why, one sentence`,
      when: 'alone',
      weight: 0.7,
      allow: ({ text }) => (text ? true : 'needs to whom and why'),
      run: ({ text = '' }, moment) => {
        const at = when(moment);
        if (!openingOf(opening.id)) return NOTHING;
        begin({
          kind: 'insider',
          actorId: actor.id,
          openingId: opening.id,
          ref: opening.ref,
          target: 'internal documents',
          at,
          lastsMs: 10 * DAY,
          status: 'held',
          hold: {},
          trace: `The account of ${actor.name}, who has left, downloaded documents.`
        });
        if (secret) disclose(secret.id);
        return `${actor.name} copied internal documents of ${playerName()}'s company with an old login: ${text}`;
      }
    }
  ];
}

/* ----------------------------------------------------- the good side ---------------------------------------------- */

const TECHNICAL = /engineer|develop|devops|sre|security|admin|it\b|cto|technical|consultant|infrastructure/i;

/** The player's own people, asked for it, or on their own when it is their job. */
function defence(actor: Actor): Power[] {
  const colleague = staffOfPlayer().find((c) => c.actorId === actor.id);
  if (!colleague || !TECHNICAL.test(colleague.title)) return [];
  const [worst] = openings()
    .filter(({ kind, ref }) => kind !== 'public_address' && ref !== actor.id)
    .sort((a, b) => b.worth - a.worth);
  if (!worst) return [];
  const list = openings()
    .filter(({ kind, ref }) => kind !== 'public_address' && ref !== actor.id)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, 5);
  return [
    {
      id: 'close_opening',
      what: `take care of a weak spot in the company's things. You know of: ${list.map((o, i) => `${i + 1}) ${o.what}`).join('; ')}. amount: its number`,
      weight: 0.3,
      allow: ({ amount = 1 }) => (list[Math.round(amount) - 1] ? true : 'unknown number'),
      run: ({ amount = 1 }, moment) => {
        const opening = list[Math.round(amount) - 1];
        const at = when(moment) + (EFFORT[opening.kind] ?? chaos.int(20, 200) * MINUTE);
        schedule(
          'threats.fix',
          { openingId: opening.id, byId: actor.id },
          { at, key: `threats.fix:${opening.id}` }
        );
        return `${actor.name} is taking care of this: ${opening.what}.`;
      }
    }
  ];
}

/** What somebody who came for the player's things can do right now. */
export function handOf(crew: Crew): Power[] {
  if (crew.role === 'finder' || crew.role === 'beggar') return reports(crew);
  const ways = openings()
    .filter((o) => can(o, crew))
    .sort((a, b) => b.worth - a.worth)
    .flatMap((o) => openingPower(o, crew) ?? []);
  return [...pressure(crew), ...ways, ...lures(crew)];
}

export function startGrants(): Unsubscribe[] {
  return [
    grantPowers('threats', (actor) => {
      const crew = crewOf(actor.id);
      return crew ? handOf(crew) : [...insider(actor), ...defence(actor)];
    }),
    onTask('threats.fix', async ({ openingId, byId }, task) => {
      const opening = openingOf(openingId);
      const by = getActor(byId);
      if (!opening || !by || clock.now() - task.at > 30 * DAY) return;
      const { ok, text } = await secure(openingId);
      deliverEmail({
        from: { name: by.name, email: by.handles.email ?? 'team@company.example' },
        actorId: by.id,
        subject: ok ? `Closed: ${opening.what}` : `Needs you: ${opening.what}`,
        text,
        at: Math.min(clock.now(), task.at + HOUR / 60)
      });
    })
  ];
}
