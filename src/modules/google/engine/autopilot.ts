import { clock } from '@/kernel/clock';
import { addUndo } from '@/world/autopilot';
import { cancelSend, getMail } from './compose';
import type { Unsubscribe } from '@/contracts/common';

/** A mail can be taken back for as long as Gmail itself would let one: until it leaves. */
export const startAutopilotMail = (): Unsubscribe =>
  addUndo('mail', (id) => (getMail(id)?.sendAt ?? 0) > clock.now(), cancelSend);
