import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { noteAbout } from '@/world/actors';
import { deliverEmail, notify } from '@/world/comms';
import { playerName } from '@/world/player';
import { brands } from './state';
import type { Actor } from '@/contracts/actors';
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

/** Companies answer from addresses of their own; without one it comes from the shop they send with. */
const sender = (actor: Actor): string =>
  actor.handles.email ??
  `social@${(actor.website ?? '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0] || `${(actor.handles.x ?? 'team').toLowerCase()}.com`}`;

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
  return [
    {
      id: 'send_present',
      when: 'talk',
      what: gift.amends
        ? `really send the player something to put things right (${gift.what}): a replacement of the same thing, or a new one. Only when they told you what is wrong with it and where to send it, and you believe them. text: what exactly is sent, a comma, and the address they gave.`
        : `really send what you offered (${gift.what}) to the player. As soon as they said where to; an address, or a place somebody can find, is enough. ${gift.kind === 'food' ? 'It is at their door within the hour.' : 'It arrives in two to four days.'} text: what exactly is sent, a comma, and the address they gave.`,
      allow: ({ text }) => ((text?.trim().length ?? 0) < 12 ? 'say what is sent and to which address' : true),
      run: ({ text = '' }, moment) => send(actor, gift, text.trim(), Math.max(clock.now(), moment?.at ?? 0))
    }
  ];
}

function send(actor: Actor, gift: Gift, text: string, at: Ms): string {
  const arrivesAt =
    gift.kind === 'food'
      ? at + chaos.float(28, 55) * MINUTE
      : at + chaos.float(2, 4) * DAY + chaos.float(0, 5) * HOUR;
  brands.set((s) => {
    const one = s.gifts.find(({ id }) => id === gift.id);
    if (one) Object.assign(one, { sentAt: at, arrivesAt, sent: text.slice(0, 200) });
  });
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

const tracking = (id: Id): string =>
  `1Z${String(hash(id)).padStart(10, '0')}${String(hash(`${id}:b`) % 1e6).padStart(6, '0')}`;

/** It is at the door. From here on it belongs to the player like anything they ordered. */
export function arrive(giftId: Id, at: Ms): void {
  const gift = brands.get().gifts.find(({ id }) => id === giftId);
  if (!gift || gift.arrivedAt) return;
  brands.set((s) => {
    const one = s.gifts.find(({ id }) => id === giftId);
    if (one) one.arrivedAt = at;
  });
  bus.emit('order.delivered', {
    orderId: gift.id,
    at,
    items: [
      {
        title: `${gift.what} (from ${gift.name})`,
        category: gift.kind === 'food' ? 'food' : 'gift',
        quantity: 1,
        priceCents: gift.valueCents
      }
    ]
  });
  notify({
    appId: 'x',
    title: gift.kind === 'food' ? 'Food is at the door' : 'A parcel is at the door',
    body: `${gift.sent?.split(',')[0] ?? gift.what}, from ${gift.name} (simulated)`,
    path: `/${gift.handle}`,
    group: `brands:${gift.id}`,
    at
  });
  noteAbout(gift.actorId, `What was sent for free has arrived: ${gift.what}`, 1, 2, at);
}
