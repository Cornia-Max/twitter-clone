import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { currentAccount } from '@/world/accounts';
import { getPlayer } from '@/world/player';
import { amazon } from './state';
import type { Id, MediaItem } from '@/contracts/common';
import type { Review } from './types';

/** Bought here and received: then the review says "Verified Purchase". */
export const received = (productId: Id): boolean =>
  amazon
    .get()
    .orders.some(({ lines, parcels }) =>
      lines.some(
        (line, i) => line.productId === productId && parcels.some((p) => p.deliveredAt && p.lines.includes(i))
      )
    );

export function writeReview(
  productId: Id,
  input: { stars: number; title: string; text: string; media?: MediaItem[] }
): Review {
  const previous = amazon.get().reviews[productId];
  const review: Review = {
    id: previous?.id ?? newId('rev'),
    name: currentAccount('amazon')?.displayName ?? 'Amazon Customer',
    country: getPlayer()?.home.country ?? 'the United States',
    stars: input.stars,
    title: input.title.trim().slice(0, 120),
    text: input.text.trim().slice(0, 5000),
    at: clock.now(),
    verified: received(productId),
    helpful: previous?.helpful ?? 0,
    mine: true,
    ...(input.media?.length && { media: input.media })
  };
  amazon.set((s) => void (s.reviews[productId] = review));
  return review;
}

export const removeReview = (productId: Id): void => amazon.set((s) => void delete s.reviews[productId]);

export const toggleHelpful = (reviewId: Id): void =>
  amazon.set(
    (s) =>
      void (s.helpful = s.helpful.includes(reviewId)
        ? s.helpful.filter((id) => id !== reviewId)
        : [...s.helpful, reviewId].slice(-400))
  );
