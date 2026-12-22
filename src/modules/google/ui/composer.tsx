import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Baseline,
  Bold,
  CalendarClock,
  ChevronDown,
  Ellipsis,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Paperclip,
  Quote,
  RemoveFormatting,
  SmilePlus,
  Strikethrough,
  Trash2,
  Underline,
  X,
  WalletMinimal
} from 'lucide-react';
import { clock } from '@/kernel/clock';
import { isOnline, openApp } from '@/os/api';
import { bytes } from '@/ui/format';
import { EmojiPicker } from '@/ui/emoji-picker';
import { filesFromDrop, importToPhone, pickFiles } from '@/ui/file-picker';
import { Menu } from '@/ui/menu';
import { openShareWallet, realNumberIn } from '@/ui/pay';
import { Spinner } from '@/ui/spinner';
import { getDraftAccount, useDraft } from './use-draft';
import {
  attach,
  cancelSend,
  discardDraft,
  getMail,
  isEmptyDraft,
  saveDraft,
  send,
  sendersOf
} from '../engine/compose';
import { cleanHtml, escapeHtml, forwardHtml, quoteHtml } from '../engine/quote';
import { prefsOf } from '../engine/state';
import { Ask, TimeDialog } from './dialogs';
import { FileBadge, Html } from './mail-body';
import { Recipients } from './recipients';
import {
  spokenDate,
  HOVER,
  IconButton,
  INK,
  isOnScreen,
  LINE,
  LINK,
  MENU,
  MENU_ITEM,
  Pill,
  QUIET,
  snack
} from './shared';
import type { Ref } from 'react';
import type { Id, Ms } from '@/contracts/common';

export interface ComposerHandle {
  send: () => void;
  attach: () => void;
  shareWallet: () => void;
  schedule: () => void;
  discard: () => void;
  /** Writes what is still in the editor into the draft; an empty one is thrown away. */
  leave: () => void;
}

interface Props {
  draftId: Id;
  variant: 'page' | 'window' | 'inline';
  /** The draft was sent, discarded or closed. */
  onClose: () => void;
  /** After "Undo": open the draft again. */
  reopen: (id: Id) => void;
  view: (threadId: Id) => void;
  ref?: Ref<ComposerHandle>;
}

const COLOURS = ['#000000', '#5f6368', '#b3261e', '#e8710a', '#188038', '#1a73e8', '#7c4dff', '#a50e5a'];
const PROMISES_FILE = /\b(attached|attachment|enclosed|see attach|i('ve| have) attached|anbei|im anhang)\b/i;

type Alert = { kind: 'error'; text: string } | { kind: 'empty' | 'forgot'; at?: Ms } | null;

/** One draft being written. The parent draws the frame: a page on the phone, a window or a card in a wide layout. */
export function Composer({ draftId, variant, onClose, reopen, view, ref }: Props): React.JSX.Element | null {
  const draft = useDraft(draftId);
  const editor = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const range = useRef<Range | null>(null);
  const [cc, setCc] = useState(!!draft?.cc?.length);
  const [bcc, setBcc] = useState(!!draft?.bcc?.length);
  const [alert, setAlert] = useState<Alert>(null);
  const [scheduling, setScheduling] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [quoted, setQuoted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [blank, setBlank] = useState(!draft?.text.trim());

  const flush = useCallback(
    (element: HTMLElement | null = editor.current) => {
      clearTimeout(timer.current);
      if (!element) return;
      const html = cleanHtml(element.innerHTML);
      if (html !== getMail(draftId)?.html) saveDraft(draftId, { html });
    },
    [draftId]
  );

  useEffect(() => {
    const element = editor.current;
    if (!element) return;
    element.innerHTML = cleanHtml(getMail(draftId)?.html ?? '');
    if (getMail(draftId)?.to.length) {
      element.focus({ preventScroll: true });
      getSelection()?.collapse(element, 0);
    }
    return () => flush(element);
  }, [draftId, flush]);

  const change = (): void => {
    setBlank(!editor.current?.textContent?.trim() && !editor.current?.querySelector('img,li'));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 500);
  };
  const format = (command: string, value?: string): void => {
    editor.current?.focus();
    document.execCommand(command, false, value);
    change();
  };

  const addFiles = async (files: { url: string; name?: string; mime?: string }[]): Promise<void> => {
    if (!files.length) return;
    setAttaching(true);
    const before = getMail(draftId)?.attachments ?? [];
    const { attachments, problem } = await attach(
      files,
      before.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0)
    );
    setAttaching(false);
    if (attachments.length)
      saveDraft(draftId, { attachments: [...(getMail(draftId)?.attachments ?? []), ...attachments] });
    if (problem) setAlert({ kind: 'error', text: problem });
  };

  const deliver = (at?: Ms): void => {
    const result = send(draftId, { at });
    if (!result.ok) return setAlert({ kind: 'error', text: result.error });
    onClose();
    const undo = {
      label: 'Undo',
      run: () => {
        if (!cancelSend(draftId)) return snack('Your message has already been sent.');
        if (!isOnScreen()) return openApp('gmail', `/compose?draft=${draftId}`);
        snack('Sending undone.');
        reopen(draftId);
      }
    };
    if (at) return snack(`Send scheduled for ${spokenDate(at, clock.now())}`, [undo]);
    const account = getMail(draftId)?.accountId;
    const showSent = {
      label: 'View',
      run: () => {
        const sent = getMail(draftId);
        if (sent) view(sent.threadId);
      }
    };
    snack(
      isOnline() ? 'Message sent' : 'No connection. Your message will be sent when you\u2019re back online.',
      [undo, showSent],
      prefsOf(account).undoSeconds * 1000
    );
  };
  const trySend = (at?: Ms): void => {
    // A half-typed recipient becomes a chip when its field loses the focus.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setTimeout(() => {
      flush();
      const now = getMail(draftId);
      if (!now) return;
      const real = realNumberIn(now.text);
      if (real) return setAlert({ kind: 'error', text: real });
      const hasPeople = now.to.length || now.cc?.length || now.bcc?.length;
      if (hasPeople && !now.subject.trim() && !now.text.trim() && !now.attachments?.length)
        return setAlert({ kind: 'empty', at });
      if (hasPeople && !now.attachments?.length && PROMISES_FILE.test(now.text))
        return setAlert({ kind: 'forgot', at });
      deliver(at);
    }, 0);
  };
  const discard = (): void => {
    clearTimeout(timer.current);
    const gone = getMail(draftId);
    discardDraft(draftId);
    onClose();
    if (gone && !isEmptyDraft(gone)) snack('Draft discarded');
  };

  const shareWallet = (): void =>
    void openShareWallet({ audience: 'Whoever gets this mail will see it' }).then((url) => {
      if (!url) return;
      restore();
      // Right behind a word it would be read as part of it.
      format('insertText', /\S$/.test(getMail(draftId)?.text ?? '') ? ` ${url}` : url);
    });

  useImperativeHandle(ref, () => ({
    send: () => trySend(),
    attach: () => void pickFiles({ multiple: true, title: 'Attach files' }).then(addFiles),
    shareWallet,
    schedule: () => setScheduling(true),
    discard,
    leave: () => {
      flush();
      const now = getMail(draftId);
      if (now?.folder !== 'drafts') return;
      if (isEmptyDraft(now)) discardDraft(draftId);
      else if (variant !== 'inline')
        snack('Message saved as draft', [{ label: 'Discard', run: () => discardDraft(draftId) }]);
    }
  }));

  if (!draft || draft.folder !== 'drafts') return null;
  const original = draft.draftOf && getMail(draft.draftOf.mailId);
  const account = getDraftAccount(draft);
  const senders = account ? sendersOf(account) : [];
  const page = variant === 'page';
  const line = cn('border-b', LINE);
  const tool = (label: string, Icon: typeof Bold, run: () => void): React.JSX.Element => (
    <IconButton
      key={label}
      label={label}
      size={34}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      <Icon size={17} />
    </IconButton>
  );
  const toolbar = (
    <div
      className='no-scrollbar flex shrink-0 items-center overflow-x-auto'
      role='toolbar'
      aria-label='Formatting'
    >
      {tool('Bold', Bold, () => format('bold'))}
      {tool('Italic', Italic, () => format('italic'))}
      {tool('Underline', Underline, () => format('underline'))}
      {tool('Strikethrough', Strikethrough, () => format('strikeThrough'))}
      <span onMouseDown={(event) => event.preventDefault()} className='contents'>
        <Menu
          label='Text color'
          align='start'
          side='top'
          className={cn(MENU, 'min-w-0! p-2!')}
          trigger={
            <IconButton label='Text color' size={34}>
              <Baseline size={17} />
            </IconButton>
          }
        >
          {(close) => (
            <div className='grid grid-cols-4 gap-1.5'>
              {COLOURS.map((colour) => (
                <button
                  key={colour}
                  type='button'
                  role='menuitem'
                  aria-label={colour}
                  className='h-6 w-6 rounded-full border border-black/20'
                  style={{ background: colour }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    close();
                    restore();
                    format('foreColor', colour);
                  }}
                />
              ))}
            </div>
          )}
        </Menu>
      </span>
      {tool('Bulleted list', List, () => format('insertUnorderedList'))}
      {tool('Numbered list', ListOrdered, () => format('insertOrderedList'))}
      {tool('Indent', IndentIncrease, () => format('indent'))}
      {tool('Quote', Quote, () => format('formatBlock', 'blockquote'))}
      {tool('Insert link', Link2, () => {
        remember();
        setLinking('');
      })}
      {tool('Remove formatting', RemoveFormatting, () => format('removeFormat'))}
    </div>
  );
  function remember(): void {
    const selection = getSelection();
    if (selection?.rangeCount && editor.current?.contains(selection.anchorNode))
      range.current = selection.getRangeAt(0).cloneRange();
  }
  function restore(): void {
    editor.current?.focus();
    if (!range.current) return;
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range.current);
  }

  return (
    <div
      className={cn('relative flex min-h-0 flex-1 flex-col', INK)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node) && setDragging(false)
      }
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(false);
        void filesFromDrop(event.dataTransfer)
          .then((files) => importToPhone(files))
          .then(({ files }) => addFiles(files));
      }}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          trySend();
        }
      }}
    >
      <div className={cn('min-h-0 flex-1', variant !== 'inline' && 'thin-scrollbar overflow-y-auto', 'px-4')}>
        {senders.length > 1 && (
          <label className={cn('flex min-h-12 items-center gap-2 text-[14px]', line)}>
            <span className={cn('w-10 shrink-0', QUIET)}>From</span>
            <select
              value={draft.from.email}
              onChange={(event) =>
                saveDraft(draftId, { from: senders.find(({ email }) => email === event.target.value) })
              }
              className='h-10 min-w-0 flex-1 bg-transparent outline-none [&>option]:bg-white dark:[&>option]:bg-[#282a2c]'
            >
              {senders.map(({ name, email }) => (
                <option key={email} value={email}>
                  {name} &lt;{email}&gt;
                </option>
              ))}
            </select>
          </label>
        )}
        <div className={line}>
          <Recipients
            label='To'
            value={draft.to}
            autoFocus={!draft.to.length}
            onChange={(to) => saveDraft(draftId, { to })}
            end={
              (!cc || !bcc) && (
                <span className='flex pt-0.5 text-[14px]'>
                  {!cc && (
                    <button
                      type='button'
                      className={cn('h-8 rounded px-1.5', QUIET, HOVER)}
                      onClick={() => setCc(true)}
                    >
                      Cc
                    </button>
                  )}
                  {!bcc && (
                    <button
                      type='button'
                      className={cn('h-8 rounded px-1.5', QUIET, HOVER)}
                      onClick={() => setBcc(true)}
                    >
                      Bcc
                    </button>
                  )}
                </span>
              )
            }
          />
        </div>
        {cc && (
          <div className={line}>
            <Recipients
              label='Cc'
              value={draft.cc ?? []}
              onChange={(next) => saveDraft(draftId, { cc: next })}
            />
          </div>
        )}
        {bcc && (
          <div className={line}>
            <Recipients
              label='Bcc'
              value={draft.bcc ?? []}
              onChange={(next) => saveDraft(draftId, { bcc: next })}
            />
          </div>
        )}
        {(variant !== 'inline' || draft.draftOf?.kind === 'forward') && (
          <input
            value={draft.subject}
            onChange={(event) => saveDraft(draftId, { subject: event.target.value })}
            placeholder='Subject'
            aria-label='Subject'
            name='subject'
            className={cn(
              'h-12 w-full bg-transparent text-[14px] outline-none placeholder:text-[#444746] dark:placeholder:text-[#c4c7c5]',
              line,
              page && 'text-[16px]'
            )}
          />
        )}
        <div className='relative'>
          {blank && (
            <span className={cn('pointer-events-none absolute top-3 text-[14px]', QUIET)}>
              {page ? 'Compose email' : variant === 'inline' ? '' : 'Write something'}
            </span>
          )}
          <div
            ref={editor}
            contentEditable
            suppressContentEditableWarning
            role='textbox'
            aria-multiline
            aria-label='Message body'
            spellCheck
            onInput={change}
            onBlur={() => {
              remember();
              flush();
            }}
            onPaste={(event) => {
              const files = [...event.clipboardData.files];
              if (files.length) {
                event.preventDefault();
                void importToPhone(files.map((file) => ({ file, relativePath: file.name }))).then(
                  ({ files: saved }) => addFiles(saved)
                );
                return;
              }
              const html = event.clipboardData.getData('text/html');
              if (!html) return;
              event.preventDefault();
              const { body } = new DOMParser().parseFromString(html, 'text/html');
              document.execCommand('insertHTML', false, cleanHtml(body.innerHTML));
            }}
            className={cn(
              'py-3 font-roboto text-[14px] leading-[21px] break-words outline-none',
              variant === 'inline' ? 'min-h-28' : 'min-h-40',
              '[&_a]:text-[#0b57d0] [&_a]:underline dark:[&_a]:text-[#a8c7fa] [&_blockquote]:ml-2 [&_blockquote]:border-l [&_blockquote]:border-[#c4c7c5] [&_blockquote]:pl-3 [&_ol]:list-decimal [&_ol]:pl-7 [&_ul]:list-disc [&_ul]:pl-7'
            )}
          />
        </div>
        {original && (
          <div className='pb-3'>
            {draft.draftOf!.kind !== 'forward' && (
              <button
                type='button'
                onClick={() => setQuoted(!quoted)}
                aria-expanded={quoted}
                aria-label={quoted ? 'Hide quoted text' : 'Show quoted text'}
                className='flex h-3.5 w-8 items-center justify-center rounded-full bg-[#e8eaed] hover:bg-[#dadce0] dark:bg-[#444746] dark:hover:bg-[#5f6368]'
              >
                <Ellipsis size={16} />
              </button>
            )}
            {(quoted || draft.draftOf!.kind === 'forward') && (
              <div className={cn('mt-3', QUIET)}>
                <Html
                  compose={() => undefined}
                  html={draft.draftOf!.kind === 'forward' ? forwardHtml(original) : quoteHtml(original)}
                />
              </div>
            )}
          </div>
        )}
        {(!!draft.attachments?.length || attaching) && (
          <ul className='space-y-1.5 pb-3' aria-label='Attachments'>
            {draft.attachments?.map((file) => (
              <li
                key={file.id}
                className='flex h-11 items-center gap-3 rounded-lg bg-[#f0f4f9] pr-1 pl-3 text-[14px] dark:bg-[#282a2c]'
              >
                <FileBadge name={file.name} />
                <span className='min-w-0 flex-1 truncate'>{file.name}</span>
                <span className={cn('shrink-0 text-[12px]', QUIET)}>{bytes(file.sizeBytes)}</span>
                <IconButton
                  label={`Remove ${file.name}`}
                  size={34}
                  onClick={() =>
                    saveDraft(draftId, { attachments: draft.attachments?.filter(({ id }) => id !== file.id) })
                  }
                >
                  <X size={16} />
                </IconButton>
              </li>
            ))}
            {attaching && (
              <li className={cn('flex h-11 items-center gap-3 pl-3 text-[14px]', QUIET)}>
                <Spinner size={18} /> Attaching...
              </li>
            )}
          </ul>
        )}
      </div>

      {linking !== null && (
        <form
          className={cn('flex shrink-0 items-center gap-1 border-t px-3 py-1.5', LINE)}
          onSubmit={(event) => {
            event.preventDefault();
            const url = linking.trim();
            setLinking(null);
            if (!url) return;
            const href = /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`;
            restore();
            if (getSelection()?.isCollapsed)
              format('insertHTML', `<a href="${escapeHtml(href)}">${escapeHtml(url)}</a>&nbsp;`);
            else format('createLink', href);
          }}
        >
          <Link2 size={17} className={cn('mx-1.5 shrink-0', QUIET)} aria-hidden />
          <input
            autoFocus
            value={linking}
            onChange={(event) => setLinking(event.target.value)}
            aria-label='Link address'
            placeholder='Type or paste a link'
            className='h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none'
          />
          <Pill type='submit' className='h-9! px-3!'>
            Apply
          </Pill>
        </form>
      )}

      {page ? (
        <div className={cn('flex shrink-0 items-center border-t px-2 py-1', LINE)}>{toolbar}</div>
      ) : (
        <div className='shrink-0 px-3 pt-1 pb-3'>
          {toolbar}
          <div className='mt-1.5 flex items-center gap-1'>
            <div className='mr-1 flex h-9 overflow-hidden rounded-full bg-[#0b57d0] text-[14px] font-medium text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'>
              <button
                type='button'
                className='pr-3 pl-5 hover:bg-white/10 dark:hover:bg-black/8'
                onClick={() => trySend()}
              >
                Send
              </button>
              <Menu
                side='top'
                align='start'
                className={MENU}
                itemClassName={MENU_ITEM}
                items={[
                  {
                    label: 'Schedule send',
                    icon: <CalendarClock size={18} />,
                    onSelect: () => setScheduling(true)
                  }
                ]}
                trigger={
                  <button
                    type='button'
                    aria-label='More send options'
                    className='border-l border-white/40 pr-2.5 pl-2 hover:bg-white/10 dark:border-black/20 dark:hover:bg-black/8'
                  >
                    <ChevronDown size={16} />
                  </button>
                }
              />
            </div>
            <IconButton
              label='Attach files'
              size={36}
              onClick={() => void pickFiles({ multiple: true, title: 'Attach files' }).then(addFiles)}
            >
              <Paperclip size={18} />
            </IconButton>
            <EmojiPicker
              side='top'
              align='start'
              onPick={(emoji) => {
                restore();
                format('insertText', emoji);
              }}
              trigger={
                <IconButton label='Insert emoji' size={36}>
                  <SmilePlus size={18} />
                </IconButton>
              }
            />
            <IconButton label='Share wallet' size={36} onClick={shareWallet}>
              <WalletMinimal size={18} />
            </IconButton>
            <IconButton label='Discard draft' size={36} className={cn('ml-auto', QUIET)} onClick={discard}>
              <Trash2 size={18} />
            </IconButton>
          </div>
        </div>
      )}

      {dragging && (
        <div
          className={cn(
            'pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-current bg-white/90 text-[16px] font-medium dark:bg-[#1e1f20]/90',
            LINK
          )}
        >
          Drop files here
        </div>
      )}
      {scheduling && <TimeDialog kind='send' onClose={() => setScheduling(false)} onPick={trySend} />}
      {alert?.kind === 'error' && (
        <Ask title='Error' onClose={() => setAlert(null)}>
          {alert.text}
        </Ask>
      )}
      {alert?.kind === 'empty' && (
        <Ask
          title='Send this message?'
          action='Send'
          onYes={() => deliver(alert.at)}
          onClose={() => setAlert(null)}
        >
          Send this message without a subject or text in the body?
        </Ask>
      )}
      {alert?.kind === 'forgot' && (
        <Ask
          title='No files attached'
          action='Send anyway'
          onYes={() => deliver(alert.at)}
          onClose={() => setAlert(null)}
        >
          It seems like you forgot to attach a file. Your message mentions an attachment, but there are no
          files attached. Send anyway?
        </Ask>
      )}
    </div>
  );
}
