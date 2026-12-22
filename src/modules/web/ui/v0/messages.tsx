import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Check,
  ChevronDown,
  Eye,
  FileCode2,
  Hammer,
  History,
  Lightbulb,
  Plug,
  Wrench,
  X
} from 'lucide-react';
import { openApp } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { live } from '../../engine/v0/state';
import { readPicture } from '../../engine/v0/work';
import { Button } from '../vercel/kit/controls';
import type { Chat, Message, Step } from '../../engine/v0/state';

const ICON = { think: Lightbulb, file: FileCode2, connect: Plug, build: Hammer, look: Eye, repair: Wrench };

function Steps({
  steps,
  working,
  code
}: {
  steps: Step[];
  working: boolean;
  code?: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = working || open;
  const files = steps.filter(({ kind, state }) => kind === 'file' && state === 'done').length;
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
        <span className='flex-1 font-medium'>
          {working ? 'Working' : `${files} ${files === 1 ? 'file' : 'files'} written, ${steps.length} steps`}
        </span>
        {!working && (
          <ChevronDown size={16} className={cn('text-(--faint) transition', open && 'rotate-180')} />
        )}
      </button>
      {shown && (
        <ol className='grid gap-2 border-t border-(--line) px-3.5 py-3'>
          {steps.map(({ id, kind, label, state }) => {
            const Icon = ICON[kind];
            return (
              <li key={id} className='flex items-start gap-2 leading-5'>
                <Icon size={15} className='mt-0.5 shrink-0 text-(--faint)' />
                <span className='min-w-0 flex-1 wrap-break-word text-(--soft)'>{label}</span>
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
  const text = message.text || (working ? writing?.words : '');
  const { trouble, version, steps, ms } = message;
  const before = chat.messages
    .slice(0, chat.messages.indexOf(message))
    .findLast(({ by }) => by === 'you')?.text;
  return (
    <div className='grid min-w-0 gap-3'>
      {!!steps?.length && (
        <Steps steps={steps} working={working} code={working ? writing?.code : undefined} />
      )}
      {text && <Markdown text={text} className='text-[15px] leading-6 wrap-break-word' />}
      {trouble && (
        <div role='alert' className='rounded-xl bg-(--red-soft) p-3.5 text-sm leading-5'>
          <p className='wrap-break-word'>{trouble.text}</p>
          {last && (
            <div className='mt-2.5 flex flex-wrap gap-2'>
              {trouble.kind === 'no_key' || trouble.kind === 'budget' ? (
                <Button look='secondary' onClick={() => openApp('settings', '/claude')}>
                  Open Settings
                </Button>
              ) : null}
              {trouble.kind === 'broken' ? (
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
      {children}
      {!working && (version || ms) && (
        <p className='flex flex-wrap items-center gap-x-3 text-[13px] text-(--muted)'>
          {version && (
            <span className='flex items-center gap-1.5'>
              <History size={14} /> Version {version}
              {chat.current === version && ', shown now'}
            </span>
          )}
          {version && chat.current !== version && (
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
              <p className='rounded-2xl rounded-br-md bg-(--fill) px-4 py-2.5 text-[15px] leading-6 wrap-break-word whitespace-pre-wrap'>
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
