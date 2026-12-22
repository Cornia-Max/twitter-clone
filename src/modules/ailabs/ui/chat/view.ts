import { createSlice } from '@/kernel/slice';
import { partsOf } from '../../engine/chat/parse';
import { branch, live } from '../../engine/chat/store';
import type { Id } from '@/contracts/common';
import type { Artifact } from '../../engine/chat/parse';
import type { Chat } from '../../engine/chat/store';

/** The document that stands open next to a chat. Without a version it follows the newest. */
export const view = createSlice(
  'ailabs_view',
  () => ({ open: null as { chatId: Id; artifactId: string; version?: number } | null, wide: false }),
  { persist: false }
);
export const openArtifact = (chatId: Id, artifactId: string, version?: number): void =>
  view.set((s) => void (s.open = { chatId, artifactId, version }));
export const closeArtifact = (): void =>
  view.set((s) => {
    s.open = null;
    s.wide = false;
  });

export interface Work {
  id: string;
  chatId: Id;
  versions: { messageId: Id; artifact: Artifact }[];
}
/** Every document made in the branch on screen. The same id again is a new version of it. */
export function worksOf(chat: Chat, writing?: { messageId: Id; text: string }): Work[] {
  const works = new Map<string, Work>();
  const read = (messageId: Id, text: string): void => {
    for (const part of partsOf(text)) {
      if (part.type !== 'artifact') continue;
      const { artifact } = part;
      const work = works.get(artifact.id) ?? { id: artifact.id, chatId: chat.id, versions: [] };
      work.versions.push({ messageId, artifact });
      works.set(artifact.id, work);
    }
  };
  for (const { id, role, text } of branch(chat)) if (role === 'assistant') read(id, text);
  if (writing) read(writing.messageId, writing.text);
  return [...works.values()];
}

export function useWorks(chat: Chat | undefined): Work[] {
  const writing = live.use((s) => (chat ? s.byChat[chat.id] : undefined));
  return chat ? worksOf(chat, writing) : [];
}
