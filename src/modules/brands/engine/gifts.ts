import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { noteAbout } from '@/world/actors';
import { record } from '@/world/journal';
import { deliverEmail, notify } from '@/world/comms';
import { isLinkService, ownHost } from '@/world/desks';
import { playerName } from '@/world/player';
import { brands } from './state';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { Gift } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'brands.arrives': { giftId: Id };
  }
}

const giftOf = (actorId: Id, now = clock.now()): Gift | undefined =>
  brands.get().gifts.find((one) => one.actorId === actorId && !one.sentAt && one.until > now);

/** Companies write from an address of their own. The link in their profile is often one of a link service. */
export const sender = (actor: Actor): string => {
  const known = actor.handles.email;
  if (known?.includes('@')) return known;
  const host = actor.website && ownHost(actor.website);
  return `social@${host && !isLinkService(host) ? host : `${(actor.handles.x ?? 'team').toLowerCase()}.com`}`;
};

/** A company whose customer has a real complaint sends a new one, once the facts are there. */
export function promiseAmends(actor: Actor, handle: string, accountId: Id, what: string, at: Ms): void {
  if (giftOf(actor.id, at)) return;
  brands.set((s) => {
    s.gifts.push({
      id: newId('gift'),
      actorId: actor.id,
      accountId,
      handle,
      name: actor.name,
      what,
      kind: 'parcel',
      valueCents: 2000 + (hash(`${handle}:${what}`) % 8000),
      at,
      until: at + 14 * DAY,
      amends: true
    });
  });
}

/** What the people behind the account can really send, once they know where to. */
export function giftPowers(actor: Actor): Power[] {
  const gift = giftOf(actor.id);
  if (!gift) return [];
  const waits = gift.provider && tryService('deals')?.creditsWaitAt(gift.provider);
  if (gift.kind === 'credits')
    return [
      {
        id: 'send_present',
        when: 'talk',
        what: `really give the player what you offered (${gift.what}). As soon as they say they want it: ${waits ? `it is reserved for them and lands on their balance as soon as they sign in to ${waits} for the first time; they have no account there yet, so tell them that and never claim it is on an account` : 'it is on their balance at once, nothing else is needed'}. text: one short sentence, what it is for.`,
        allow: () => (tryService('deals') ? true : 'it cannot be booked right now'),
        run: ({ text = '' }, moment) =>
          giveCredits(actor, gift, text.trim(), Math.max(clock.now(), moment?.at ?? 0))
      }
    ];
  return [
    {
      id: 'send_present',
      when: 'talk',
      what: gift.amends
        ? `really send the player something to put things right (${gift.what}): a replacement of the same thing, or a new one. Only when they told you what is wrong with it and where to send it, and you believe them. text: what exactly is sent, a comma, and the address they gave.`
        : `really send what you offered (${gift.what}) to the player. As soon as they said where to; an address, or a place somebody can find, is enough. You do this yourself and at once, no colleague confirms it. ${gift.kind === 'food' ? 'It is at their door within the hour.' : 'It arrives in two to four days.'} text: what exactly is sent, a comma, and the address they gave.`,
      allow: ({ text }) => ((text?.trim().length ?? 0) < 12 ? 'say what is sent and to which address' : true),
      run: ({ text = '' }, moment) => send(actor, gift, text.trim(), Math.max(clock.now(), moment?.at ?? 0))
    }
  ];
}

/** A house number, a street, a place one lives or works at: enough for a courier. */
const ADDRESS =
  /\b\d{1,5}[a-z]?,? +(?:[a-z]\.? +)?\p{L}{3,}|\p{L}{3,}(?:stra(?:ss|ß)e|str\.|weg|platz|gasse) *\d|\b(?:street|avenue|road|lane|drive|boulevard|blvd|apartment|apt|suite|dorm|hotel|campus|rue|calle|via|avenida)\b/iu;
const YES =
  /\b(?:yes|yeah|yep|yup|sure|please|gladly|absolutely|deal|love|want|take (?:it|them)|thanks?|thank you|let'?s|send|ok|okay|ja|gerne|danke|s[ií]|oui|gracias|merci)\b/iu;

/**
 * They said where to, or yes, and the answer talks about it without anything being sent: "the team will confirm". Then
 * the present would never come, so they answer again.
 */
export function unsent(
  actorId: Id,
  answer: string[],
  does: string[],
  transcript: TranscriptLine[]
): string | undefined {
  const gift = giftOf(actorId);
  // What puts a complaint right may still depend on a photo or a receipt.
  if (!gift || gift.amends || !answer.length || does.includes('send_present')) return undefined;
  const said = transcript
    .filter(({ from, at }) => from === 'player' && at >= gift.at)
    .map(({ text }) => text);
  const settled =
    gift.kind === 'credits' ? YES.test(said.at(-1) ?? '') : said.some((text) => ADDRESS.test(text));
  if (!settled) return undefined;
  return `send_present: they have not used it, so nothing was sent, though the player ${gift.kind === 'credits' ? 'wants it' : 'said where to'}. There is nobody else who confirms, checks or sends ${gift.what}: it only comes when send_present is used together with this very answer, which then says that it is coming.`;
}

function giveCredits(actor: Actor, gift: Gift, text: string, at: Ms): string {
  settle(gift.id, { sentAt: at, arrivesAt: at, arrivedAt: at, sent: gift.what });
  return tryService('deals')!.grantCredits({
    provider: gift.provider ?? 'anthropic',
    amountCents: gift.valueCents,
    from: { name: actor.name, email: sender(actor), actorId: actor.id },
    why: `Hi ${playerName().split(' ')[0]},\n\n${text || 'this is for what you are building.'}`,
    at,
    provenance: 'simulated'
  });
}

const settle = (id: Id, change: Partial<Gift>): void =>
  brands.set((s) => {
    const one = s.gifts.find((gift) => gift.id === id);
    if (one) Object.assign(one, change);
  });

/** "a chili, 14 Hope Road, Kingston" without the address. */
const thing = ({ sent, what }: Gift): string => sent?.split(',')[0].trim() || what;

function send(actor: Actor, gift: Gift, text: string, at: Ms): string {
  const arrivesAt =
    gift.kind === 'food'
      ? at + chaos.float(28, 55) * MINUTE
      : at + chaos.float(2, 4) * DAY + chaos.float(0, 5) * HOUR;
  settle(gift.id, { sentAt: at, arrivesAt, sent: text.slice(0, 200) });
  schedule('brands.arrives', { giftId: gift.id }, { at: arrivesAt, key: `brands.gift:${gift.id}` });
  if (gift.kind === 'parcel')
    deliverEmail({
      from: { name: actor.name, email: sender(actor) },
      actorId: actor.id,
      subject: 'It is on its way',
      text: `Hi ${playerName().split(' ')[0]},\n\nwe sent you something: ${text}\n\nTracking number: ${tracking(gift.id)}\nExpected: ${new Date(arrivesAt).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}\n\n${actor.name}`,
      category: 'updates',
      provenance: 'simulated',
      at
    });
  return `${actor.name} sent ${playerName()} something for free: ${text}`;
}

/** What came to the door. Credits are no things. */
export const presents = (): { what: string; from: string; at: Ms; food: boolean }[] =>
  brands
    .get()
    .gifts.flatMap((gift) =>
      gift.arrivedAt && gift.kind !== 'credits'
        ? [{ what: thing(gift), from: gift.name, at: gift.arrivedAt, food: gift.kind === 'food' }]
        : []
    );

const tracking = (id: Id): string =>
  `1Z${String(hash(id)).padStart(10, '0')}${String(hash(`${id}:b`) % 1e6).padStart(6, '0')}`;

/** It is at the door. From here on it belongs to the player like anything they ordered. */
export function arrive(giftId: Id, at: Ms): void {
  const gift = brands.get().gifts.find(({ id }) => id === giftId);
  if (!gift || gift.arrivedAt) return;
  settle(giftId, { arrivedAt: at });
  bus.emit('order.delivered', {
    orderId: gift.id,
    at,
    items: [
      {
        title: `${thing(gift)} (from ${gift.name})`,
        category: gift.kind === 'food' ? 'food' : 'gift',
        quantity: 1,
        priceCents: gift.valueCents
      }
    ]
  });
  notify({
    appId: 'x',
    title: gift.kind === 'food' ? 'Food is at the door' : 'A parcel is at the door',
    body: `${thing(gift)}, from ${gift.name} (simulated)`,
    path: '/i/monetization/partnerships',
    group: `brands:${gift.id}`,
    at
  });
  noteAbout(gift.actorId, `What was sent for free has arrived: ${thing(gift)}`, 1, 2, at);
  record({
    text: `${gift.name} sent ${playerName()} ${thing(gift)} for free, and it has arrived.`,
    who: [gift.actorId],
    weight: 0.25,
    at,
    mine: true
  });
}
