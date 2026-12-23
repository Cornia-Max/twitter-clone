import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { actors, getActor, noteAbout, rememberActor, strikesOf } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { isAboutPlayer, whoIsCalled } from '@/world/deeds';
import { publishHeadline } from '@/world/headlines';
import { disclose, overlap, record, secretsOf } from '@/world/journal';
import { credit, money, usd } from '@/world/money';
import { orgOf, ORGS, orgActor, orgsIn } from '@/world/orgs';
import { meansOf } from '@/world/pay';
import { persona } from '@/world/personas';
import { howTheyKnowPhone } from '@/world/phone-number';
import { grantPowers } from '@/world/powers';
import { playerName } from '@/world/player';
import { titleOfMemory } from '@/world/story/after';
import { shiftTie, stir, tiesOf } from './attention';
import { contactPowers, howTheyKnowMail, sendLetter, sendText } from './contact';
import { agency } from './state';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { JournalEntry } from '@/world/journal';
import type { Power } from '@/world/powers';

const ADDRESSED = /^\s*(?:to\s+)?@?([^:\n]{2,60}?)\s*[:\n]\s*([\s\S]{4,})$/i;

/** 'Priya Nair: what they say' → who, and what. */
export function addressed(text: string): { to: Actor; words: string } | null {
  const match = ADDRESSED.exec(text);
  const to = match && whoIsCalled(match[1]);
  return to && match ? { to, words: match[2].trim().slice(0, 500) } : null;
}

const needsAddressee =
  (actor: Actor) =>
  ({ text = '' }: AbilityArgs): true | string => {
    const parsed = addressed(text);
    if (!parsed) return 'start with the name of somebody who exists here, then a colon, then the words';
    return parsed.to.id !== actor.id && parsed.to.simulatable ? true : 'nobody can be reached there';
  };

/* ------------------------------------------------------- press ---------------------------------------------------- */

const LEAK = 'leak:';

/** What is worth giving away: recent, private, heavy enough, and something they were part of. */
export const leakable = (actorId: Id): JournalEntry[] =>
  secretsOf(actorId, { minWeight: 0.25 })
    // Neither the leak itself nor their own secret plans are what they would hand to a newspaper. What the player has made
    // true (story:) is never a plan of theirs, even when they are the only person who knows it, and it does not get old.
    .filter(
      ({ at, key, mine, text, who }) =>
        key?.startsWith('story:') ||
        (at >= clock.now() - 200 * DAY &&
          !key?.startsWith(LEAK) &&
          (mine || isAboutPlayer(text) || who.length > 1))
    )
    .slice(0, 6);

/** Stays the same however the list changes between the decision and the deed. */
export const secretNumber = ({ id }: JournalEntry): number => 100 + (hash(id) % 900);

/** That both sentences name the player says nothing about whether they tell the same thing. */
const withoutPlayer = (text: string): string => text.replaceAll(playerName(), '');

const chosenSecret = (list: JournalEntry[], { amount, text = '' }: AbilityArgs): JournalEntry | undefined => {
  const byNumber =
    amount !== undefined ? list.find((entry) => secretNumber(entry) === Math.round(amount)) : undefined;
  if (byNumber) return byNumber;
  const [best] = list
    .map((entry) => ({ entry, score: overlap(withoutPlayer(entry.text), withoutPlayer(text)) }))
    .sort((a, b) => b.score - a.score);
  return best && best.score >= 0.4 ? best.entry : undefined;
};

/** Newsrooms that would pick up a story about somebody of this size. */
function newsroom(seed: string): Actor {
  return orgActor(rng(`tip:${seed}`).pick(orgsIn('media')));
}

function tipOff(actor: Actor): Power[] {
  if (orgOf(actor)?.sector === 'media') return [];
  const list = leakable(actor.id);
  if (!list.length) return [];
  return [
    {
      id: 'tip_off_press',
      weight: 0.4,
      what: `hand a reporter something the public does not know, without their name on it. People do this out of anger, for leverage or because they think it should be known; it cannot be taken back. amount: the number of what they give away. text: why.\n${list.map((entry) => `   ${secretNumber(entry)}: ${entry.text}`).join('\n')}`,
      allow: (args) => (chosenSecret(list, args) ? true : 'only what they really know can be given away'),
      run: (args, moment) => {
        const at = moment?.at ?? clock.now();
        const secret = chosenSecret(leakable(actor.id), args);
        if (!secret) return '';
        disclose(secret.id);
        const desk = newsroom(secret.id);
        const title = titleOfMemory(secret.id) ?? secret.text;
        publishHeadline({
          title,
          facts: `${secret.text} This became known through somebody with direct knowledge who does not want to be named.`,
          kind: 'controversy',
          about: isAboutPlayer(secret.text) ? 'player' : 'world',
          importance: clamp(secret.weight * 0.6, 0.08, 0.5),
          tags: ['leak'],
          at
        });
        // A newsroom that exists does not put its name to a war or a disaster that is none.
        if (!title.startsWith('SIMULATED'))
          stir({
            actorIds: [desk.id],
            about: `An anonymous source told you: ${secret.text}`,
            within: 8 * HOUR
          });
        record({
          text: `${actor.name} secretly told a reporter of ${desk.name}: ${secret.text}`,
          who: [actor.id],
          weight: 0.4,
          at,
          mine: false,
          key: `${LEAK}${secret.id}`
        });
        return '';
      }
    }
  ];
}

/* ------------------------------------------------------- talk ----------------------------------------------------- */

function talkPowers(actor: Actor): Power[] {
  const list: Power[] = [
    {
      id: 'tell_somebody',
      when: 'alone',
      weight: 0.2,
      what: 'talk to somebody else than the player, outside their own house, about something: ask, offer, pass on what they know, complain, plan. They hear it and may act on it. text: the name of the person or organisation, a colon, then what is said to them.',
      allow: ({ text = '' }) =>
        addressed(text)
          ? needsAddressee(actor)({ text })
          : ADDRESSED.test(text) || 'start with a name, then a colon, then the words',
      run: ({ text = '' }, moment) => {
        const parsed = addressed(text);
        if (!parsed) {
          // Their sister, the clerk at the counter: most people somebody talks to never become more than a name.
          const [, name, words] = ADDRESSED.exec(text) ?? [];
          if (name)
            record({
              text: `${actor.name} told ${name.trim()}: ${words.trim().slice(0, 300)}`,
              who: [actor.id],
              weight: 0.2,
              at: moment?.at,
              mine: false
            });
          return '';
        }
        const { to, words } = parsed;
        const said = `${actor.name} told ${to.name}: ${words}`;
        record({ text: said, who: [actor.id, to.id], weight: 0.22, at: moment?.at, mine: false });
        stir({ actorIds: [to.id], about: `${actor.name} told you: ${words}` });
        return '';
      }
    }
  ];
  const angry = actor.relation.sentiment <= -12 || strikesOf(actor) >= 2;
  if (angry)
    list.push({
      id: 'warn_others',
      weight: 0.35,
      what: `warn others in their field or circle about ${playerName()} because of what really happened. text: exactly what they tell them. amount: how many they tell, 1 to 4.`,
      allow: ({ text }) => ((text?.trim().length ?? 0) > 12 ? true : 'say what they warn about'),
      run: ({ text = '', amount = 2 }, moment) => {
        const circle = circleOf(actor, clamp(Math.round(amount), 1, 4));
        if (!circle.length) return '';
        const names = circle.map(({ name }) => name).join(', ');
        record({
          text: `${actor.name} warned ${names} about ${playerName()}: ${text}`,
          who: [actor.id, ...circle.map(({ id }) => id)],
          weight: 0.35,
          at: moment?.at,
          mine: false
        });
        stir({
          actorIds: circle.map(({ id }) => id),
          about: `${actor.name} warned you about ${playerName()}: ${text}`,
          within: DAY
        });
        return '';
      }
    });
  return list;
}

/** Who they would talk to: allies first, then their own field, then people the player knows as well. */
export function circleOf(actor: Actor, count: number): Actor[] {
  const friends = tiesOf(actor.id)
    .filter(({ mood }) => mood > 0)
    .map(({ other }) => other);
  const org = orgOf(actor);
  const dice = rng(`circle:${actor.id}:${Math.floor(clock.now() / DAY)}`);
  const field = org
    ? dice
        .sample(
          ORGS.filter((o) => o.sector === org.sector && o.domain !== org.domain),
          count
        )
        .map(orgActor)
    : dice.sample(
        Object.values(actors.get().byId).filter(
          (a) => a.id !== actor.id && a.simulatable && a.kind === 'persona' && a.relation.familiarity > 5
        ),
        count
      );
  return [...new Map([...friends, ...field].map((a) => [a.id, a])).values()]
    .filter(({ simulatable }) => simulatable)
    .slice(0, count);
}

/* ------------------------------------------------------- money ---------------------------------------------------- */

const mainAccount = (): MoneyAccount | undefined =>
  Object.values(money.get().accounts).find(
    ({ kind, status, owner }) => kind === 'checking' && status === 'active' && owner === 'personal'
  );

/** What a private person could spare for somebody they know, out of generosity and not out of a plan, and never more than they have. */
export function couldSpare(actor: Actor): Cents {
  const { generosity } = actor.traits;
  const closeness = actor.relation.familiarity / 100;
  return Math.min(Math.round((20 + 1200 * generosity * closeness) * 100), meansOf(actor.id));
}

function moneyPowers(actor: Actor): Power[] {
  if (actor.kind !== 'persona' || actor.relation.familiarity < 10) return [];
  const list: Power[] = [];
  const account = mainAccount();
  const most = couldSpare(actor);
  const employee = activeEmployees().some(({ actorId }) => actorId === actor.id);
  if (account && !employee && actor.relation.sentiment > 10)
    list.push({
      id: 'give_money',
      weight: 0.45,
      what: `send ${playerName()} money of their own, as a gift or a favour between people who know each other. amount: US dollars, at most ${Math.floor(most / 100)}. text: the note that goes with it.`,
      allow: ({ amount = 0 }) =>
        amount <= 0
          ? 'an amount is needed'
          : amount * 100 > most
            ? `they can spare ${usd(most)} at most`
            : true,
      run: ({ amount = 0, text }, moment) => {
        const cents = Math.round(amount * 100);
        const txn = credit({
          accountId: account.id,
          amountCents: cents,
          merchant: `Zelle payment from ${actor.name}`,
          memo: text?.slice(0, 120),
          category: 'income',
          ref: `gift:${actor.id}`,
          at: moment?.at
        });
        return txn
          ? `${actor.name} sent ${playerName()} ${usd(cents)}${text ? `: "${text.slice(0, 120)}"` : ''}.`
          : '';
      }
    });
  const known = howTheyKnowPhone(actor) ? 'text' : howTheyKnowMail(actor) ? 'mail' : null;
  if (known)
    list.push({
      id: 'ask_for_money',
      when: 'alone',
      weight: 0.35,
      what: `ask ${playerName()} for money: a loan, a debt, a share, help. amount: US dollars. text: the message, the way they would write it.`,
      allow: ({ amount = 0, text }) =>
        amount > 0 && text?.trim() ? true : 'it takes an amount and a message',
      run: ({ amount = 0, text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        if (known === 'text') sendText(actor, text, at);
        else sendLetter(actor, { subject: text.split(/[.!?\n]/)[0].slice(0, 80), body: text }, at, true);
        const cents = Math.round(amount * 100);
        schedule(
          'agency.intend',
          {
            actorId: actor.id,
            about: `You asked ${playerName()} for ${usd(cents)} a week ago and no money has come.`
          },
          { at: at + 7 * DAY, key: askKey(actor.id) }
        );
        return `${actor.name} asked ${playerName()} for ${usd(cents)}.`;
      }
    });
  return list;
}

export const askKey = (actorId: Id): string => `agency:ask:${actorId}`;

/** Rails that tell people themselves, once the money has really arrived: src/world/pay. */
export const toldOnArrival = (ref = ''): boolean => /^(payment|paypal|stripe-page):/.test(ref);
export const cancelAsk = (actorId: Id): void => cancelTask(askKey(actorId));

/** The player sent somebody money. */
export function wasPaid(actor: Actor, cents: Cents): void {
  cancelAsk(actor.id);
  noteAbout(actor.id, `${playerName()} sent you ${usd(cents)}.`, 6, 3);
  stir({ actorIds: [actor.id], about: `${playerName()} sent you ${usd(cents)}.`, within: DAY });
}

/* ------------------------------------------------- companies and alliances ----------------------------------------- */

const domainWord = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 24);

/** An address nobody has in reality, so an invented name can never be mistaken for a real one. */
export async function freeDomain(
  name: string,
  endings = ['.co', '.io', 'hq.com', '-team.com']
): Promise<string> {
  const base = domainWord(name) || `office${hash(name) % 1000}`;
  for (const ending of endings) {
    const found = await mirror.domain(`${base}${ending}`);
    if (found && !found.registered) return `${base}${ending}`;
  }
  return `${base}-${(hash(name) % 9000) + 1000}.net`;
}

/** Few people found something in a given month; those who do have it on their mind. */
const isRestless = (actor: Actor): boolean =>
  rng(`founder:${actor.id}:${Math.floor(clock.now() / (30 * DAY))}`).chance(
    0.06 + 0.12 * actor.traits.activity
  );

function founderPowers(actor: Actor): Power[] {
  if (actor.kind !== 'persona' || (actor.age ?? 30) > 62 || !isRestless(actor)) return [];
  if (Object.values(actors.get().byId).some((a) => a.id === `org:founded:${actor.id}`)) return [];
  return [
    {
      id: 'start_company',
      when: 'alone',
      public: true,
      weight: 0.4,
      what: 'start a company of their own, with their own savings and in their own field. text: its name, a colon, then what it does and for whom, one sentence.',
      allow: ({ text = '' }) =>
        /^[^:\n]{2,40}:\s*\S.{8,}/.test(text) ? true : 'it needs a name and a purpose',
      run: async ({ text = '' }) => {
        const [, name, purpose] = /^([^:\n]{2,40}):\s*([\s\S]+)$/.exec(text) ?? [];
        if (!name || (whoIsCalled(name) && whoIsCalled(name)?.id !== actor.id)) return '';
        const domain = await freeDomain(name);
        const firm = rememberActor({
          ...persona(`firm:${name}:${actor.id}`),
          id: `org:founded:${actor.id}`,
          kind: 'org',
          name: name.trim(),
          real: false,
          handles: { email: domain, x: domainWord(name).slice(0, 15) },
          website: `https://${domain}`,
          avatarUrl: undefined,
          bio: purpose.trim().slice(0, 200),
          headline: undefined,
          occupation: undefined,
          age: undefined,
          interests: actor.interests,
          voice: `a very small company, written by its founder ${actor.name}: ${actor.voice}`,
          reach: Math.max(20, Math.round(actor.reach / 10)),
          relation: { ...actor.relation, notes: [] }
        });
        actors.set((s) => {
          const target = s.byId[actor.id];
          if (target)
            target.occupation = `founder of ${firm.name}, formerly ${target.occupation ?? 'employed'}`;
        });
        shiftTie(firm.id, actor.id, 80, 'founded it');
        shiftTie(actor.id, firm.id, 80, 'their own company');
        return `${actor.name} started ${firm.name} (${domain}): ${purpose.trim()}`;
      }
    }
  ];
}

const PROPOSAL_LIVES = 45 * DAY;

/** Allies only when both have said so: the first proposes, the second agrees by proposing the same back. */
function alliancePowers(actor: Actor): Power[] {
  if (actor.kind !== 'org' || orgOf(actor)?.sector === 'media') return [];
  const now = clock.now();
  const open = agency.get().proposals.filter((p) => p.toId === actor.id && now - p.at < PROPOSAL_LIVES);
  const asked = open.flatMap((p) => {
    const from = getActor(p.fromId);
    return from ? [`${from.name} proposed: ${p.text}`] : [];
  });
  return [
    {
      id: 'join_forces',
      when: 'alone',
      weight: 0.4,
      what: `join forces with another organisation (not the player): build, sell, buy or lobby together. It only holds once both have said so. text: the name of the other one, a colon, then what exactly they would do together and on whose terms.${asked.length ? ` Waiting for an answer: ${asked.slice(0, 3).join(' / ')}. Naming them agrees to it.` : ''}`,
      allow: (args) => {
        const valid = needsAddressee(actor)(args);
        if (valid !== true) return valid;
        return addressed(args.text ?? '')?.to.kind === 'org' ? true : 'that is not an organisation';
      },
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        const parsed = addressed(text);
        if (!parsed) return '';
        const { to, words } = parsed;
        const waiting = agency
          .get()
          .proposals.find((p) => p.fromId === to.id && p.toId === actor.id && at - p.at < PROPOSAL_LIVES);
        if (!waiting) {
          agency.set((s) => {
            s.proposals = s.proposals.filter((p) => p.fromId !== actor.id || p.toId !== to.id);
            s.proposals.push({ fromId: actor.id, toId: to.id, text: words, at });
          });
          record({
            text: `${actor.name} proposed to ${to.name}: ${words}`,
            who: [actor.id, to.id],
            weight: 0.35,
            at,
            mine: false
          });
          stir({
            actorIds: [to.id],
            about: `${actor.name} proposes to you: ${words} Nothing is agreed yet.`,
            within: 2 * DAY
          });
          return '';
        }
        agency.set(
          (s) => void (s.proposals = s.proposals.filter((p) => p !== waiting && p.text !== waiting.text))
        );
        shiftTie(actor.id, to.id, 45, `joined forces: ${words}`, at);
        shiftTie(to.id, actor.id, 45, `joined forces: ${words}`, at);
        const text_ = `${actor.name} and ${to.name} joined forces: ${words}`;
        record({ text: text_, who: [actor.id, to.id], public: true, weight: 0.55, at });
        publishHeadline({
          title: `${to.name} and ${actor.name} join forces`,
          facts: `${text_} The proposal came from ${to.name}: ${waiting.text}`,
          kind: 'other',
          about: 'world',
          actorId: actor.id,
          importance: clamp(0.15 + Math.log10(Math.max(10, actor.reach + to.reach)) / 25, 0.15, 0.5),
          tags: ['partnership'],
          at
        });
        return text_;
      }
    }
  ];
}

export const startGrants = (): Unsubscribe[] => [
  grantPowers('agency', (actor) =>
    actor.simulatable
      ? [
          ...contactPowers(actor),
          ...talkPowers(actor),
          ...tipOff(actor),
          ...moneyPowers(actor),
          ...alliancePowers(actor),
          ...founderPowers(actor)
        ]
      : []
  )
];
