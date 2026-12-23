import { clock, DAY, HOUR } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { pendingTasks } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, getActor } from '@/world/actors';
import { deliverEmail, mail, playerEmail, receiveSms, sms } from '@/world/comms';
import { activeEmployees } from '@/world/company';
import { companyAddress, openDoor, roleInMail, roleNamedIn, roles } from '@/world/inname';
import { orgOf, localTime } from '@/world/orgs';
import { alsoKnowsPhone, hasLogin, howTheyKnowPhone, PUBLIC } from '@/world/phone-number';
import { getPlayer, playerName } from '@/world/player';
import { readArrangement, ringPlayer } from '@/world/ringing';
import { stories } from '@/world/story/state';
import { agency } from './state';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Id, Ms } from '@/contracts/common';
import type { Power } from '@/world/powers';

/* ------------------------------------------------- who has the address --------------------------------------------- */

const domainOf = (address: string): string => address.toLowerCase().split('@').pop() ?? '';

interface Correspondence {
  items: Email[];
  /** Newest mail exchanged with an actor, an address or a domain. */
  latest: Map<string, Email>;
}
let cache: Correspondence | undefined;

function correspondence(): Map<string, Email> {
  const { items } = mail.get();
  if (cache?.items === items) return cache.latest;
  const latest = new Map<string, Email>();
  for (const item of items) {
    if (item.folder === 'spam' || item.folder === 'drafts' || item.folder === 'scheduled') continue;
    const others = item.provenance === 'player' ? [...item.to, ...(item.cc ?? [])] : [item.from];
    for (const key of [
      item.actorId,
      ...others.flatMap(({ email }) => [email.toLowerCase(), domainOf(email)])
    ])
      if (key && (latest.get(key)?.at ?? -1) < item.at) latest.set(key, item);
  }
  cache = { items, latest };
  return latest;
}

const isPerson = (actor: Actor): boolean => actor.kind === 'persona' || actor.kind === 'public_figure';

/** The last mail between them and the player, either way. */
export function lastMail(actor: Actor): Email | undefined {
  const latest = correspondence();
  const address = actor.handles.email?.toLowerCase();
  // The player's own mail names the address only, theirs the actor as well.
  return [actor.id, address, address && !isPerson(actor) ? domainOf(address) : undefined]
    .flatMap((key) => (key && latest.get(key)) || [])
    .sort((a, b) => b.at - a.at)[0];
}

/** Their answer to the player's last mail is being written or waits to be sent: no second one beside it. */
export const isAnswering = (actor: Actor): boolean =>
  [...pendingTasks('gmail.read'), ...pendingTasks('gmail.reply')].some(
    ({ payload }) => payload.actorId === actor.id
  );

const worksForPlayer = (id: Id): boolean => activeEmployees().some(({ actorId }) => actorId === id);

function howTheyKnowPrivateMail(actor: Actor): string | null {
  if (!playerEmail()) return null;
  if (lastMail(actor)) return 'you have written to each other';
  if (worksForPlayer(actor.id)) return 'you work together';
  if (hasLogin(actor)) return 'the player has an account with you';
  const { email, emailWhere } = agency.get().published;
  return email ? `it stands ${emailWhere}` : null;
}

/** The company of the player in which somebody works who carries one of its secrets. */
const theirHouse = (actor: Actor): ReturnType<typeof roleNamedIn> =>
  stories.get().items.some(({ witness }) => witness?.actorId === actor.id)
    ? roleNamedIn(actor.occupation ?? '')
    : null;

/** How they know an address of the player, or null when they do not. */
export function howTheyKnowMail(actor: Actor): string | null {
  const privately = howTheyKnowPrivateMail(actor);
  if (privately) return privately;
  const house = theirHouse(actor);
  if (house && companyAddress(house.companyId))
    return `they work at ${house.name}, which ${playerName()} runs, and everybody there has the address`;
  // Whoever runs an organisation can be written to there. A stranger has to be somebody for that.
  const role = isPerson(actor) && actor.reach < 2000 ? null : openDoor();
  return role ? `${role.name}, which they run, prints its addresses on its website` : null;
}

alsoKnowsPhone(PUBLIC, () => {
  const { phone, phoneWhere } = agency.get().published;
  return phone ? `it stands ${phoneWhere}` : null;
});

/* ------------------------------------------------------ writing --------------------------------------------------- */

const slug = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export interface Letter {
  /** Department of an organisation, as they signed. */
  from?: string;
  /** The company the player runs, when it is meant for that and not for them privately. */
  to?: string;
  subject: string;
  body: string;
}

/** 'From: Partnerships\nSubject: Your mail\n\nWe read …' in whatever shape a small model leaves it. */
export function parseLetter(text: string): Letter | null {
  let rest = text.trim().replace(/\\n/g, '\n');
  const take = (label: string): string | undefined => {
    const match = new RegExp(`^\\s*${label}\\s*:\\s*(.+?)\\s*(?:\\n|$)`, 'i').exec(rest);
    if (!match) return undefined;
    rest = rest.slice(match[0].length);
    return match[1].replace(/^["'<]+|["'>]+$/g, '').trim();
  };
  let from = take('from');
  let to = take('to');
  let subject = take('subject');
  from ??= take('from');
  to ??= take('to');
  // Everything on one line: 'Subject: Access. We looked at your …'
  if (subject && !rest.trim()) {
    const cut = /^(.{4,90}?)[.!?:]\s+(\S[\s\S]*)$/.exec(subject);
    if (cut) [, subject, rest] = cut;
  }
  if (!subject) {
    const [first, ...others] = rest.split('\n');
    if (others.join('').trim() && first.length <= 100) {
      subject = first.trim();
      rest = others.join('\n');
    }
  }
  const body = rest.trim();
  if (!body) return null;
  return {
    ...(from && { from: from.slice(0, 60) }),
    ...(to && { to: to.slice(0, 80) }),
    subject: (subject || body.split(/[.!?\n]/)[0]).slice(0, 140).trim(),
    body
  };
}

/** The address and name on the envelope. Departments of organisations get their own mailbox at the real domain. */
export function senderOf(actor: Actor, department?: string, before?: Email): Email['from'] {
  const address = actor.handles.email ?? '';
  if (address.includes('@')) return { name: actor.name, email: address };
  const domain = address || orgOf(actor)?.domain || domainOf(actor.website ?? '');
  const written = before?.provenance === 'player' ? before.to[0] : before?.from;
  const unit = slug((department ?? '').replace(/@.*/, '').replace(new RegExp(actor.name, 'ig'), ''));
  if (!unit && written && domainOf(written.email).endsWith(domain))
    return { name: actor.name, email: written.email };
  const words = unit.split(' ').filter((word) => !/^(the|team|dept|department|of|office|and)$/.test(word));
  return {
    name: unit ? `${actor.name} ${unit.replace(/\b[a-z]/g, (c) => c.toUpperCase())}` : actor.name,
    email: `${words.slice(0, 2).join('.') || 'info'}@${domain}`
  };
}

/** Delivers a mail from somebody. The journal hears of it from the mail itself. */
export function sendLetter(actor: Actor, letter: Letter, at: Ms, thread = false): Email | null {
  const before = lastMail(actor);
  const goesOn = thread && before && clock.now() - before.at < 90 * DAY;
  const role =
    (goesOn && roleInMail(before)) ||
    theirHouse(actor) ||
    (letter.to ? openDoor(letter.to) : howTheyKnowPrivateMail(actor) ? null : openDoor());
  const box = theirHouse(actor)
    ? undefined
    : isPerson(actor) && !actor.occupation?.match(/journalist|reporter|editor/i)
      ? 'partnerships'
      : 'press';
  const to = role && companyAddress(role.companyId, goesOn ? undefined : box);
  return deliverEmail({
    to: to ?? undefined,
    from: senderOf(actor, letter.from, before),
    subject: goesOn ? `Re: ${before.subject.replace(/^(re|fwd?):\s*/i, '')}` : letter.subject,
    text: letter.body,
    threadId: goesOn ? before.threadId : undefined,
    actorId: actor.id,
    category: 'primary',
    provenance: actor.real ? 'simulated' : 'fictional',
    at
  });
}

/** Everybody has one number for life, from the range that can never ring anywhere. */
function phoneOf(actor: Actor): string {
  const known = actor.handles.phone;
  if (known) return known;
  const seed = hash(`phone:${actor.id}`);
  const area = [212, 303, 312, 404, 415, 512, 617, 646, 718, 917][seed % 10];
  const number = `+1 (${area}) 555-01${String((seed >>> 8) % 100).padStart(2, '0')}`;
  actors.set((s) => {
    const target = s.byId[actor.id];
    if (target) target.handles.phone = number;
  });
  return number;
}

export function sendText(actor: Actor, body: string, at: Ms): void {
  const thread = sms.get().messages.findLast(({ actorId }) => actorId === actor.id)?.thread ?? phoneOf(actor);
  const known = actor.relation.familiarity >= 15 || worksForPlayer(actor.id);
  receiveSms({ thread, threadName: known ? actor.name : thread, body, at, actorId: actor.id });
}

/* ------------------------------------------------------ powers ---------------------------------------------------- */

/** Reaching the player directly. Only for who really could have the address or the number. */
export function contactPowers(actor: Actor): Power[] {
  const byMail = howTheyKnowMail(actor);
  const byPhone = howTheyKnowPhone(actor);
  const list: Power[] = [];
  if (byMail && !isAnswering(actor)) {
    const before = lastMail(actor);
    const thread = before && clock.now() - before.at < 90 * DAY ? before.subject : undefined;
    const names = roles().map(({ name }) => name);
    const companies = names.length
      ? `for something that concerns ${names.join(' or ')} and not the player privately, first a line "To: ${names.length === 1 ? names[0] : '<that company>'}"; then ${isPerson(actor) ? '' : 'also '}`
      : '';
    list.push({
      id: 'mail_player',
      when: 'alone',
      weight: 0.25,
      what: `send ${playerName()} an email (${byMail}). text: ${companies}${isPerson(actor) ? '' : '"From: <department>", then on the next line '}"Subject: <subject>", then the complete mail as they would really type it, no placeholders.${thread ? ` amount: 1 to go on in the thread "${thread.slice(0, 80)}", otherwise leave it out.` : ''}`,
      allow: ({ text }) => (text && parseLetter(text) ? true : 'a mail needs a subject and a text'),
      run: ({ text = '', amount }, moment) => {
        const letter = parseLetter(text);
        const target = getActor(actor.id);
        if (letter && target) sendLetter(target, letter, moment?.at ?? clock.now(), amount === 1);
        return ''; // recorded when it arrives
      }
    });
  }
  if (byPhone && isPerson(actor))
    list.push({
      id: 'text_player',
      when: 'alone',
      weight: 0.15,
      what: `text ${playerName()} (${byPhone}). text: the message itself, the way they text.`,
      allow: ({ text }) => (text?.trim() ? true : 'an empty message is no message'),
      run: ({ text = '' }, moment) => {
        sendText(actor, text.slice(0, 600), moment?.at ?? clock.now());
        return '';
      }
    });
  if (byPhone && tryService('calls'))
    list.push({
      id: 'call_player',
      when: 'alone',
      weight: 0.2,
      what: `phone ${playerName()} (${byPhone}). People do it when it is urgent, awkward, about money or a decision, when a mail stayed without an answer, or because they are somebody who rings. text, ${isPerson(actor) ? 'two lines' : `three lines: "Who: <first name>, <job there>" of the one who will speak`}: "About: <2 to 5 words>"; "Why: <the real reason, what they want from the call, what they will not say>".`,
      allow: ({ text }) => {
        const { hour } = localTime(getPlayer()?.home.timezone ?? 'UTC', clock.now());
        if (!text?.trim()) return 'say why they call';
        return hour >= 8 && hour < 21 ? true : 'it is the middle of the night there';
      },
      run: ({ text = '' }, moment) => {
        const read = readArrangement(`When: now\n${text}`);
        ringPlayer({
          actorId: actor.id,
          as: read?.who,
          subject: read?.about,
          why: read?.why || text.slice(0, 900),
          at: moment?.at
        });
        return '';
      }
    });
  return list;
}

/** Hours since they last wrote to the player without an answer, or null. */
export function unanswered(actor: Actor): number | null {
  const before = lastMail(actor);
  return before && before.provenance !== 'player' && before.actorId === actor.id
    ? (clock.now() - before.at) / HOUR
    : null;
}
