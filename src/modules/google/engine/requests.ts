import { brainAvailable } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { mail } from '@/world/comms';
import { roleInMail, roles } from '@/world/inname';
import { outgrown, readRequest, requests } from '@/world/papers';
import { domainOf } from './addresses';
import { splitText } from './quote';
import { describeAttachments } from './correspondence';
import { isAutomatic } from './receive';
import type { Email } from '@/contracts/comms';
import type { Asked, Message } from '@/world/papers';

/** What a mail asks for, so that one tap can answer it. See `@/world/papers/requests`. */

const mine = (item: Email): boolean => item.provenance === 'player';

/**
 * Only the newest word of the other side, and only when a person or an office wrote it. Free to ask: whether anything is
 * wanted at all is for whoever reads it to say.
 */
export function worthReading(item: Email): boolean {
  if (mine(item) || isAutomatic(item) || ['spam', 'trash', 'drafts'].includes(item.folder)) return false;
  if (clock.now() - item.at > 90 * DAY || splitText(item.text).body.trim().length < 25) return false;
  // The own people of a company the player runs have its papers.
  const domain = domainOf(item.from.email);
  if (roles().some((role) => role.domain === domain)) return false;
  return !mail
    .get()
    .items.some(
      (m) =>
        m.threadId === item.threadId &&
        m.at > item.at &&
        m.folder !== 'drafts' &&
        !m.draftOf &&
        (mine(m) || !isAutomatic(m))
    );
}

export async function messageOf(item: Email): Promise<Message> {
  const thread = mail
    .get()
    .items.filter((m) => m.threadId === item.threadId && m.at < item.at && m.folder !== 'drafts')
    .sort((a, b) => a.at - b.at);
  return {
    id: item.id,
    app: 'gmail',
    path: `/thread/${item.threadId}`,
    from: { name: item.from.name, address: item.from.email },
    actorId: item.actorId,
    subject: item.subject,
    text: splitText(item.text).body,
    before: thread.slice(-6).map((m) => ({
      mine: mine(m),
      text: splitText(m.text).body,
      files: m.attachments?.map(({ name }) => name)
    })),
    companyId: roleInMail(item)?.companyId,
    attached: item.attachments?.length ? await describeAttachments(item) : undefined
  };
}

/** Reads the mail for this, once. Undefined while Claude has no time; then the next look at the mail tries again. */
export async function readMail(item: Email): Promise<Asked | undefined> {
  const kept = requests.get().byId[item.id];
  if (kept && !outgrown(kept)) return kept;
  if (!worthReading(item) || !brainAvailable('live')) return undefined;
  return readRequest(await messageOf(item));
}
