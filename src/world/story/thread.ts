import { mail } from '../comms';
import { wordsIn } from '../papers/read';
import type { Id } from '@/contracts/common';
import type { Shown } from './check';

/** Everything the player has shown in one talk by mail, as text. */
export async function filesOfThread(threadId: Id): Promise<Shown[]> {
  const files = mail
    .get()
    .items.filter((one) => one.threadId === threadId)
    .flatMap(({ attachments }) => attachments ?? [])
    .slice(0, 5);
  const read = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      url: file.url,
      text: (await wordsIn(file).catch(() => '')).slice(0, 2500)
    }))
  );
  return read.filter(({ text }) => text);
}
