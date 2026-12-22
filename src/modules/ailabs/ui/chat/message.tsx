import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Share2,
  Globe,
  Pencil,
  RotateCw,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, share, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { duration, fullDate } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { Media } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { partsOf } from '../../engine/chat/parse';
import { again, edit } from '../../engine/chat/send';
import { editDesk, endOf, versions } from '../../engine/chat/store';
import { anyModel } from '../../engine/inside/state';
import { AddedActions } from './added';
import { useApp } from './app';
import { ArtifactCard } from './artifact';
import { FileChip } from './draft';
import { Failed } from './failed';
import { AppMenu, IconButton, Main, Outline, RING } from './kit';
import { modelItems, useModels } from './models';
import css from './look.module.css';
import type { Live, Message } from '../../engine/chat/store';
import type { Work } from './view';

/** Words, documents and code of an answer, finished or still arriving. */
export function Answer({
  text,
  messageId,
  works
}: {
  text: string;
  messageId: string;
  works: Work[];
}): React.JSX.Element {
  const { dark, skin } = useApp();
  return (
    <div className={cn(css.answer, skin.answerText)}>
      {partsOf(text).map((part, i) =>
        part.type === 'text' ? (
          <Markdown key={i} text={part.text} codeTheme={dark ? 'dark' : 'light'} />
        ) : (
          <ArtifactCard key={i} artifact={part.artifact} messageId={messageId} works={works} />
        )
      )}
    </div>
  );
}

function Versions({ message }: { message: Message }): React.JSX.Element | null {
  const { desk, chat } = useApp();
  if (!chat) return null;
  const all = versions(chat, message);
  if (all.length < 2) return null;
  const index = all.findIndex(({ id }) => id === message.id);
  const show = (to: number): void =>
    editDesk(desk.key, ({ chats }) => {
      const mine = chats[chat.id];
      mine.leaf = endOf(mine, all[to].id);
    });
  return (
    <span className='flex items-center text-[13px] text-(--soft) tabular-nums'>
      <IconButton
        label='Previous version'
        className='h-8 w-6!'
        disabled={index === 0}
        onClick={() => show(index - 1)}
      >
        <ChevronLeft size={15} />
      </IconButton>
      {index + 1} / {all.length}
      <IconButton
        label='Next version'
        className='h-8 w-6!'
        disabled={index === all.length - 1}
        onClick={() => show(index + 1)}
      >
        <ChevronRight size={15} />
      </IconButton>
    </span>
  );
}

const copy = (text: string): void =>
  void copyText(text).then((ok) => toast(ok ? 'Copied to clipboard' : 'Copying is not allowed here'));

const FOLD = 480;
/** A pasted page does not push the whole chat out of sight. */
function Folded({ text }: { text: string }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  if (text.length < FOLD * 1.3) return <>{text}</>;
  return (
    <>
      {open ? text : `${text.slice(0, FOLD).trimEnd()}…`}
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          'mt-1.5 block cursor-pointer text-[14px] font-medium opacity-75 hover:opacity-100',
          RING
        )}
      >
        {open ? 'Show less' : 'Show more'}
      </button>
    </>
  );
}

export function Asked({
  message,
  busy,
  readOnly
}: {
  message: Message;
  busy: boolean;
  readOnly?: boolean;
}): React.JSX.Element {
  const { product, chat, skin } = useApp();
  const [text, setText] = useState<string | null>(null);
  if (text !== null && chat)
    return (
      <form
        className='rounded-2xl bg-(--card) p-3'
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() && text.trim() !== message.text) edit(product.id, chat.id, message.id, text);
          setText(null);
        }}
      >
        <textarea
          autoFocus
          aria-label='Edit message'
          value={text}
          rows={Math.min(10, text.split('\n').length + 1)}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setText(null)}
          className='w-full resize-none bg-transparent px-1 text-[16px] leading-6 outline-none'
        />
        <div className='mt-2 flex justify-end gap-2'>
          <Outline onClick={() => setText(null)}>Cancel</Outline>
          <Main type='submit' disabled={!text.trim() || busy}>
            Send
          </Main>
        </div>
      </form>
    );
  return (
    <div className='group flex flex-col items-end'>
      {message.files && (
        <div className='mb-2 flex flex-wrap justify-end gap-2'>
          {message.files.map((file) => (
            <FileChip key={file.id} file={file} />
          ))}
        </div>
      )}
      {message.text && (
        <div
          className={cn('max-w-[85%] text-[16px] leading-6 wrap-anywhere whitespace-pre-wrap', skin.bubble)}
        >
          <Folded text={message.text} />
        </div>
      )}
      {!readOnly && (
        <div className='mt-1 -mb-6 flex h-8 items-center opacity-0 pointer-coarse:-mb-2 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100'>
          <IconButton label='Copy' onClick={() => copy(message.text)}>
            <Copy size={16} strokeWidth={1.7} />
          </IconButton>
          <IconButton label='Edit' disabled={busy} onClick={() => setText(message.text)}>
            <Pencil size={16} strokeWidth={1.7} />
          </IconButton>
          <Versions message={message} />
        </div>
      )}
    </div>
  );
}

const plain = (text: string): string =>
  partsOf(text)
    .map((part) => (part.type === 'text' ? part.text : part.artifact.title))
    .join('\n')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

function ReadAloud({ text }: { text: string }): React.JSX.Element | null {
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (!reading) return;
    const utterance = new SpeechSynthesisUtterance(plain(text));
    utterance.onend = utterance.onerror = () => setReading(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    return () => {
      utterance.onend = utterance.onerror = null;
      speechSynthesis.cancel();
    };
  }, [reading, text]);
  if (typeof speechSynthesis === 'undefined') return null;
  return (
    <IconButton label={reading ? 'Stop reading' : 'Read aloud'} onClick={() => setReading(!reading)}>
      {reading ? <VolumeX size={16} strokeWidth={1.7} /> : <Volume2 size={16} strokeWidth={1.7} />}
    </IconButton>
  );
}

function Actions({
  message,
  last,
  busy
}: {
  message: Message;
  last: boolean;
  busy: boolean;
}): React.JSX.Element | null {
  const { product, desk, chat } = useApp();
  const models = useModels();
  if (!chat) return null;
  const rate = (rating: 'up' | 'down'): void => {
    const next = message.rating === rating ? undefined : rating;
    editDesk(desk.key, ({ chats }) => void (chats[chat.id].messages[message.id].rating = next));
    if (next) toast('Thank you for your feedback');
  };
  const writer = message.modelId ? anyModel(message.modelId) : undefined;
  return (
    <div
      className={cn(
        'mt-1.5 -ml-1.5 flex flex-wrap items-center transition-opacity',
        !last && 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100'
      )}
    >
      <IconButton label='Copy' onClick={() => copy(message.text)}>
        <Copy size={16} strokeWidth={1.7} />
      </IconButton>
      <ReadAloud text={message.text} />
      <IconButton label='Good response' aria-pressed={message.rating === 'up'} onClick={() => rate('up')}>
        <ThumbsUp size={16} strokeWidth={1.7} fill={message.rating === 'up' ? 'currentColor' : 'none'} />
      </IconButton>
      <IconButton label='Bad response' aria-pressed={message.rating === 'down'} onClick={() => rate('down')}>
        <ThumbsDown size={16} strokeWidth={1.7} fill={message.rating === 'down' ? 'currentColor' : 'none'} />
      </IconButton>
      <AppMenu
        label='Try again'
        align='start'
        trigger={
          <IconButton label='Try again' disabled={busy} className='w-auto! grid-flow-col gap-0.5 px-2'>
            <RotateCw size={16} strokeWidth={1.7} />
            <ChevronDown size={12} />
          </IconButton>
        }
        items={[
          {
            label: 'Try again',
            icon: <RotateCw size={16} />,
            onSelect: () => again(product.id, chat.id, message.id)
          },
          'divider',
          ...modelItems({ ...models, current: writer }, (model) =>
            again(product.id, chat.id, message.id, model.id)
          )
        ]}
      />
      {last && <AddedActions chat={chat} busy={busy} />}
      <Versions message={message} />
      {writer && (
        <span
          className='ml-1.5 flex items-center gap-1.5 text-xs text-(--faint)'
          title={fullDate(message.at)}
        >
          {models.name(writer)} <SimMark provenance={writer.provenance} />
        </span>
      )}
    </div>
  );
}

function Sources({ searched }: { searched: NonNullable<Message['searched']> }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className='mb-3 text-[14px]'>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className='flex max-w-full cursor-pointer items-center gap-2 text-(--soft) hover:text-(--ink)'
      >
        <Globe size={16} strokeWidth={1.7} className='shrink-0' />
        <span className='truncate'>
          {searched.sources.length
            ? `Searched the web for “${searched.query}”`
            : `Nothing found for “${searched.query}”`}
        </span>
        <ChevronDown size={14} className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className='mt-2 grid gap-0.5 rounded-xl border border-(--line) p-1.5'>
          {searched.sources.map(({ url, title, site }) => (
            <li key={url}>
              <button
                type='button'
                onClick={() => openUrl(url)}
                className='flex w-full cursor-pointer items-baseline gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-(--hover)'
              >
                <span className='min-w-0 flex-1 truncate'>{title}</span>
                <span className='shrink-0 text-xs text-(--soft)'>{site}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const Thought = ({ ms }: { ms: number }): React.JSX.Element | null =>
  ms < 2500 ? null : (
    <p className='mb-2 flex items-center gap-1.5 text-[14px] text-(--soft)'>
      <Check size={15} strokeWidth={1.7} /> Thought for {duration(ms, 'long')}
    </p>
  );

function Picture({ message }: { message: Message }): React.JSX.Element | null {
  const { picture } = message;
  if (!picture) return null;
  const ratio = (picture.width ?? 1) / (picture.height ?? 1);
  return (
    <figure className='mt-2'>
      <Media
        item={picture}
        style={{ width: `min(100%, ${Math.round(460 * ratio)}px)`, aspectRatio: ratio }}
        className='rounded-2xl border border-(--line)'
      />
      <figcaption className='mt-1.5 flex flex-wrap items-center gap-1 text-xs text-(--faint)'>
        Drawn by Claude
        <IconButton
          label='Share picture'
          className='size-7!'
          onClick={() => void share({ title: picture.alt, text: picture.alt, media: [picture.url] })}
        >
          <Share2 size={14} strokeWidth={1.7} />
        </IconButton>
      </figcaption>
    </figure>
  );
}

export function Answered({
  message,
  last,
  busy,
  works,
  readOnly
}: {
  message: Message;
  last: boolean;
  busy: boolean;
  works: Work[];
  readOnly?: boolean;
}): React.JSX.Element {
  return (
    <div className='group'>
      {message.searched && <Sources searched={message.searched} />}
      {message.thoughtMs !== undefined && <Thought ms={message.thoughtMs} />}
      {message.text && <Answer text={message.text} messageId={message.id} works={works} />}
      <Picture message={message} />
      {message.failed && <Failed message={message} readOnly={readOnly} />}
      {!readOnly && !busy && (message.text || message.picture) && (
        <Actions message={message} last={last} busy={busy} />
      )}
    </div>
  );
}

/** The answer that is on its way. */
export function Arriving({ state, works }: { state: Live; works: Work[] }): React.JSX.Element {
  const { skin } = useApp();
  const now = useNow(1000);
  const { phase, text, query, messageId, since } = state;
  const label = {
    searching: `Searching the web for “${query ?? ''}”`,
    drawing: 'Drawing the picture',
    thinking: now - since > 4000 ? 'Thinking' : '',
    writing: ''
  }[phase];
  return (
    <div aria-live='polite' aria-busy>
      {text && <Answer text={text} messageId={messageId} works={works} />}
      <div className={cn('flex min-h-8 items-center gap-3', text && 'mt-2')}>
        <skin.Waiting />
        {label && <span className={cn('truncate text-[14px]', css.shimmer)}>{label}</span>}
      </div>
    </div>
  );
}
