import { createSlice } from '@/kernel/slice';
import { quoted } from '@/brain/quote';
import { makePaper } from '@/world/papers';
import { attach, getMail, saveDraft } from './compose';
import type { Id } from '@/contracts/common';
import type { EmailAttachment } from '@/contracts/comms';

/*
 * Gmail fills out a reply by itself, with the documents that were asked for. When the player then writes something else,
 * a document that was written for the first text says something else than their mail. Papers of the cabinet and files the
 * player attached are true whatever the mail says, and stay.
 */

interface Written {
  /** The text the documents were written for. */
  said: string;
  /** By the name of the file. */
  files: { name: string; title: string }[];
  companyId: Id;
  recipient: string;
  /** Taken out, because nothing is left of that text. */
  out?: true;
}

export const ownWords = createSlice('gmail_own_words', () => ({ byDraft: {} as Record<Id, Written> }), {
  compact: ({ byDraft }) => ({ byDraft: Object.fromEntries(Object.entries(byDraft).slice(-40)) })
});

/** Called when a reply was filled out: which of its documents were written for just this text. */
export function writtenFor(
  draftId: Id,
  text: string,
  made: { name: string; written?: string }[],
  { companyId, recipient }: { companyId?: Id; recipient: string }
): void {
  const files = made.flatMap(({ name, written }) => (written ? [{ name, title: written }] : []));
  if (files.length && companyId)
    ownWords.set((s) => void (s.byDraft[draftId] = { said: text, files, companyId, recipient }));
}

const wordsIn = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'.,:%$-]*/gu) ?? [];
/** How much of a text is still there, 0..1, and whether a number or date in it is another one now. */
function keptOf(before: string, now: string): { share: number; figures: boolean } {
  const [old, there] = [wordsIn(before), new Set(wordsIn(now))];
  const said = new Set(old);
  return {
    share: old.length ? old.filter((word) => there.has(word)).length / old.length : 1,
    figures: [...there].some((word) => /\d/.test(word) && !said.has(word))
  };
}

/** How the documents stand to what is written now: still right, perhaps not any more, or about something else. */
export function standing(draftId: Id, text: string): 'right' | 'changed' | 'other' {
  const entry = ownWords.get().byDraft[draftId];
  if (!entry) return 'right';
  const { share, figures } = keptOf(entry.said, text);
  return share < 0.4 ? 'other' : share < 0.85 || figures ? 'changed' : 'right';
}

/** After every change of the text: nobody sends a schedule that says something else than the mail above it. */
export function keepInLine(draftId: Id): void {
  const entry = ownWords.get().byDraft[draftId];
  const draft = getMail(draftId);
  if (!entry || entry.out || !draft || standing(draftId, draft.text) !== 'other') return;
  const names = entry.files.map(({ name }) => name);
  const left = (draft.attachments ?? []).filter(({ name }) => !names.includes(name));
  if (left.length === (draft.attachments ?? []).length) return;
  saveDraft(draftId, { attachments: left });
  ownWords.set((s) => void (s.byDraft[draftId].out = true));
}

/** Writes the documents anew, from what the player has written. Gives what went wrong, if anything did. */
export async function writeFromMine(draftId: Id): Promise<string | undefined> {
  const entry = ownWords.get().byDraft[draftId];
  const text = getMail(draftId)?.text.trim();
  if (!entry || !text) return undefined;
  const fresh: EmailAttachment[] = [];
  for (const { title } of entry.files) {
    const paper = await makePaper(entry.companyId, {
      kind: 'other',
      title,
      brief: `It goes along with this mail and says exactly what the mail says. Every date, number, name and promise is the one that stands there. What the mail leaves open is left out of the document.\n${quoted(text.slice(0, 5000))}`,
      recipient: entry.recipient,
      mustWrite: true
    });
    const { attachments, problem } = await attach([
      { url: paper.url, name: `${paper.title}.pdf`, mime: 'application/pdf' }
    ]);
    if (problem) return problem;
    fresh.push(...attachments);
  }
  const names = entry.files.map(({ name }) => name);
  const others = (getMail(draftId)?.attachments ?? []).filter(({ name }) => !names.includes(name));
  saveDraft(draftId, { attachments: [...others, ...fresh] });
  const files = fresh.map(({ name }, i) => ({ name, title: entry.files[i].title }));
  ownWords.set((s) => void (s.byDraft[draftId] = { ...entry, said: text, files, out: undefined }));
  return undefined;
}
