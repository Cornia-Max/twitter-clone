import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { BankSetup, Cause, Gift, MyCampaign } from './types';
import type { Draft } from './draft';

const initial = () => ({
  /** Newest first. */
  campaigns: [] as MyCampaign[],
  draft: null as Draft | null,
  bank: null as BankSetup | null,
  /** Newest first. */
  gifts: [] as Gift[],
  following: [] as Id[],
  newsRead: 0 as Ms
});

const KEPT_DONATIONS = 1500;

/** What belongs to the player. */
export const gofundme = createSlice('shopping_gofundme', initial, {
  compact: (s) => ({
    ...s,
    campaigns: s.campaigns.map((campaign) =>
      campaign.donations.length <= KEPT_DONATIONS
        ? campaign
        : {
            ...campaign,
            donations: [
              ...campaign.donations.slice(0, KEPT_DONATIONS),
              // Words and people the player may meet again stay on the page.
              ...campaign.donations.slice(KEPT_DONATIONS).filter(({ comment, mine }) => comment || mine)
            ]
          }
    )
  })
});

/** Fundraisers of others. */
export const causes = createSlice(
  'shopping_causes',
  () => ({
    byId: {} as Record<Id, Cause>,
    /** Which ones a page shows: 'home', 'cat:medical', 'q:flood relief'. */
    lists: {} as Record<string, { ids: Id[]; at: Ms }>
  }),
  {
    compact: (s) => {
      if (Object.keys(s.byId).length <= 500) return s;
      const mine = gofundme.get();
      const lists = Object.fromEntries(
        Object.entries(s.lists)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 40)
      );
      const keep = new Set([
        ...mine.gifts.map(({ campaignId }) => campaignId),
        ...mine.following,
        ...Object.values(lists).flatMap(({ ids }) => ids)
      ]);
      return { lists, byId: Object.fromEntries(Object.entries(s.byId).filter(([id]) => keep.has(id))) };
    }
  }
);

export const myCampaign = (idOrSlug: string): MyCampaign | undefined =>
  gofundme.get().campaigns.find(({ id, slug }) => id === idOrSlug || slug === idOrSlug);

export function change(id: Id, edit: (campaign: MyCampaign) => void): void {
  gofundme.set((s) => {
    const target = s.campaigns.find((campaign) => campaign.id === id);
    if (target) edit(target);
  });
}
