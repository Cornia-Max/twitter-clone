import { getPlayer } from '@/world/player';
import { currentCompany } from '@/world/company';
import { gofundme } from './state';
import type { MediaItem } from '@/contracts/common';
import type { CategoryId } from './categories';
import type { Beneficiary } from './types';

/** What the steps of "Start a fundraiser" have collected so far. It survives closing the app. */
export interface Draft {
  country: string;
  zip: string;
  place: string;
  category: CategoryId | null;
  beneficiary: Beneficiary | null;
  beneficiaryName: string;
  goal: string;
  title: string;
  story: string;
  cover: MediaItem | null;
}

export function freshDraft(): Draft {
  const home = getPlayer()?.home;
  return {
    country: home?.country ?? 'United States',
    zip: '',
    place: home ? [...new Set([home.city, home.region])].filter(Boolean).join(', ') : '',
    category: null,
    beneficiary: null,
    beneficiaryName: '',
    goal: '',
    title: '',
    story: '',
    cover: null
  };
}

export const editDraft = (patch: Partial<Draft>): void =>
  gofundme.set((s) => void (s.draft = { ...(s.draft ?? freshDraft()), ...patch }));

export const dropDraft = (): void => gofundme.set((s) => void (s.draft = null));

export const MIN_STORY = 50;
export const MAX_TITLE = 60;
export const goalCents = ({ goal }: Pick<Draft, 'goal'>): number =>
  Math.round(Number(goal.replace(/[^\d.]/g, '')) * 100) || 0;

export type Step = 'where' | 'who' | 'goal' | 'cover' | 'story' | 'review';
export const STEPS: Step[] = ['where', 'who', 'goal', 'cover', 'story', 'review'];

/** Why a step cannot be left yet, or null. */
export function missing(draft: Draft, step: Step): string | null {
  switch (step) {
    case 'where':
      if (!draft.zip.trim()) return 'Enter your ZIP or postal code.';
      return draft.category ? null : 'Choose what best describes why you’re fundraising.';
    case 'who':
      if (!draft.beneficiary) return 'Choose who you’re fundraising for.';
      if (draft.beneficiary !== 'self' && draft.beneficiaryName.trim().length < 2)
        return draft.beneficiary === 'charity' ? 'Enter the name of the charity.' : 'Enter their name.';
      return null;
    case 'goal': {
      const cents = goalCents(draft);
      if (cents < 100_00) return 'Your goal has to be at least $100.';
      return cents > 100_000_000_00 ? 'Your goal has to be under $100,000,000.' : null;
    }
    case 'cover':
      return draft.cover ? null : 'Add a cover photo.';
    case 'story':
      if (draft.title.trim().length < 5) return 'Give your fundraiser a title.';
      return draft.story.trim().length < MIN_STORY
        ? `Tell a little more: a story has at least ${MIN_STORY} characters.`
        : null;
    case 'review':
      return null;
  }
}

/** What the player may fundraise as: themselves, or their company. */
export const organizerNames = (): string[] => {
  const me = getPlayer();
  const company = currentCompany();
  return [me ? `${me.firstName} ${me.lastName}`.trim() : 'You', ...(company ? [company.name] : [])];
};
