import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Check,
  ChevronDown,
  CreditCard,
  Eye,
  FileCode2,
  FolderGit2,
  Globe,
  Hammer,
  History,
  Lightbulb,
  Mail,
  Plug,
  Rocket,
  ScrollText,
  Settings2,
  Wrench,
  X
} from 'lucide-react';
import { openApp, openUrl } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { live } from '../../engine/v0/state';
import { readPicture, take, undo } from '../../engine/v0/work';
import { Button } from '../vercel/kit/controls';
import { Offers, OutcomeCard } from './outcome';
import type { LucideIcon } from 'lucide-react';
import type { Chat, Message, Offer, Step, StepKind } from '../../engine/v0/state';

const ICON: Record<StepKind, LucideIcon> = {
  think: Lightbulb,
  file: FileCode2,
  connect: Plug,
  build: Hammer,
  look: Eye,
  repair: Wrench,
  publish: Rocket,
  domain: Globe,
  setting: Settings2,
  log: ScrollText,
  pay: CreditCard,
  mail: Mail,
  code: FolderGit2
};

function Steps({
  steps,
  working,
  code,
  onUndo
}: {
  steps: Step[];
  working: boolean;
  code?: string;
  onUndo: (step: Step) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = working || open;
  const done = steps.filter(({ state }) => state === 'done');
  const files = done.filter(({ kind }) => kind === 'file').length;
  // What visitors or accounts notice says more than how many files there were.
  const main = done.findLast(
    ({ kind }) => !['file', 'build', 'look', 'think', 'repair', 'log'].includes(kind)
  );
  return (
    <div className='rounded-xl text-sm shadow-[0_0_0_1px_var(--edge)]'>
      <button
        type='button'
        aria-expanded={shown}
        disabled={working}
        className='flex min-h-11 w-full items-center gap-2 px-3.5 text-left'
        onClick={() => setOpen(!open)}
      >
        {working ? <Spinner size={15} /> : <Check size={15} className='text-(--good)' />}
        <span className='min-w-0 flex-1 truncate font-medium'>
          {working
            ? 'Working'
            : (main?.label ??
              (files
                ? `${files} ${files === 1 ? 'file' : 'files'} written`
                : `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`))}
        </span>
        {!working && (
          <ChevronDown size={16} className={cn('text-(--faint) transition', open && 'rotate-180')} />
        )}
      </button>
      {shown && (
        <ol className='grid gap-2 border-t border-(--line) px-3.5 py-3'>
          {steps.map((one) => {
            const { id, kind, label, state, undo: back, undone } = one;
            const Icon = ICON[kind];
            return (
              <li key={id} className='flex items-start gap-2 leading-5'>
                <Icon size={15} className='mt-0.5 shrink-0 text-(--faint)' />
                <span
                  className={cn('min-w-0 flex-1 wrap-break-word text-(--soft)', undone && 'line-through')}
                >
                  {label}
                </span>
                {back && !undone && !working && (
                  <button
                    type='button'
                    aria-label={`Undo: ${label}`}
                    className='-my-2 min-h-9 shrink-0 px-1 text-[13px] text-(--blue-ink)'
                    onClick={() => onUndo(one)}
                  >
                    Undo
                  </button>
                )}
                {state === 'run' ? (
                  <Spinner size={14} className='mt-0.75' />
                ) : state === 'done' ? (
                  <Check size={15} aria-label='Done' className='mt-0.5 shrink-0 text-(--good)' />
                ) : (
                  <X size={15} aria-label='Did not work' className='mt-0.5 shrink-0 text-(--red-ink)' />
                )}
              </li>
            );
          })}
        </ol>
      )}
      {working && code && (
        <pre className='flex max-h-28 flex-col-reverse overflow-hidden border-t border-(--line) px-3.5 py-2.5 font-[family-name:var(--mono)] text-xs leading-4.5 text-(--muted)'>
          <code>{code.split('\n').slice(-12).join('\n')}</code>
        </pre>
      )}
    </div>
  );
}

function Picture({ chatId, name, path }: { chatId: string; name: string; path: string }): React.JSX.Element {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let gone = false;
    void readPicture(chatId, path).then((data) => {
      if (gone) return;
      made = URL.createObjectURL(new Blob([data as BlobPart]));
      setUrl(made);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [chatId, path]);
  return url ? (
    <img src={url} alt={name} className='h-24 rounded-lg object-cover' />
  ) : (
    <span className='h-24' />
  );
}

function Answer({
  chat,
  message,
  last,
  onAsk,
  onRestore,
  children
}: {
  chat: Chat;
  message: Message;
  last: boolean;
  onAsk: (text: string) => void;
  onRestore: (n: number) => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  const writing = live.use((s) => (s.byChat[chat.id] ? { ...s.byChat[chat.id] } : null));
  const working = message.state === 'working';
  const text = (working && writing?.words) || message.text;
  const { trouble, version, steps, ms, outcome, offers } = message;
  const busy = chat.messages.at(-1)?.state === 'working';
  const tap = (one: Offer): void => {
    if (one.action === 'open') openUrl(one.args.url, { preferApp: true });
    else void take(chat.id, message.id, one.id);
  };
  const before = chat.messages
    .slice(0, chat.messages.indexOf(message))
    .findLast(({ by }) => by === 'you')?.text;
  return (
    <div className='grid min-w-0 gap-3'>
      {!!steps?.length && (
        <Steps
          steps={steps}
          working={working}
          code={working ? writing?.code : undefined}
          onUndo={({ id }) => void undo(chat.id, message.id, id)}
        />
      )}
      {text && <Markdown text={text} className='text-[15px] leading-6 wrap-break-word' />}
      {trouble && (
        <div
          role={trouble.kind === 'idle' ? 'status' : 'alert'}
          className={cn(
            'rounded-xl p-3.5 text-sm leading-5',
            trouble.kind === 'idle' ? 'bg-(--fill)' : 'bg-(--red-soft)'
          )}
        >
          <p className='wrap-break-word'>{trouble.text}</p>
          {last && (
            <div className='mt-2.5 flex flex-wrap gap-2'>
              {trouble.kind === 'no_key' || trouble.kind === 'budget' ? (
                <Button look='secondary' onClick={() => openApp('settings', '/claude')}>
                  Open Settings
                </Button>
              ) : null}
              {trouble.kind === 'idle' ? (
                <Button look='secondary' onClick={() => onAsk('Do it now.')}>
                  Do it now
                </Button>
              ) : trouble.kind === 'broken' ? (
                <Button
                  look='secondary'
                  onClick={() => onAsk(`Fix this error: ${chat.broken?.join('\n') ?? trouble.text}`)}
                >
                  Fix with v0
                </Button>
              ) : (
                <Button
                  look='secondary'
                  onClick={() =>
                    onAsk(
                      trouble.kind === 'reload' || trouble.kind === 'stopped'
                        ? chat.versions.length || chat.projectId
                          ? 'Go on where you stopped.'
                          : (before ?? 'Go on.')
                        : (before ?? 'Try again.')
                    )
                  }
                >
                  {trouble.kind === 'reload' || trouble.kind === 'stopped' ? 'Continue' : 'Try again'}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {!working && outcome && <OutcomeCard outcome={outcome} />}
      {!working && !!offers?.some(({ state }) => state !== 'gone') && (
        <Offers offers={offers.filter(({ state }) => state !== 'gone')} disabled={busy} onTake={tap} />
      )}
      {children}
      {!working && (version || ms) && (
        <p className='flex flex-wrap items-center gap-x-3 text-[13px] text-(--muted)'>
          {version && (
            <span className='flex items-center gap-1.5'>
              <History size={14} /> Version {version}
              {chat.current === version && ', shown now'}
            </span>
          )}
          {version && chat.current !== version && !busy && (
            <button type='button' className='min-h-9 text-(--blue-ink)' onClick={() => onRestore(version)}>
              Go back to this version
            </button>
          )}
          {ms && <span>{Math.max(1, Math.round(ms / 1000))} s</span>}
        </p>
      )}
    </div>
  );
}

export function Messages({
  chat,
  onAsk,
  onRestore,
  card
}: {
  chat: Chat;
  onAsk: (text: string) => void;
  onRestore: (n: number) => void;
  /** What the project needs from outside, below the newest answer. */
  card: React.ReactNode;
}): React.JSX.Element {
  const newest = chat.messages.findLast(({ by }) => by === 'v0')?.id;
  return (
    <ol className='grid gap-6 px-4 py-5'>
      {chat.messages.map((message) => (
        <li key={message.id} className='min-w-0'>
          {message.by === 'you' ? (
            <div className='ml-auto grid w-fit max-w-[88%] justify-items-end gap-2'>
              {message.pictures?.map((picture) => (
                <Picture key={picture.path} chatId={chat.id} {...picture} />
              ))}
              <p className='rounded-2xl rounded-br-md bg-(--fill) px-4 py-2.5 text-[15px] leading-6 wrap-anywhere whitespace-pre-wrap'>
                {message.text}
              </p>
            </div>
          ) : (
            <Answer
              chat={chat}
              message={message}
              last={message.id === newest}
              onAsk={onAsk}
              onRestore={onRestore}
            >
              {message.id === newest && card}
            </Answer>
          )}
        </li>
      ))}
    </ol>
  );
}
