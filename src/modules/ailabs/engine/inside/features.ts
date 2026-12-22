import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/**
 * Something new in the chat app of a lab that its head ordered and its engineers built. Any wish that fits in one of
 * these places really works, because the assistant does it: the app only gives it a place, a name and a switch.
 */
export type Spot =
  /** An entry in the menu beside the message box, on or off for the next messages. */
  | 'menu'
  /** A button below every answer. */
  | 'answer'
  /** A switch in the settings. */
  | 'switch'
  /** A page of its own, reached from the side bar. */
  | 'page'
  /** Nothing to see: the assistant simply does it, for everybody. */
  | 'always';

export const SPOTS: Record<Spot, string> = {
  menu: 'In the plus menu beside the message box',
  answer: 'Below every answer',
  switch: 'A switch in Settings, Capabilities',
  page: 'A page of its own in the side bar',
  always: 'In every answer, without a button'
};

export const ICONS = [
  'sparkles',
  'book',
  'brain',
  'calendar',
  'check',
  'clock',
  'code',
  'flag',
  'globe',
  'heart',
  'image',
  'languages',
  'list',
  'mic',
  'music',
  'pen',
  'scale',
  'shield',
  'star',
  'users'
] as const;
export type FeatureIcon = (typeof ICONS)[number];

export interface AppFeature {
  id: string;
  labId: Id;
  name: string;
  /** What it does, as the engineer understood it. */
  what: string;
  spot: Spot;
  icon: FeatureIcon;
  /** Who builds it. */
  by: { id: Id; name: string; title: string };
  /** What it takes or breaks, in their words. */
  price: string;
  startedAt: Ms;
  dueAt: Ms;
  days: number;
  stage: 'building' | 'preview' | 'out' | 'dropped';
  /** The head has switched it on in their own app before anybody else has it. */
  early?: boolean;
  /** Waits for the word of the head after the last review. */
  held?: boolean;

  /* ------------ filled in when there is something to try ------------ */
  /** What the assistant is told while it is on. */
  behaviour?: string;
  /** For a button below answers: what it says to the assistant. */
  says?: string;
  /** For a page: the page itself. */
  html?: string;
  /** What the review found, and whether it was repaired. */
  bug?: string;
  repaired?: boolean;
  /** What was put right about it. */
  repair?: string;
  release?: string;
  help?: string;
  post?: string;

  outAt?: Ms;
  /** Its address in the release notes. */
  url?: string;
  /** Newest first. */
  log: { at: Ms; text: string }[];
}

export const features = createSlice('ailabs_features', () => ({
  byId: {} as Record<string, AppFeature>
}));

export const featureById = (id: string | undefined): AppFeature | undefined =>
  id ? features.get().byId[id] : undefined;
export const editFeature = (id: string, change: (feature: AppFeature) => void): void =>
  features.set((s) => {
    if (s.byId[id]) change(s.byId[id]);
  });
export const noteOn = (id: string, at: Ms, text: string): void =>
  editFeature(id, (one) => void (one.log = [{ at, text }, ...one.log].slice(0, 30)));

export const featuresOf = (labId: Id, all = features.get().byId): AppFeature[] =>
  Object.values(all)
    .filter((one) => one.labId === labId && one.stage !== 'dropped')
    .sort((a, b) => b.startedAt - a.startedAt);

const usable = (one: AppFeature): boolean => !!one.behaviour || !!one.html;
/** What the player meets in the app: what everybody has, and what only the head tries so far. */
export const inApp = (labId: Id, all = features.get().byId): AppFeature[] =>
  featuresOf(labId, all).filter(
    // What is being changed stays with the people who have it already.
    (one) =>
      usable(one) &&
      (one.stage === 'out' ||
        (one.stage !== 'dropped' && !!one.outAt) ||
        (one.stage === 'preview' && !!one.early))
  );
export const useInApp = (labId: Id): AppFeature[] => inApp(labId, features.use((s) => ({ all: s.byId })).all);

/** For the assistant: what its app can do beyond the usual, and what is switched on for this message. */
export function featureLines(labId: Id, on: string[], asked = ''): string[] {
  const list = inApp(labId);
  if (!list.length) return [];
  const active = list.filter(
    ({ id, spot, behaviour, says }) =>
      behaviour && (spot === 'always' || (spot === 'answer' ? says === asked : on.includes(id)))
  );
  return [
    `<new_in_this_app>\n${list
      .slice(0, 12)
      .map(({ name, what, spot }) => `${name} (${SPOTS[spot].toLowerCase()}): ${what}`)
      .join('\n')}\n</new_in_this_app>`,
    ...active.map(
      ({ name, behaviour, bug, repaired }) =>
        `<switched_on name="${name.replace(/"/g, "'")}">\n    ${behaviour}${bug && !repaired ? `\n    It went out with a fault that shows now and then: ${bug}` : ''}\n</switched_on>`
    )
  ];
}
