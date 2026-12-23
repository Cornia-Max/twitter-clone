import type { ComponentType } from 'react';
import type { Id } from '@/contracts/common';

/**
 * Doors other parts of the world add to the console of a company, for whoever runs it: an AI lab has unreleased models
 * and a chat app, and both have pages of their own. The console only shows the way there.
 */
export interface ConsoleDoor {
  id: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  /** Doors with the same group as one of the console's own pages stand with those. */
  group: string;
  open: () => void;
  /** Stands large on the first page of the console, with this line under it. */
  first?: string;
}

const offers = new Map<string, (companyId: Id) => ConsoleDoor[]>();

/** Called once at the start of a module. The answer may change with time, so nothing of it is kept. */
export const offerDoors = (moduleId: string, doorsOf: (companyId: Id) => ConsoleDoor[]): void =>
  void offers.set(moduleId, doorsOf);

export const doorsOf = (companyId: Id): ConsoleDoor[] =>
  [...offers.values()].flatMap((offer) => offer(companyId));

/** Something else the public sees of a company, besides its website, that a sentence can change: words in its app. */
export interface FrontPart {
  id: string;
  /** For whoever sorts what was said: 'the greeting on the first screen of the Claude app'. */
  what: string;
  /** For the person: 'Greeting in the app'. */
  label: string;
  /** What stands there now. */
  now: string;
  /** What the new words have to be like: 'at most 8 words'. */
  rule: string;
  /** Puts it there, for everybody, at once. Gives back what to tell the person when that is not the text itself. */
  put: (text: string) => string | void;
}

const fronts = new Map<string, (companyId: Id) => FrontPart[]>();
export const offerFront = (moduleId: string, partsOf: (companyId: Id) => FrontPart[]): void =>
  void fronts.set(moduleId, partsOf);
export const frontParts = (companyId: Id): FrontPart[] =>
  [...fronts.values()].flatMap((offer) => offer(companyId));
