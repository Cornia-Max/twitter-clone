import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { getActor, noteAbout } from '@/world/actors';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { categoryOf } from './categories';
import { dropDraft, goalCents, missing, STEPS } from './draft';
import { balanceCents, feeOf } from './fees';
import { campaignUrl, mailPlayer, managePath, ring } from './messages';
import { causes, change, gofundme, myCampaign } from './state';
import type { Cents, Id, MediaItem, Ms } from '@/contracts/common';
import type { Donation, MyCampaign, Push } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Somebody gave to a fundraiser of the player, or the player gave to somebody else's. */
    'gofundme.donation': { campaignId: Id; cents: Cents; actorId?: Id; byPlayer: boolean; at: Ms };
  }
}

export type Outcome = { ok: true } | { ok: false; message: string };
const no = (message: string): Outcome => ({ ok: false, message });

export function slugFor(title: string): string {
  const base =
    title
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48)
      .replace(/-$/, '') || 'fundraiser';
  const taken = (slug: string): boolean =>
    !!myCampaign(slug) || Object.values(causes.get().byId).some((cause) => cause.slug === slug);
  let slug = base;
  for (let i = 2; taken(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/** Whether the outside world can see it. */
export const isOnline = ({ status, hidden }: Pick<MyCampaign, 'status' | 'hidden'>): boolean =>
  !hidden && (status === 'live' || status === 'review' || status === 'ended');

export const takesDonations = (campaign: Pick<MyCampaign, 'status' | 'donationsOff'>): boolean =>
  campaign.status === 'live' && !campaign.donationsOff;

/** Lets the next visitors come sooner, because something happened. */
export function poke(id: Id, delay = 6 * MINUTE, at = clock.now()): void {
  const campaign = myCampaign(id);
  if (!campaign || campaign.status !== 'live') return;
  change(id, (c) => void (c.wave = Math.min(c.wave, 2)));
  schedule('gofundme.wave', { campaignId: id }, { at: at + delay, key: `gofundme.wave:${id}` });
}

export function addPush(id: Id, push: Push): void {
  change(id, (campaign) => void (campaign.pushes = [...campaign.pushes, push].slice(-60)));
}

/** Puts the draft online. */
export function publish(
  organizer?: string
): { ok: true; campaign: MyCampaign } | { ok: false; message: string } {
  const { draft } = gofundme.get();
  const account = currentAccount('gofundme');
  if (!account) return { ok: false, message: 'Sign in to launch your fundraiser.' };
  if (account.restriction)
    return { ok: false, message: 'Your account cannot start fundraisers. Contact support to appeal.' };
  if (!draft) return { ok: false, message: 'There is nothing to launch yet.' };
  for (const step of STEPS) {
    const problem = missing(draft, step);
    if (problem) return { ok: false, message: problem };
  }
  const now = clock.now();
  const category = categoryOf(draft.category ?? 'community')!;
  const campaign: MyCampaign = {
    id: newId('gfm'),
    slug: slugFor(draft.title),
    accountId: account.id,
    organizer: organizer ?? playerName(),
    title: draft.title.trim(),
    story: draft.story.trim(),
    category: category.id,
    goalCents: goalCents(draft),
    cover: draft.cover,
    beneficiary: draft.beneficiary ?? 'self',
    ...(draft.beneficiary !== 'self' && { beneficiaryName: draft.beneficiaryName.trim() }),
    place: draft.place,
    zip: draft.zip.trim(),
    createdAt: now,
    publishedAt: now,
    status: 'live',
    donations: [],
    raisedCents: 0,
    feeCents: 0,
    count: 0,
    updates: [],
    transfers: [],
    visits: 0,
    pushes: [{ at: now, kind: 'published', audience: 45 * category.pull }],
    posts: {},
    seenUntil: now,
    wave: 0,
    reports: [],
    milestones: [],
    known: []
  };
  gofundme.set((s) => {
    s.campaigns.unshift(campaign);
    s.draft = null;
  });
  dropDraft();
  schedule(
    'gofundme.wave',
    { campaignId: campaign.id },
    { in: 5 * MINUTE, key: `gofundme.wave:${campaign.id}` }
  );
  const forWhom =
    campaign.beneficiary === 'self'
      ? ''
      : ` for ${campaign.beneficiaryName}${campaign.beneficiary === 'charity' ? ' (a charity)' : ''}`;
  const facts = `${campaign.organizer} started the fundraiser "${campaign.title}"${forWhom} on GoFundMe with a goal of ${usd(campaign.goalCents)} (${category.name}).`;
  record({ text: facts, public: true, weight: 0.3, mine: true });
  publishHeadline({
    title: `${campaign.organizer} starts a GoFundMe: "${campaign.title}"`,
    facts: `${facts} ${campaign.story.replace(/\s+/g, ' ').slice(0, 260)}`,
    kind: 'crowdfunding',
    about: 'player',
    importance: clamp(0.015 + (tryService('social')?.buzz() ?? 0) * 0.35, 0, 0.5),
    url: campaignUrl(campaign.slug),
    ...(campaign.cover && { media: [campaign.cover] }),
    tags: ['gofundme', campaign.category]
  });
  mailPlayer({
    subject: 'Your fundraiser is live',
    heading: `“${campaign.title}” is live`,
    paragraphs: [
      'Most donations come from people who know you or saw a post about it. Fundraisers that are shared in the first days raise far more than those that wait.',
      'Set up bank transfers now, so you can receive the money as soon as it comes in.'
    ],
    button: { label: 'Manage your fundraiser', path: managePath(campaign.id) }
  });
  return { ok: true, campaign };
}

/** Everything that arrives in one go: totals, the list on the page, the bell and the mails. */
export function receiveDonations(
  id: Id,
  incoming: Omit<Donation, 'id'>[],
  unlisted?: { count: number; cents: Cents; feeCents: Cents }
): void {
  const before = myCampaign(id);
  if (!before || (!incoming.length && !unlisted)) return;
  const gifts: Donation[] = incoming
    .map((gift) => ({ ...gift, id: newId('gift') }))
    .sort((a, b) => b.at - a.at);
  const cents = gifts.reduce((sum, gift) => sum + gift.cents, 0) + (unlisted?.cents ?? 0);
  const count = gifts.length + (unlisted?.count ?? 0);
  change(id, (campaign) => {
    campaign.donations = [...gifts, ...campaign.donations].sort((a, b) => b.at - a.at);
    campaign.raisedCents += cents;
    campaign.feeCents += gifts.reduce((sum, gift) => sum + feeOf(gift.cents), 0) + (unlisted?.feeCents ?? 0);
    campaign.count += count;
  });
  for (const gift of gifts)
    bus.emit('gofundme.donation', {
      campaignId: id,
      cents: gift.cents,
      ...(gift.actorId && { actorId: gift.actorId }),
      byPlayer: !!gift.mine,
      at: gift.at
    });
  const strangers = gifts.filter(({ mine }) => !mine);
  const at = gifts[0]?.at ?? clock.now();
  if (strangers.length) {
    const [first] = strangers;
    const total = usd(strangers.reduce((sum, gift) => sum + gift.cents, 0) + (unlisted?.cents ?? 0));
    const people = strangers.length + (unlisted?.count ?? 0);
    ring({
      title:
        people === 1
          ? `${first.name ?? 'An anonymous donor'} donated ${usd(first.cents)}`
          : `${people.toLocaleString('en-US')} people donated ${total}`,
      body: strangers.find(({ comment }) => comment)?.comment ?? before.title,
      path: managePath(id, 'donations'),
      group: `gofundme:${id}`,
      at
    });
    const big = strangers.filter(({ cents: amount }) => amount >= 250_00);
    if (!before.count || big.length)
      mailPlayer({
        subject: before.count
          ? `${big[0].name ?? 'An anonymous donor'} donated ${usd(big[0].cents)} to your fundraiser`
          : 'You received your first donation',
        paragraphs: [
          ...(before.count ? big : [first]).map(
            (gift) =>
              `${gift.name ?? 'An anonymous donor'} donated ${usd(gift.cents)}.${gift.comment ? `\n“${gift.comment}”` : ''}`
          ),
          'A thank-you note goes a long way: people who hear back share more often.'
        ],
        button: { label: 'Say thank you', path: managePath(id, 'donations') },
        at
      });
  }
  celebrate(id, at);
}

const MILESTONES = [0.25, 0.5, 1, 2, 5];

function celebrate(id: Id, at: Ms): void {
  const campaign = myCampaign(id);
  if (!campaign) return;
  const reached = MILESTONES.filter(
    (part) => campaign.raisedCents >= campaign.goalCents * part && !campaign.milestones.includes(part)
  );
  if (!reached.length) return;
  change(id, (c) => void c.milestones.push(...reached));
  const top = Math.max(...reached);
  const share = `${Math.round(top * 100)}%`;
  const facts = `The GoFundMe "${campaign.title}" by ${campaign.organizer} has raised ${usd(campaign.raisedCents)} of ${usd(campaign.goalCents)} from ${campaign.count.toLocaleString('en-US')} donations.`;
  record({ text: facts, public: true, weight: top >= 1 ? 0.45 : 0.2, mine: true, at });
  const size = Math.log10(Math.max(1, campaign.raisedCents / 100_000)) / 9;
  publishHeadline({
    title:
      top >= 1
        ? `${campaign.organizer}’s GoFundMe passes its goal of ${usd(campaign.goalCents)}`
        : `${campaign.organizer}’s GoFundMe reaches ${share} of its goal`,
    facts,
    kind: 'crowdfunding',
    about: 'player',
    importance: clamp(0.01 + size + (tryService('social')?.buzz() ?? 0) * 0.2, 0.01, 0.8),
    url: campaignUrl(campaign.slug),
    tags: ['gofundme', campaign.category],
    at
  });
  mailPlayer({
    subject: top >= 1 ? 'You reached your goal' : `You’re ${share} of the way there`,
    paragraphs: [
      facts,
      top >= 1
        ? 'You can raise your goal, keep going as it is, or turn donations off.'
        : 'Post an update: donors want to know what happens with their money.'
    ],
    button: { label: 'Open your fundraiser', path: managePath(id) },
    at
  });
}

/** Changes that visitors can see. Whoever judged the old page has to look again. */
export function editCampaign(
  id: Id,
  patch: Partial<Pick<MyCampaign, 'title' | 'story' | 'goalCents' | 'cover' | 'category'>>
): Outcome {
  const campaign = myCampaign(id);
  if (!campaign || campaign.status === 'removed') return no('This fundraiser is no longer available.');
  const title = patch.title?.trim() ?? campaign.title;
  const story = patch.story?.trim() ?? campaign.story;
  if (title.length < 5) return no('Give your fundraiser a title.');
  if (story.length < 50) return no('Your story is too short.');
  const goal = patch.goalCents ?? campaign.goalCents;
  if (goal < 100_00 || goal > 100_000_000_00) return no('Your goal has to be between $100 and $100,000,000.');
  const changedGoal = goal !== campaign.goalCents;
  change(id, (c) => {
    Object.assign(c, patch, { title, story, goalCents: goal });
    // What was celebrated stays so; a higher goal can be reached again.
    if (changedGoal) c.milestones = MILESTONES.filter((part) => c.raisedCents >= goal * part);
  });
  if (changedGoal)
    record({
      text: `${campaign.organizer} changed the goal of the GoFundMe "${title}" from ${usd(campaign.goalCents)} to ${usd(goal)}.`,
      public: true,
      weight: 0.15,
      mine: true
    });
  return { ok: true };
}

export function postUpdate(id: Id, text: string, media: MediaItem[] = []): Outcome {
  const campaign = myCampaign(id);
  const clean = text.trim().slice(0, 5000);
  if (!campaign || !isOnline(campaign)) return no('This fundraiser is no longer available.');
  if (clean.length < 3) return no('Write something first.');
  const at = clock.now();
  change(id, (c) => {
    c.updates.unshift({ id: newId('update'), at, text: clean, media });
    // Everybody who gave gets it by mail.
    if (c.count) c.pushes.push({ at, kind: 'update', audience: Math.min(c.count, 20_000) });
  });
  for (const actorId of new Set(campaign.donations.flatMap(({ actorId: donor }) => donor ?? [])))
    noteAbout(actorId, `Got an update on the fundraiser "${campaign.title}": ${clean.slice(0, 160)}`, 1, 1);
  record({
    text: `Update on the GoFundMe "${campaign.title}" by ${campaign.organizer}: ${clean.slice(0, 200)}`,
    public: true,
    weight: 0.2,
    mine: true
  });
  poke(id, 10 * MINUTE);
  return { ok: true };
}

export const removeUpdate = (id: Id, updateId: Id): void =>
  change(id, (c) => void (c.updates = c.updates.filter((update) => update.id !== updateId)));

/** A note to one donor, or to everybody who has not had one yet. */
export function thank(id: Id, text: string, donationId?: Id): number {
  const campaign = myCampaign(id);
  const clean = text.trim().slice(0, 1000);
  if (!campaign || !clean) return 0;
  const at = clock.now();
  const targets = campaign.donations.filter(
    (gift) => !gift.mine && !gift.refundedAt && !gift.thanks && (!donationId || gift.id === donationId)
  );
  const ids = new Set(targets.map((gift) => gift.id));
  change(id, (c) => {
    for (const gift of c.donations) if (ids.has(gift.id)) gift.thanks = { at, text: clean };
  });
  for (const { actorId, cents } of targets)
    if (actorId)
      noteAbout(
        actorId,
        `${playerName()} thanked them for donating ${usd(cents)}: ${clean.slice(0, 140)}`,
        donationId ? 5 : 2,
        donationId ? 3 : 1
      );
  return targets.length;
}

export function setDonations(id: Id, on: boolean): void {
  change(id, (c) => {
    if (on) delete c.donationsOff;
    else c.donationsOff = true;
  });
  if (on) poke(id);
}

export function endCampaign(id: Id): void {
  const campaign = myCampaign(id);
  if (campaign?.status !== 'live') return;
  cancelTask(`gofundme.wave:${id}`);
  change(id, (c) => {
    c.status = 'ended';
    c.endedAt = clock.now();
  });
  record({
    text: `${campaign.organizer} closed the GoFundMe "${campaign.title}" after ${usd(campaign.raisedCents)} from ${campaign.count} donations.`,
    public: true,
    weight: 0.2,
    mine: true
  });
}

/** A fundraiser can only go once nobody waits for its money. */
export function deleteCampaign(id: Id): Outcome {
  const campaign = myCampaign(id);
  if (!campaign) return { ok: true };
  if (campaign.count && balanceCents(campaign) > 0)
    return no('Transfer or refund the money first. Donors have to be able to see where it went.');
  if (campaign.transfers.some(({ status }) => status === 'on_its_way'))
    return no(
      'A transfer to your bank is still on its way. You can delete the fundraiser once it has arrived.'
    );
  cancelTask(`gofundme.wave:${id}`);
  gofundme.set((s) => void (s.campaigns = s.campaigns.filter((entry) => entry.id !== id)));
  return { ok: true };
}

/** Gives one donation back, fee included. */
export function refundDonation(id: Id, donationId: Id, at = clock.now()): Outcome {
  const campaign = myCampaign(id);
  const gift = campaign?.donations.find((entry) => entry.id === donationId);
  if (!campaign || !gift || gift.refundedAt) return no('This donation has been refunded.');
  if (balanceCents(campaign) < gift.cents - feeOf(gift.cents))
    return no('There is not enough money left on this fundraiser to refund it.');
  change(id, (c) => {
    const target = c.donations.find((entry) => entry.id === donationId);
    if (!target) return;
    target.refundedAt = at;
    c.raisedCents -= gift.cents;
    c.feeCents -= feeOf(gift.cents);
    c.count--;
  });
  if (gift.actorId && getActor(gift.actorId))
    noteAbout(gift.actorId, `Got the ${usd(gift.cents)} back for "${campaign.title}"`, 0, 1);
  return { ok: true };
}

/** "Message friends": people who know the player get the link. Asking them again soon after changes nothing. */
export function shareWithFriends(id: Id): boolean {
  const campaign = myCampaign(id);
  if (!campaign || campaign.status !== 'live') return false;
  const last = campaign.pushes.findLast(({ kind }) => kind === 'friends');
  const now = clock.now();
  const fresh = !last || now - last.at > 3 * 24 * 60 * MINUTE;
  if (fresh) {
    addPush(id, { at: now, kind: 'friends', audience: last ? 14 : 38 });
    poke(id, 4 * MINUTE);
  }
  return fresh;
}
