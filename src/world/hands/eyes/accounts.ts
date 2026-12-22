import { tryService } from '@/kernel/services';
import type { Actor } from '@/contracts/actors';
import type { XAccount } from '@/contracts/social';

/** The X account somebody uses, as X itself knows it. */
export function xAccountOf({ id, handles }: Pick<Actor, 'id' | 'handles'>): XAccount | undefined {
  const social = tryService('social');
  return handles.x ? social?.account(handles.x) : social?.account(id);
}
