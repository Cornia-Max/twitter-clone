import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { accountsState } from './accounts-state';
import { getActor } from './actors';
import { fileOf } from './account-desk/files';
import { mail, sms } from './comms';
import { activeEmployees } from './company';
import { actorOfDomain } from './desks';
import { orgOf } from './orgs';
import { getPlayer } from './player';
import type { Actor, Channel, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* Who has the player's phone number, and where from. Nobody can ring who does not have it, and whoever rings can say
   how they got it when they are asked. */

const numbers = createSlice(
  'phone_number',
  () => ({
    /** Told in person, in whatever app. */
    given: {} as Record<Id, { at: Ms; where: string; /** `where` is the whole sentence. */ told?: true }>
  }),
  {
    compact: (s) => ({
      given: Object.fromEntries(
        Object.entries(s.given)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 400)
      )
    })
  }
);

const bare = (text: string): string => text.replace(/\D/g, '');

/** Whether somebody leaves a number in these words where they can be reached: their own, or one next to "call me at". */
export function leavesNumber(text: string, own = bare(getPlayer()?.phone ?? '').slice(-10)): boolean {
  for (const match of text.matchAll(/\+?\(?\d[\d\s().-]{5,17}\d/g)) {
    const digits = bare(match[0]);
    if (own.length >= 7 && digits.endsWith(own)) return true;
    if (digits.length < 7 || digits.length > 15) continue;
    const before = text.slice(Math.max(0, match.index - 60), match.index);
    if (
      /\b(call|ring|phone|tel|telephone|mobile|cell|number|whatsapp|reach|dial|text)\b[^\d$€£]*$/i.test(
        before
      )
    )
      return true;
  }
  return false;
}

/** For whoever reads a message in which the player wants to be rung: easily read over between everything else. */
export function wishForCall(text = '', of?: { actorId: Id; at: Ms }): string {
  // They have been on the phone since: the wish is granted.
  if (of && tryService('calls')?.talkedSince?.(of.actorId, of.at)) return '';
  return /\b(call|ring|phone)\s+(me|us|my\b)|\bgive (me|us) a (call|ring)|\b(hop|get|jump) on a (quick )?(call|phone)|\b(prefer|rather)\b[^.!?]{0,40}\b(talk|call|phone)|\b(ruf|rufen sie) (mich|uns)|\bllám[ae]me|\bappele[zr]?[- ]moi/i.test(
    text
  ) && !/\b(don'?t|do not|never|stop) (call|ring|phone)/i.test(text)
    ? 'In their last message the player asks to be PHONED. That is a request of its own: either you ring (ring_player), which is what nearly everybody does who wants to keep the customer or the friend, also when the answer is no, or you say why you will not. Without another time named it is now.'
    : '';
}

const WHERE: Partial<Record<Channel, string>> = {
  email: 'in an email',
  sms: 'in a text',
  call: 'on the phone',
  support_chat: 'in the support chat',
  x_dm: 'in a direct message on X',
  x_public: 'in a reply on X',
  linkedin: 'on LinkedIn',
  discord: 'on Discord',
  discord_dm: 'on Discord',
  in_person: 'face to face',
  interview: 'in the interview'
};

/** Called with every conversation: a number that was said is known from then on. */
export function noticeNumber(actorId: Id, channel: Channel, lines: TranscriptLine[]): void {
  if (numbers.get().given[actorId]) return;
  if (!lines.some(({ from, text }) => from === 'player' && leavesNumber(text))) return;
  numbers.set(
    (s) => void (s.given[actorId] = { at: clock.now(), where: WHERE[channel] ?? 'when you were writing' })
  );
}

type Source = (actor: Actor) => string | null | undefined;
const sources = new Map<string, Source>();
/** Another place somebody can have it from: a public page, a leak, a form. */
export function alsoKnowsPhone(id: string, source: Source): Unsubscribe {
  sources.set(id, source);
  return () => void sources.delete(id);
}

/** Another place they have it from, such as the account of the player's home. Not what anybody could find. */
export function inTheirBooks(actor: Actor): string | null {
  for (const [id, source] of sources) {
    const from = id === PUBLIC ? null : source(actor);
    if (from) return from;
  }
  return null;
}
/** The source that speaks for everybody: where the number stands for anybody to read. */
export const PUBLIC = 'public';
export const publicNumber = (anybody: Actor): string | null => sources.get(PUBLIC)?.(anybody) ?? null;

const isPerson = ({ kind }: Actor): boolean => kind === 'persona' || kind === 'public_figure';

const domainOf = (address: string): string => address.toLowerCase().split('@').pop() ?? '';

/** Whether the player has a login there, and with it left an address and a number. */
export function hasLogin(actor: Actor): boolean {
  const domain = orgOf(actor)?.domain ?? domainOf(actor.handles.email ?? '');
  const [label] = domain.split('.').slice(-2);
  return (
    !!label &&
    Object.values(accountsState.get().accounts).some(({ service, via }) => service === label && !!via)
  );
}

/** In a mail of the player to them: in the text, or in the signature under it. */
function wroteIt(actor: Actor): boolean {
  const address = actor.handles.email?.toLowerCase() ?? '';
  const domain = isPerson(actor) ? undefined : domainOf(address);
  return mail
    .get()
    .items.some(
      (item) =>
        item.provenance === 'player' &&
        item.folder !== 'drafts' &&
        !item.sendAt &&
        (item.actorId === actor.id ||
          [...item.to, ...(item.cc ?? [])].some(
            ({ email }) => email.toLowerCase() === address || (!!domain && domainOf(email).endsWith(domain))
          )) &&
        leavesNumber(item.text)
    );
}

/** Somebody came by the number in another way than from the player: a register, a friend, a list that was sold. */
export function cameByNumber(actorId: Id, how: string): void {
  numbers.set((s) => void (s.given[actorId] = { at: clock.now(), where: how, told: true }));
}

/** How they come to have the player's number, or null when they do not have it. */
export function howTheyKnowPhone(actor: Actor): string | null {
  if (!getPlayer()?.phone) return null;
  const given = numbers.get().given[actor.id];
  if (given) return given.told ? given.where : `the player gave it to you ${given.where}`;
  if (sms.get().messages.some(({ actorId }) => actorId === actor.id)) return 'you have texted before';
  if (tryService('calls')?.spoke?.(actor.id)) return 'you have been on the phone before';
  if (activeEmployees().some(({ actorId }) => actorId === actor.id)) return 'you work together';
  // Whoever is only known from posts and comments, however well, writes there: a number is something else.
  if (isPerson(actor) && actor.relation.familiarity >= 25 && actor.handles.phone)
    return 'you know each other';
  if (wroteIt(actor)) return 'it stands in an email the player sent you';
  if (fileOf(actor.id)) return "it is in the player's customer record with you";
  if (hasLogin(actor)) return 'it is in the account the player has with you';
  const org = isPerson(actor) ? orgOf(actor) : undefined;
  const office = org && actorOfDomain(org.domain);
  if (office && office.id !== actor.id && getActor(office.id) && numbers.get().given[office.id])
    return `${office.name} has it and passed it on to you`;
  for (const source of sources.values()) {
    const from = source(actor);
    if (from) return from;
  }
  return null;
}
