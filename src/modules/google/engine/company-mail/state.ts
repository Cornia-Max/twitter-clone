import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { Email } from '@/contracts/comms';

/** An account that is no longer there, for Google's page about it. */
export interface Closed {
  companyId: Id;
  organisation: string;
  email: string;
  at: Ms;
  /** The player has read that page. */
  seen?: boolean;
}

export interface Box {
  since: Ms;
  /** IT's letter with the first password is on its way or there. */
  told?: Ms;
  /** What was waiting there on the first evening has been written. */
  filled?: Ms;
  /** What came in from outside was written last. */
  post?: Ms;
}

/** The mailboxes companies gave whoever runs them. The mail itself lies with all other mail. */
export const boxes = createSlice('company_mail', () => ({
  byId: {} as Record<Id, Box>,
  closed: [] as Closed[],
  /** Whoever left can come back within a day: until then the administrator can restore what was in there. */
  kept: {} as Record<Id, { at: Ms; box: Box; items: Email[] }>
}));

export const editBox = (companyId: Id, recipe: (box: Box) => void): void =>
  boxes.set((s) => {
    if (s.byId[companyId]) recipe(s.byId[companyId]);
  });

export const closedAt = (email: string): Closed | undefined =>
  boxes.get().closed.find((one) => one.email === email.trim().toLowerCase());
