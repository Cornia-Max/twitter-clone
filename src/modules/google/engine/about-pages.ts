import { isAbout, tellTalk } from '@/world/buzz';
import { mail } from '@/world/comms';
import type { Unsubscribe } from '@/contracts/common';

/** Mails somebody wrote about a page. */
export const startPageTalk = (): Unsubscribe =>
  tellTalk('gmail', (subject) =>
    mail
      .get()
      .items.filter(
        ({ folder, actorId, subject: title, text, at }) =>
          folder === 'inbox' && !!actorId && isAbout(`${title} ${text.slice(0, 1500)}`, at, subject)
      )
      .map(({ id, threadId, from, subject: title, text, at, actorId }) => ({
        id,
        brand: 'gmail',
        where: 'Mail to you',
        who: from.name || from.email,
        actorId,
        text: `${title}: ${text.replace(/\s+/g, ' ').slice(0, 280)}`,
        at,
        open: { app: 'gmail', path: `/thread/${threadId}` }
      }))
  );
