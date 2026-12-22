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
}

const offers = new Map<string, (companyId: Id) => ConsoleDoor[]>();

/** Called once at the start of a module. The answer may change with time, so nothing of it is kept. */
export const offerDoors = (moduleId: string, doorsOf: (companyId: Id) => ConsoleDoor[]): void =>
  void offers.set(moduleId, doorsOf);

export const doorsOf = (companyId: Id): ConsoleDoor[] =>
  [...offers.values()].flatMap((offer) => offer(companyId));
