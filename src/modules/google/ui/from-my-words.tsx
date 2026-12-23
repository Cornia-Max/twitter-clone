import { useState } from 'react';
import cn from 'clsx';
import { FileText } from 'lucide-react';
import { BrainError } from '@/brain';
import { Spinner } from '@/ui/spinner';
import { ownWords, standing, writeFromMine } from '../engine/own-words';
import { HOVER, LINE, QUIET, snack } from './shared';
import type { Id } from '@/contracts/common';

/** Under the files of a draft whose text was changed after a document had been written for it. */
export function FromMyWords({
  draftId,
  text,
  flush
}: {
  draftId: Id;
  text: string;
  /** Saves what is in the editor now. */
  flush: () => void;
}): React.JSX.Element | null {
  const { entry } = ownWords.use((s) => ({ entry: s.byDraft[draftId] }));
  const [busy, setBusy] = useState(false);
  if (!entry || !(entry.out || standing(draftId, text) !== 'right')) return null;
  const name = entry.files.map(({ title }) => title).join(', ');
  const write = (): void => {
    flush();
    setBusy(true);
    void writeFromMine(draftId)
      .then((problem) => problem && snack(problem))
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
        snack(error.message);
      })
      .finally(() => setBusy(false));
  };
  return (
    <div className={cn('mb-3 rounded-lg border px-3 py-2.5 text-[14px] leading-5', LINE)}>
      <p className={QUIET}>
        {entry.out
          ? `${name} was written for the other text, so it is not attached any more.`
          : `You have changed the text. ${name} still says what the first one said.`}
      </p>
      <button
        type='button'
        disabled={busy || !text.trim()}
        onClick={write}
        className={cn(
          '-ml-2 mt-1 flex h-10 items-center gap-2 rounded-full px-3 font-medium text-[#0b57d0] disabled:opacity-60 dark:text-[#a8c7fa]',
          HOVER
        )}
      >
        {busy ? <Spinner size={16} /> : <FileText size={16} aria-hidden />}
        {busy ? 'Writing it' : 'Write it from my text'}
      </button>
    </div>
  );
}
