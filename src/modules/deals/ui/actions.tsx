import { clock } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { vfs } from '@/kernel/vfs';
import { changeEnvelope } from '../engine/envelopes';
import { discardDraft, readDocument, remindThem, saveDraft, saveTemplate } from '../engine/outgoing';
import { downloadPdf } from './files';
import type { MenuEntry } from '@/ui/menu';
import type { Row } from './rows';

export type Go = (to: string) => void;

/** Lets the player pick a document from the phone and opens it as a new envelope. */
export async function startFromFile(go: Go): Promise<void> {
  const file = await pickFile({ accept: '.docx,.txt,.md,.html', title: 'Add a Document' });
  if (!file) return;
  try {
    const data = await vfs.read(file.volume, file.path);
    if (!data) throw new Error('The file could not be opened.');
    const text = await readDocument({ name: file.name, data });
    if (!text) throw new Error('This document is empty.');
    const name = file.name.replace(/\.[^.]+$/, '');
    go(`/send/${saveDraft({ name, text, subject: name })}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : 'The file could not be opened.');
  }
}

export const startBlank = (go: Go): void => go(`/send/${saveDraft({})}`);

/** What the button at the end of a row does. */
export function mainAction(row: Row, go: Go): { label: string; run: () => void; violet?: boolean } {
  const { status, id, agreement } = row;
  if (status === 'draft') return { label: 'Continue', run: () => go(`/send/${id}`) };
  if (status === 'sign') return { label: 'Sign', run: () => go(`/sign/${id}`), violet: true };
  if (status === 'waiting')
    return {
      label: 'Resend',
      run: () => {
        remindThem(id);
        toast(`Reminder sent to ${agreement?.counterpartyName}`);
      }
    };
  if (status === 'completed' && agreement)
    return { label: 'Download', run: () => void downloadPdf(agreement) };
  return { label: 'View', run: () => go(`/sign/${id}`) };
}

export function moreActions(row: Row, go: Go): MenuEntry[] {
  const { id, agreement, draft, deleted, status } = row;
  if (draft)
    return [
      { label: 'Continue', onSelect: () => go(`/send/${id}`) },
      { label: 'Delete', danger: true, onSelect: () => discardDraft(id) }
    ];
  if (!agreement) return [];
  const { counterpartyEmail, title, text } = agreement;
  return [
    { label: 'Details', onSelect: () => go(`/agreements/${id}`) },
    { label: 'View Document', onSelect: () => go(`/sign/${id}`) },
    { label: 'Download', onSelect: () => void downloadPdf(agreement) },
    !!counterpartyEmail && {
      label: 'Write Email',
      onSelect: () =>
        openApp(
          'gmail',
          `/compose?to=${encodeURIComponent(counterpartyEmail)}&subject=${encodeURIComponent(title)}`
        )
    },
    {
      label: 'Copy',
      onSelect: () =>
        go(
          `/send/${saveDraft({
            name: title,
            subject: title,
            text,
            to: { name: agreement.counterpartyName, email: counterpartyEmail ?? '' }
          })}`
        )
    },
    {
      label: 'Save as Template',
      onSelect: () => {
        saveTemplate(title, text);
        toast('Template saved');
      }
    },
    'divider',
    deleted
      ? { label: 'Restore', onSelect: () => changeEnvelope(id, { deleted: false }) }
      : {
          label: 'Delete',
          danger: true,
          disabled: status === 'sign',
          onSelect: () => changeEnvelope(id, { deleted: true })
        }
  ];
}

export const greeting = (): string => {
  const hour = new Date(clock.now()).getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
};
