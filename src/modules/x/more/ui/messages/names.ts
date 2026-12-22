import type { Provenance } from '@/contracts/common';
import type { ConversationView, StoredAccount, StoredMessage } from '../../../engine';

export const titleOf = ({ conversation, others }: ConversationView): string =>
  conversation.name || others.map(({ name }) => name).join(', ') || 'You';
export const isGroup = ({ conversation }: ConversationView): boolean => conversation.memberIds.length > 2;

/** What somebody writes here is never their own when they are real: the profile is mirrored, the words are not. */
export const spokenFor = ({ provenance }: StoredAccount): Provenance =>
  provenance === 'mirrored' ? 'simulated' : provenance;

/** The line under a name in the list. */
export function previewOf(message: StoredMessage | undefined, meId: string, others: StoredAccount[]): string {
  if (!message) return '';
  const who =
    message.fromId === meId
      ? 'You: '
      : others.length > 1
        ? `${others.find(({ id }) => id === message.fromId)?.name.split(' ')[0] ?? ''}: `
        : '';
  if (message.text) return who + message.text.replace(/\s+/g, ' ');
  const [item] = message.media ?? [];
  if (item) return `${who}sent a ${item.kind === 'gif' ? 'GIF' : item.kind === 'video' ? 'video' : 'photo'}`;
  return `${who}shared a post`;
}
