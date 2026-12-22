import type { Actor, ConverseRequest, PlannedAction } from '@/contracts/actors';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Lane } from '@/brain';

/** What somebody did in the customer's account before they answer, and what they may therefore say. */
export interface DeskWork {
  /** For the prompt of the answer. */
  block: string;
  /** Out of the abilities of the caller, who carries them out when the answer arrives. */
  actions: PlannedAction[];
  /** Abilities and powers the answer may not use a second time. */
  taken: (id: string) => boolean;
  /** It is a matter of the customer relation, and somebody has to answer. */
  engaged: boolean;
  /** Puts it into effect, together with the answer. */
  settle: (delayMs: Ms) => void;
}

type Work = (actor: Actor, request: ConverseRequest, lane: Lane) => Promise<DeskWork | undefined>;
let work: Work | undefined;

/** `src/world/account-desk` works in the account before anybody there answers. */
export function workWith(does: Work): Unsubscribe {
  work = does;
  return () => {
    if (work === does) work = undefined;
  };
}
export const deskWork: Work = async (actor, request, lane) => work?.(actor, request, lane);
