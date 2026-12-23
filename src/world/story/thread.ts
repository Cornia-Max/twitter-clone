import { mail } from '../comms';
import { wordsIn } from '../papers/read';
import type { Id } from '@/contracts/common';

/** Everything the player has shown in one talk by mail, as text. */
export async function filesOfThread(threadId: Id): Promise<string> {
  const files = mail
    .get()
    .items.filter((one) => one.threadId === threadId)
    .flatMap(({ attachments }) => attachments ?? [])
    .slice(0, 5);
  const texts = await Promise.all(files.map((file) => wordsIn(file).catch(() => '')));
  return texts
    .map((text) => text.slice(0, 2500))
    .filter(Boolean)
    .join('\n\n');
}
