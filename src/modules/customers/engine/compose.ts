import { openApp } from '@/os/api';
import { mail } from '@/world/comms';
import type { CustomerFile } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';

/** Into the conversation there is, or a new mail to them. */
export function composeEmail(actor: Actor, { number }: CustomerFile): void {
  const last = mail
    .get()
    .items.filter((m) => m.actorId === actor.id && m.folder !== 'drafts')
    .sort((a, b) => b.at - a.at)[0];
  if (last) return openApp('gmail', `/thread/${encodeURIComponent(last.threadId)}`);
  const to = actor.handles.email ?? '';
  openApp(
    'gmail',
    `/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(`Customer ${number}`)}`
  );
}
