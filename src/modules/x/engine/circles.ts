import type { Id } from '@/contracts/common';

/** Who reads a community. Filled by src/modules/x/more, which owns communities. */
export interface Circle {
  /** Members known by name. */
  ids: Id[];
  /** All of them. */
  size: number;
  name: string;
  /** Whether the account in use is one of them. */
  joined: boolean;
}
let source: (communityId: Id) => Circle | undefined = () => undefined;

export const setCircles = (next: typeof source): void => void (source = next);
export const circleOf = (communityId: Id | undefined): Circle | undefined =>
  communityId ? source(communityId) : undefined;
