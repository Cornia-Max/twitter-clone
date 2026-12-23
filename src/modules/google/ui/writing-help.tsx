import { useEffect, useState } from 'react';
import cn from 'clsx';
import { AnswerChips, HelperPanel, Mark } from '@/ui/helper';
import { helper } from '@/world/helper';
import { requests } from '@/world/papers/requests';
import { draftFor } from '../engine/autofill';
import { attachedPapers, papersDue, setPapers } from '../engine/helper';
import { createDraft, getMail, saveDraft } from '../engine/compose';
import { cleanHtml, htmlToText, textToHtml } from '../engine/quote';
import { HOVER, LINE, snack } from './shared';
import type { Id } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { Email } from '@/contracts/comms';

const BLUE = '[--ai:#0b57d0] [--ai-on:#fff] dark:[--ai:#a8c7fa] dark:[--ai-on:#062e6f]';

/** The words of a draft without the signature under them, and the signature. */
function parts(html: string): { text: string; signature: string } {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const signature = body.querySelector('.gmail_signature');
  const kept = signature?.outerHTML ?? '';
  signature?.remove();
  return { text: htmlToText(body.innerHTML).trim(), signature: kept };
}
const written = (text: string, html = ''): string => {
  const { signature } = parts(html);
  return cleanHtml(`${textToHtml(text)}${signature && `<div><br></div>${signature}`}`);
};

const attachOnly = async (draftId: Id, papers: string[]): Promise<void> => {
  const problem = await setPapers(draftId, papers);
  if (problem) snack(problem);
};

/** The draft that opens with the panel, because the player tapped "Own words" in the conversation. */
let wanted: Id | undefined;

/** "Help me write" under the text, and the panel it opens. */
export function WritingHelp({
  draft,
  save,
  replace
}: {
  draft: Email;
  /** Saves what is in the editor now. */
  save: () => void;
  /** Puts something else into the editor and saves it. */
  replace: (change: (html: string) => string) => void;
}): React.JSX.Element | null {
  const on = helper.use((s) => s.on);
  const [open, setOpen] = useState(() => wanted === draft.id);
  const due = papersDue.use((s) => s.byDraft[draft.id]);
  useEffect(() => {
    if (wanted === draft.id) wanted = undefined;
  }, [draft.id]);
  if (!on || draft.draftOf?.kind === 'forward') return null;
  const talk = draft.draftOf ? draft.threadId : `draft:${draft.id}`;
  if (!open)
    return (
      <div className='shrink-0 px-4 pb-2'>
        <button
          type='button'
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            save();
            setOpen(true);
          }}
          className={cn(
            'flex h-9 items-center gap-2 rounded-full border px-3.5 text-[14px] font-medium text-[#0b57d0] dark:text-[#a8c7fa]',
            LINE,
            HOVER
          )}
        >
          <Mark size={17} /> Help me write
        </button>
      </div>
    );
  return (
    <div className={cn('max-h-[60%] shrink-0 overflow-y-auto border-t px-4 pt-3 pb-3', LINE)}>
      <HelperPanel
        app='gmail'
        talk={talk}
        version={draft.to[0]?.email}
        tone={BLUE}
        focus
        text={parts(draft.html ?? '').text}
        papers={due ?? attachedPapers(draft)}
        write={(text, papers) => {
          replace((html) => written(text, html));
          void attachOnly(draft.id, papers);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

/** Three answers above the reply button. A tap puts one into a reply that only has to be sent. */
export function ReplyChips({
  threadId,
  mailId,
  account,
  open
}: {
  threadId: Id;
  mailId: Id;
  account: SimAccount;
  open: (draftId: Id) => void;
}): React.JSX.Element {
  const { warned } = requests.use((s) => ({ warned: !!s.byId[mailId]?.warning }));
  const reply = (text?: string): Id | undefined => {
    const begun = draftFor(mailId)?.id;
    const id = begun ?? createDraft({ answers: { mailId, kind: 'reply' }, text }, account)?.id;
    if (begun && text) saveDraft(begun, { html: written(text, getMail(begun)?.html) });
    return id;
  };
  return (
    <AnswerChips
      app='gmail'
      roomy
      warned={warned}
      talk={threadId}
      version={mailId}
      tone={BLUE}
      text=''
      className='mt-3 mb-4 px-4 @3xl:pl-[72px]'
      write={(text, papers) => {
        const id = reply(text);
        if (!id) return;
        void attachOnly(id, papers);
        open(id);
      }}
      onWish={() => {
        const id = reply();
        if (!id) return;
        wanted = id;
        open(id);
      }}
    />
  );
}
