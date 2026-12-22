import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { persona } from '@/world/personas';
import { payAt } from './buyers';
import { linkByUrl } from './checkout';
import { conversion, offerOf } from './offers';
import { sold } from './sold';
import { getMerchant, linkUrl, stripe } from './state';
import type { Ms } from '@/contracts/common';
import type { XPost } from '@/contracts/social';
import type { Link, Payment } from './types';

/**
 * Sales through payment links the player shares. Views of a post become clicks, clicks become buyers. Who buys on the
 * player's own site is in shops.ts.
 */

const LINKS = /https:\/\/buy\.stripe\.com\/[\w]+/g;

export function linksIn(text: string): Link[] {
  const found = (text.match(LINKS) ?? []).map(linkByUrl).filter((l): l is Link => !!l?.live && l.active);
  return found.filter((link, i) => found.indexOf(link) === i);
}

function notePost(post: XPost): void {
  const [link] = linksIn([post.text, post.card?.url, post.article?.body].filter(Boolean).join(' '));
  if (link) stripe.set((s) => void (s.posts[post.id] = { linkId: link.id, views: 0, at: post.createdAt }));
}

const FOLLOW: Ms = 21 * DAY;

/** Turns views that came in since the last look into visits of the payment page and sales. */
export function settlePosts(now: Ms = clock.now()): void {
  const { posts, links, prices } = stripe.get();
  const merchant = getMerchant();
  if (merchant?.status !== 'active') return;
  const x = tryService('social');
  if (!x) return;
  for (const [postId, seen] of Object.entries(posts)) {
    const post = x.post(postId);
    const link = links[seen.linkId];
    if (!post || post.status !== 'live' || !link || now - seen.at > FOLLOW) {
      stripe.set((s) => void delete s.posts[postId]);
      continue;
    }
    const fresh = post.metrics.views - seen.views;
    if (fresh < 40) continue;
    stripe.set((s) => void (s.posts[postId].views = post.metrics.views));
    if (!link.active) continue;
    const r = rng(`${postId}:${post.metrics.views}`);
    const price = prices[link.items[0]?.priceId];
    if (!price) continue;
    const offer = offerOf(price.productId);
    // One to two in a hundred viewers follow a link that interests them.
    const visits = poisson(r.next, fresh * (0.003 + 0.018 * offer.appeal));
    visitLink(link, visits, now, r.next);
  }
}

/** People who have the payment page open. */
export function visitLink(link: Link, visits: number, now: Ms, random: () => number = chaos.next): Payment[] {
  const price = stripe.get().prices[link.items[0]?.priceId];
  if (!price || visits <= 0) return [];
  const chance = conversion(offerOf(price.productId), price.amountCents * link.items[0].quantity);
  const buyers = Math.min(60, poisson(random, visits * chance));
  const abandoned = Math.max(0, visits - buyers);
  stripe.set((s) => void (s.links[link.id].views += abandoned));
  const paid: Payment[] = [];
  for (let i = 0; i < buyers; i++) {
    const seed = `${link.id}:${now}:${i}:${Math.floor(random() * 1e9)}`;
    const { name, handles } = persona(seed);
    const buyer = { seed, name, email: handles.email ?? '', via: 'a post on X' };
    const { payment } = payAt(linkUrl(link), buyer, now);
    if (payment) paid.push(payment);
  }
  if (paid.length)
    sold(paid, {
      count: paid.length,
      totalCents: paid.reduce((sum, p) => sum + p.amountCents, 0),
      description: paid[0].description,
      ref: `link:${link.id}:${now}`,
      at: now
    });
  return paid;
}

export function poisson(random: () => number, mean: number): number {
  if (mean <= 0) return 0;
  if (mean > 50) {
    const noise = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    return Math.max(0, Math.round(mean + noise * Math.sqrt(mean)));
  }
  const limit = Math.exp(-clamp(mean, 0, 50));
  let count = 0;
  for (let product = random(); product > limit; product *= random()) count++;
  return count;
}

export const startSales = (): (() => void) => bus.on('x.posted', notePost);
export const SALES_EVERY: Ms = HOUR / 12;
