import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { noteAbout, rememberActor } from '@/world/actors';
import { record } from '@/world/journal';
import { cancelSubscription, charge, money, refund, subscribe, usd } from '@/world/money';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { receiveDonations, takesDonations } from './campaigns';
import { exposedAt, gone } from './causes';
import { campaignPath, mailPlayer, ring } from './messages';
import { causes, change, gofundme, myCampaign } from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Cause, Gift } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'gofundme.thanks': { giftId: Id };
    'gofundme.news': { causeId: Id; index: number };
    'gofundme.exposed': { causeId: Id };
  }
}

export interface GiveInput {
  /** One per visit to the donate page: pressing the button twice pays once. */
  token: Id;
  campaignId: Id;
  cents: Cents;
  tipCents: Cents;
  source: PaySource;
  anonymous: boolean;
  comment?: string;
  monthly?: boolean;
}
export type GiveResult = { ok: true; gift: Gift } | { ok: false; message: string };

const refOf = (token: Id): string => `gofundme:${token}`;

export function give(input: GiveInput): GiveResult {
  const { token, campaignId, source, anonymous, monthly } = input;
  const done = gofundme.get().gifts.find(({ id }) => id === token);
  if (done) return { ok: true, gift: done };
  const own = myCampaign(campaignId);
  const cause = causes.get().byId[campaignId];
  if (own ? !takesDonations(own) : !cause || gone(cause))
    return { ok: false, message: 'This fundraiser is not accepting donations right now.' };
  const cents = Math.round(input.cents);
  const tipCents = Math.max(0, Math.round(input.tipCents));
  if (!(cents >= 5_00)) return { ok: false, message: 'Please enter a donation amount of $5 or more.' };
  if (cents > 15_000_00 * 10) return { ok: false, message: 'The largest single donation is $150,000.' };
  const title = own?.title ?? cause!.title;
  const slug = own?.slug ?? cause!.slug;
  const ref = refOf(token);
  const order = {
    source,
    amountCents: cents + tipCents,
    merchant: 'GoFundMe',
    category: 'donation' as const,
    ref
  };
  let subscriptionId: Id | undefined;
  if (monthly) {
    const started = subscribe({ ...order, plan: `Monthly donation: ${title}`, interval: 'month' });
    if (!started.ok) return started;
    subscriptionId = started.subscription.id;
  } else {
    const paid = charge({ ...order, memo: title });
    if (!paid.ok) return paid;
  }
  const at = clock.now();
  const gift: Gift = {
    id: token,
    campaignId,
    title,
    slug,
    at,
    cents,
    tipCents,
    anonymous,
    ...(input.comment?.trim() && { comment: input.comment.trim().slice(0, 1000) }),
    txnId: money.get().txns.find((txn) => txn.ref === ref && txn.status !== 'declined')?.id ?? '',
    source,
    ...(subscriptionId && { subscriptionId })
  };
  settle(gift);
  mailPlayer({
    subject: 'Thank you for your donation',
    heading: `You donated ${usd(cents)}`,
    paragraphs: [
      `To: ${title}\nDonation: ${usd(cents)}${monthly ? ' every month' : ''}\nTip for GoFundMe: ${usd(tipCents)}\nTotal: ${usd(cents + tipCents)}`,
      'Your donation is protected by the GoFundMe Giving Guarantee: you get a full refund for up to a year in the rare case of fraud.'
    ],
    button: { label: 'View the fundraiser', path: campaignPath(slug) }
  });
  return { ok: true, gift };
}

/** The organiser of somebody else's fundraiser: the same person whenever the player meets them again. */
export function organizerOf(cause: Cause): Actor {
  const base = persona(`organizer:${cause.id}`);
  return {
    ...base,
    name: cause.organizer,
    location: cause.place,
    bio: `Runs the GoFundMe "${cause.title}"`,
    interests: [cause.title, ...base.interests].slice(0, 5)
  };
}

/** Books a donation that has been paid, and lets everything follow that follows from it. */
function settle(gift: Gift): void {
  gofundme.set((s) => void s.gifts.unshift(gift));
  if (myCampaign(gift.campaignId))
    return receiveDonations(gift.campaignId, [
      {
        at: gift.at,
        cents: gift.cents,
        name: gift.anonymous ? null : playerName(),
        mine: true,
        ...(gift.subscriptionId && { monthly: true }),
        ...(gift.comment && { comment: gift.comment })
      }
    ]);
  const cause = causes.get().byId[gift.campaignId];
  if (!cause) return;
  bus.emit('gofundme.donation', { campaignId: cause.id, cents: gift.cents, byPlayer: true, at: gift.at });
  const share = gift.cents / cause.goalCents;
  const organizer = rememberActor(organizerOf(cause));
  if (!gift.anonymous)
    noteAbout(
      organizer.id,
      `${playerName()} gave ${usd(gift.cents)} to their fundraiser "${cause.title}"${gift.comment ? ` and wrote: ${gift.comment.slice(0, 120)}` : ''}`,
      Math.min(70, 8 + share * 160),
      Math.min(35, 5 + share * 60)
    );
  record({
    text: `${gift.anonymous ? 'An anonymous donor' : playerName()} gave ${usd(gift.cents)} to the GoFundMe "${cause.title}" of ${cause.organizer} (${cause.place}).`,
    who: [organizer.id],
    // A big gift under one's own name gets around.
    public: !gift.anonymous && gift.cents >= 500_00,
    weight: gift.anonymous ? 0.1 : Math.min(0.6, 0.12 + share * 0.4 + gift.cents / 10_000_000),
    mine: true,
    at: gift.at
  });
  if (!gofundme.get().gifts.some(({ id, campaignId }) => id !== gift.id && campaignId === cause.id))
    schedule('gofundme.thanks', { giftId: gift.id }, { at: gift.at + chaos.float(1.5, 26) * HOUR });
  followNews(cause);
}

/** Mails about what happens next go to donors and followers. */
function followNews(cause: Cause): void {
  cause.detail?.later.forEach(({ days }, index) => {
    const at = (cause.detail?.at ?? 0) + days * DAY;
    if (at > clock.now())
      schedule(
        'gofundme.news',
        { causeId: cause.id, index },
        { at, key: `gofundme.news:${cause.id}:${index}` }
      );
  });
}

export const isFollowing = (id: Id): boolean => gofundme.get().following.includes(id);
export function follow(id: Id): void {
  const on = !isFollowing(id);
  gofundme.set((s) => {
    s.following = on ? [...s.following, id] : s.following.filter((entry) => entry !== id);
  });
  const cause = causes.get().byId[id];
  if (on && cause) followNews(cause);
}

/** Words of support are asked for after paying, like on the real site. */
export function addWords(giftId: Id, text: string): void {
  const gift = gofundme.get().gifts.find(({ id }) => id === giftId);
  const words = text.trim().slice(0, 1000);
  if (!gift || !words) return;
  gofundme.set((s) => {
    const target = s.gifts.find(({ id }) => id === giftId);
    if (target) target.comment = words;
  });
  const cause = causes.get().byId[gift.campaignId];
  if (cause && !gift.anonymous)
    noteAbout(
      organizerOf(cause).id,
      `${playerName()} wrote on their fundraiser: ${words.slice(0, 160)}`,
      3,
      2
    );
  change(gift.campaignId, (c) => {
    const row = c.donations.find(({ mine, at, cents }) => mine && at === gift.at && cents === gift.cents);
    if (row) row.comment = words;
  });
}

/** "Request a refund" within a week, while the organiser has not had the money. */
export function takeBack(giftId: Id): { ok: true } | { ok: false; message: string } {
  const gift = gofundme.get().gifts.find(({ id }) => id === giftId);
  if (!gift || gift.refundedAt) return { ok: false, message: 'This donation has been refunded.' };
  if (clock.now() - gift.at > 7 * DAY)
    return {
      ok: false,
      message: 'Refunds are possible within 7 days. After that, contact support about the Giving Guarantee.'
    };
  returnGift(gift, clock.now());
  return { ok: true };
}

function returnGift(gift: Gift, at: Ms): void {
  if (gift.subscriptionId) stopMonthly(gift.subscriptionId);
  refund(gift.txnId);
  gofundme.set((s) => {
    const target = s.gifts.find(({ id }) => id === gift.id);
    if (target) target.refundedAt = at;
  });
}

export const stopMonthly = (subscriptionId: Id): void => cancelSubscription(subscriptionId);

/** The page turned out to be a fraud. GoFundMe takes it down, and everybody gets their money back. */
function expose(causeId: Id, at: Ms): void {
  const cause = causes.get().byId[causeId];
  if (!cause || !exposedAt(cause)) return;
  const gifts = gofundme.get().gifts.filter((gift) => gift.campaignId === causeId && !gift.refundedAt);
  const back = gifts.reduce((sum, { cents, tipCents }) => sum + cents + tipCents, 0);
  for (const gift of gifts) returnGift(gift, at);
  if (!gifts.length) return;
  record({
    text: `The GoFundMe "${cause.title}" of ${cause.organizer} was a fraud. ${cause.detail?.exposure?.text ?? ''} Donors were refunded.`,
    public: true,
    weight: 0.25,
    at
  });
  noteAbout(organizerOf(cause).id, `GoFundMe took down their fundraiser "${cause.title}" for fraud`, -20, 0);
  ring({
    title: `You were refunded ${usd(back)}`,
    body: `“${cause.title}” was removed`,
    path: '/donations',
    group: `gofundme:${causeId}`,
    at
  });
  mailPlayer({
    from: 'safety',
    subject: `We refunded your donation to “${cause.title}”`,
    paragraphs: [
      'We have removed this fundraiser because it broke our rules.',
      cause.detail?.exposure?.text ?? '',
      `Under the GoFundMe Giving Guarantee you get everything back: ${usd(back)}, including your tip.`
    ].filter(Boolean),
    button: { label: 'Your donations', path: '/donations' },
    important: true,
    at
  });
}

export const startGiving = (): Unsubscribe[] => [
  bus.on('money.subscription', ({ subscription, event }) => {
    if (event !== 'renewed' || !subscription.ref?.startsWith('gofundme:')) return;
    const { gifts } = gofundme.get();
    const first = gifts.find(
      ({ subscriptionId, id }) => subscriptionId === subscription.id && refOf(id) === subscription.ref
    );
    if (!first) return;
    const own = myCampaign(first.campaignId);
    const cause = causes.get().byId[first.campaignId];
    // Money by card is pending for some days.
    const txn = money
      .get()
      .txns.find(
        ({ id, ref, status }) =>
          ref === subscription.ref &&
          (status === 'posted' || status === 'pending') &&
          !gifts.some(({ txnId }) => txnId === id)
      );
    if (!txn) return;
    // Nobody is there to receive it any more.
    if (own ? !takesDonations(own) : !cause || gone(cause)) {
      refund(txn.id);
      cancelSubscription(subscription.id);
      return;
    }
    settle({ ...first, id: newId('give'), at: txn.at, txnId: txn.id, comment: undefined });
  }),
  onTask('gofundme.thanks', ({ giftId }, { at }) => {
    const gift = gofundme.get().gifts.find(({ id }) => id === giftId);
    const cause = gift && causes.get().byId[gift.campaignId];
    if (!gift || gift.refundedAt || !cause?.detail?.thanks || gone(cause)) return;
    // Not everybody thinks of it.
    if (rng(`thanks:${giftId}`).chance(0.2)) return;
    ring({
      title: `${cause.organizer} thanked you`,
      body: cause.detail.thanks,
      path: campaignPath(cause.slug),
      group: `gofundme:${cause.id}`,
      at
    });
    mailPlayer({
      sender: cause.organizer,
      subject: `A thank-you note from ${cause.organizer}`,
      paragraphs: [cause.detail.thanks],
      button: { label: 'View the fundraiser', path: campaignPath(cause.slug) },
      at
    });
  }),
  onTask('gofundme.news', ({ causeId, index }, { at }) => {
    const cause = causes.get().byId[causeId];
    const news = cause?.detail?.later[index];
    const { gifts, following } = gofundme.get();
    const cares =
      following.includes(causeId) || gifts.some((gift) => gift.campaignId === causeId && !gift.refundedAt);
    if (!cause || !news || !cares || gone(cause, at)) return;
    ring({
      title: `New update: ${cause.title}`,
      body: news.text,
      path: campaignPath(cause.slug),
      group: `gofundme:${causeId}`,
      at
    });
    mailPlayer({
      sender: cause.organizer,
      subject: `Update: ${cause.title}`,
      paragraphs: [news.text],
      button: { label: 'Read it on GoFundMe', path: campaignPath(cause.slug) },
      at
    });
  }),
  onTask('gofundme.exposed', ({ causeId }, { at }) => expose(causeId, at))
];
