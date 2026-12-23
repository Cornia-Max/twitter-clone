import { clock } from '@/kernel/clock';
import { hostContent } from '@/world/published';
import { openDesk } from '@/world/desks';
import {
  accountById,
  appealCase,
  casesAgainst,
  isMine,
  me,
  patchAccount,
  patchPost,
  playerAccounts,
  posts,
  postsBy,
  storedPost
} from '../../engine';
import { shown } from '@/world/pictures';
import { usd } from '@/world/money';
import { money, refund } from '@/world/money';
import { creatorOf } from './creator';
import { giftPremium, leave, membershipOf } from './premium';
import { PLANS } from './plans';
import type { StoredPost } from '../../engine';
import type { Published, Removal } from '@/world/published';
import type { Unsubscribe } from '@/contracts/common';

const publish = (post: StoredPost): Published => {
  const author = accountById(post.authorId);
  const pictures = post.media.map((item) => `[${item.kind}: ${shown(item) ?? 'no description'}]`).join(' ');
  return {
    ref: post.id,
    kind: 'post',
    title: (post.article?.title ?? post.text).replace(/\s+/g, ' ').slice(0, 80) || 'Post with media',
    url: `https://x.com/${author?.handle ?? 'i'}/status/${post.id}`,
    ...(author && !author.isPlayer && { byId: author.actorId ?? author.id }),
    at: post.createdAt,
    shows: [
      post.article && `Article "${post.article.title}": ${post.article.body.slice(0, 400)}`,
      post.text,
      pictures
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 700),
    pictures: post.media.flatMap((item) => (item.kind === 'image' ? [item.url] : []))
  };
};
const idIn = (refOrUrl: string): string | undefined =>
  /(?:x|twitter)\.com\/[^/]+\/(?:status|article)\/(\d+)/.exec(refOrUrl)?.[1] ??
  /^\d{6,}$/.exec(refOrUrl)?.[0];
const online = (post: StoredPost | undefined): post is StoredPost =>
  !!post && (post.status === 'live' || post.status === 'limited') && !post.repostOfId;

const byAuthor = (post: StoredPost): string => `This Post from @${accountById(post.authorId)?.handle}`;
const REASONS: Record<Removal['reason'], (post: StoredPost) => string> = {
  copyright: (post) =>
    `${byAuthor(post)} has been withheld in response to a report from the copyright holder.`,
  trademark: (post) =>
    `${byAuthor(post)} has been withheld in response to a report from the trademark holder.`,
  court: (post) => `${byAuthor(post)} has been withheld in response to a legal demand.`,
  rules: () => 'This Post violated the X Rules.'
};
/** What others wrote or showed lately: that is what can be compared with a complaint. */
const SEEN = 150;

const host = (): Unsubscribe =>
  hostContent({
    id: 'x',
    name: 'X',
    copyrightMail: 'copyright@x.com',
    copyrightUrl: 'https://help.x.com/forms/dmca',
    mine: () =>
      playerAccounts()
        .flatMap(({ id }) => postsBy(id))
        .filter(online)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(publish),
    others: () =>
      Object.values(posts.get().byId)
        .filter((post) => online(post) && post.createdAt <= clock.now() && !isMine(post.authorId))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, SEEN)
        .map(publish),
    find: (refOrUrl) => {
      const post = storedPost(idIn(refOrUrl));
      return online(post) ? publish(post) : null;
    },
    takeDown: (ref, { reason, noticeUrl }) => {
      const post = storedPost(ref);
      // What the real X shows is not ours to change.
      if (!online(post) || post.provenance === 'mirrored') return false;
      patchPost(ref, (p) => {
        p.status = 'removed';
        p.statusReason = REASONS[reason](post);
        p.noticeUrl = noticeUrl;
      });
      return true;
    },
    putBack: (ref) => {
      const post = storedPost(ref);
      if (post?.status !== 'removed') return false;
      patchPost(ref, (p) => {
        p.status = 'live';
        delete p.statusReason;
        delete p.noticeUrl;
      });
      return true;
    }
  });

const desk = (): Unsubscribe =>
  openDesk({
    id: 'x.support',
    org: 'X',
    addresses: ['support@x.com', 'x.com'],
    service: 'x',
    role: 'X Support. A small team with far too many tickets: short, standard-sounding answers, often after a day or more. They go by the X Rules and by what the system shows, never by follower counts, pressure or threats.',
    facts: (login) => {
      const account = accountById(login?.id) ?? me();
      if (!account) return 'No X account of theirs can be found.';
      const membership = membershipOf(account.id);
      const cases = casesAgainst(account.id).slice(0, 3);
      const last = creatorOf(account.id).payouts[0];
      return [
        `@${account.handle}, joined ${new Date(account.joinedAt).toLocaleDateString('en-US')}, ${account.followers} followers, checkmark: ${account.verified}.`,
        account.suspended
          ? `SUSPENDED: ${account.suspended.reason}`
          : account.locked &&
            `LOCKED until ${new Date(account.locked.until).toLocaleString('en-US')}: ${account.locked.reason}`,
        membership
          ? `X ${PLANS[membership.plan].name}, ${usd(PLANS[membership.plan][membership.interval])} per ${membership.interval}${membership.until ? '; canceled, runs out' : ''}.`
          : 'No Premium subscription.',
        last &&
          `Last creator payout: ${usd(last.revenueCents + last.subscriptionCents)}${last.held ? ` (held: ${last.held})` : ''}.`,
        ...cases.map(
          ({ decision, status }) =>
            `Decision: ${decision?.sanction}, rule ${decision?.rule}: ${decision?.explanation} Status: ${status}.`
        )
      ]
        .filter(Boolean)
        .join('\n');
    },
    abilities: (login) => {
      const account = accountById(login?.id) ?? me();
      if (!account) return [];
      const open = casesAgainst(account.id).find(({ status }) => status === 'decided');
      const membership = membershipOf(account.id);
      const payment =
        membership &&
        money
          .get()
          .txns.find(
            (t) => t.ref === `x-premium:${account.id}` && t.amountCents < 0 && t.status === 'posted'
          );
      return [
        ...(!membership && !account.suspended && !account.locked
          ? [
              {
                id: 'gift_premium',
                what: 'give the account X Premium with its blue checkmark for nothing. X does this for accounts whose followers include many that are verified, for a real company or public figure that others imitate, or after a fault of X. amount: months, 1 to 12.',
                allow: ({ amount = 0 }: { amount?: number }) =>
                  amount >= 1 && amount <= 12 ? (true as const) : 'between 1 and 12 months',
                run: ({ amount = 1 }: { amount?: number }) => {
                  const until = giftPremium(account.id, Math.round(amount));
                  return `@${account.handle} has X Premium with a blue checkmark for free until ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'long' })}.`;
                }
              }
            ]
          : []),
        ...(open
          ? [
              {
                id: 'open_appeal',
                what: 'send the decision against them to the appeals reviewers. text: what they say in their defence. Their answer comes by itself.',
                run: ({ text = '' }) =>
                  appealCase(open.id, text || 'Sent by support').ok
                    ? 'The appeal is with the reviewers.'
                    : 'This decision can’t be appealed any more.'
              }
            ]
          : []),
        ...(account.locked && !account.suspended
          ? [
              {
                id: 'unlock_account',
                what: 'unlock the account early. Only when the lock was plainly a mistake.',
                run: () => {
                  patchAccount(account.id, (a) => void delete a.locked);
                  return `@${account.handle} is unlocked.`;
                }
              }
            ]
          : []),
        ...(payment
          ? [
              {
                id: 'refund_premium',
                what: `refund the last Premium payment (${usd(-payment.amountCents)}) and end the plan. X does this rarely: a double charge, a feature that never worked.`,
                run: () => {
                  leave(account.id);
                  return refund(payment.id)
                    ? `${usd(-payment.amountCents)} was refunded and the plan was canceled.`
                    : 'The payment was already refunded.';
                }
              }
            ]
          : [])
      ];
    }
  });

export const startHosting = (): Unsubscribe[] => [host(), desk()];
