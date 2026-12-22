import { openApp } from '@/os/api';
import { mail } from '@/world/comms';
import type { CustomerFile } from '@/contracts/account-desk';

/** Into the conversation there is, or a new mail. */
export function mailTo({ actorId, number }: CustomerFile): void {
  const last = mail
    .get()
    .items.filter((m) => m.actorId === actorId && m.brand !== 'docusign' && m.folder !== 'drafts')
    .sort((a, b) => b.at - a.at)[0];
  openApp(
    'gmail',
    last
      ? `/thread/${encodeURIComponent(last.threadId)}`
      : `/compose?to=${encodeURIComponent('support@spheron.ai')}&subject=${encodeURIComponent(`Customer ${number}`)}`
  );
}
