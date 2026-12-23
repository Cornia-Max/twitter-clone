import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { isOnline } from '@/os/connection';
import { AtSign, CaseSensitive, Clock, Hash, Plus, SendHorizontal, Slash, Smile, X } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { EmojiPicker } from '@/ui/emoji-picker';
import { importToPhone, pickFiles } from '@/ui/file-picker';
import { Media } from '@/ui/media';
import { HelperPanel, Mark, useHelperOn } from '@/ui/helper';
import { realNumberIn } from '@/ui/pay';
import { openGap } from '@/world/helper';
import { startHuddle } from '../engine/huddle';
import { nameOf } from '../engine/notify';
import { staffOf, userOf } from '../engine/people';
import { typingIn } from '../engine/plan';
import { COMMANDS, runCommand, send } from '../engine/player';
import { editWs, live, messagesIn, plans } from '../engine/state';
import { ME } from '../engine/types';
import { Drop, Face, IconButton, Typing, useShell } from './kit';
import type { PickedFile } from '@/ui/file-picker';
import type { Id, MediaItem } from '@/contracts/common';
import type { Channel } from '../engine/types';

const TEXTUAL =
  /\.(txt|md|log|csv|json|ya?ml|toml|ini|py|js|ts|tsx|jsx|html|css|sh|rs|go|c|cpp|java|sql|diff|patch)$/i;
async function attach({ url, name, mime, sizeBytes, volume, path }: PickedFile): Promise<MediaItem> {
  const kind: MediaItem['kind'] =
    mime === 'image/svg+xml'
      ? 'svg'
      : mime === 'image/gif'
        ? 'gif'
        : ((/^(image|video|audio)\//.exec(mime)?.[1] as 'image' | undefined) ?? 'file');
  // Whoever reads the message can read the beginning of a text file too.
  const excerpt =
    kind === 'file' && TEXTUAL.test(name) && sizeBytes < 2_000_000
      ? (await vfs.readText(volume, path).catch(() => '')).slice(0, 1500)
      : undefined;
  return {
    id: newId('file'),
    kind,
    url,
    name,
    sizeBytes,
    ...(excerpt && { alt: excerpt }),
    provenance: 'player'
  };
}

interface Hint {
  key: string;
  insert: string;
  label: string;
  note?: string;
  face?: Id;
}

export function Composer({
  channel,
  thread,
  onSent
}: {
  channel: Channel;
  thread?: Id;
  onSent: () => void;
}): React.JSX.Element {
  const { ws, open, go, narrow } = useShell();
  const field = useRef<HTMLTextAreaElement>(null);
  const draftKey = thread ? `${channel.id}/${thread}` : channel.id;
  const [text, setText] = useState(() => ws.drafts[draftKey] ?? '');
  const [files, setFiles] = useState<MediaItem[]>([]);
  const [asked, setAsked] = useState<{ sign: string; word: string; from: number } | null>(null);
  const [picked, setPicked] = useState(0);
  const [broadcast, setBroadcast] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const helps = useHelperOn();
  const [helping, setHelping] = useState(false);
  const now = useNow(1000);
  const { plan } = plans.use((s) => ({ plan: s.byChannel[channel.id] }));
  live.use((s) => ({ typing: s.typing[channel.id] }));
  const typing = typingIn(channel.id, plan ?? [], now, thread).map((id) => userOf(ws, id).name);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  useEffect(() => {
    if (!narrow) field.current?.focus({ preventScroll: true });
  }, [narrow]);
  // What was typed and not sent waits, also over a reload.
  useEffect(() => {
    const timer = setTimeout(
      () =>
        editWs(ws.id, (w) => {
          if (text.trim()) w.drafts[draftKey] = text;
          else delete w.drafts[draftKey];
        }),
      400
    );
    return () => clearTimeout(timer);
  }, [text, draftKey, ws.id]);

  const hints = useMemo<Hint[]>(() => {
    if (!asked) return [];
    const word = asked.word.toLowerCase();
    if (asked.sign === '/')
      return COMMANDS.filter(({ name }) => name.startsWith(word)).map(({ name, args, what }) => ({
        key: name,
        insert: `/${name} `,
        label: `/${name} ${args}`,
        note: what
      }));
    if (asked.sign === '#')
      return Object.values(ws.channels)
        .filter((c) => c.kind === 'channel' && !c.archived && c.name.includes(word))
        .slice(0, 8)
        .map((c) => ({ key: c.id, insert: `#${c.name} `, label: c.name, note: c.purpose }));
    const people = staffOf(ws)
      .map(({ actorId }) => userOf(ws, actorId))
      .filter(({ name, handle }) => name.toLowerCase().includes(word) || handle.includes(word))
      .sort((a, b) => Number(channel.members.includes(b.id)) - Number(channel.members.includes(a.id)))
      .slice(0, 8)
      .map((u) => ({ key: u.id, insert: `@${u.name} `, label: u.name, note: u.title, face: u.id }));
    const all =
      channel.kind === 'channel' && !thread
        ? [
            { key: 'here', insert: '@here ', label: '@here', note: 'Everyone who is active' },
            { key: 'channel', insert: '@channel ', label: '@channel', note: 'Everyone in this channel' }
          ].filter(({ key }) => word && key.startsWith(word))
        : [];
    return [...people, ...all];
  }, [asked, ws, channel, thread]);

  const look = (value: string, cursor: number): void => {
    const before = value.slice(0, cursor);
    const match = /^(\/)([a-z]*)$/i.exec(before) ?? /(?:^|\s)([@#])([\p{L}\p{N}.\-_]*)$/u.exec(before);
    setPicked(0);
    setAsked(match ? { sign: match[1], word: match[2], from: cursor - match[2].length - 1 } : null);
  };
  const insert = (value: string, from?: number): void => {
    const el = field.current;
    const start = from ?? el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const next = text.slice(0, start) + value + text.slice(Math.max(start, end));
    setText(next);
    setAsked(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + value.length, start + value.length);
      if (/^[@#/]$/.test(value.trim())) look(next, start + value.length);
    });
  };
  const wrap = (sign: string): void => {
    const el = field.current;
    const [a, b] = [el?.selectionStart ?? text.length, el?.selectionEnd ?? text.length];
    setText(`${text.slice(0, a)}${sign}${text.slice(a, b)}${sign}${text.slice(b)}`);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + sign.length, b + sign.length);
    });
  };

  const clear = (): void => {
    setText('');
    setFiles([]);
    setAsked(null);
    setProblem(null);
    editWs(ws.id, (w) => void delete w.drafts[draftKey]);
  };
  const submit = (): void => {
    if (!text.trim() && !files.length) return;
    const real = realNumberIn(text) || openGap(text);
    if (real) return setProblem(real);
    if (!isOnline())
      return setProblem('You’re offline. This stays here as a draft until you’re connected again.');
    if (text.startsWith('/') && !thread) {
      const done = runCommand(channel.id, text);
      if (done) {
        clear();
        if (done.after && 'go' in done.after) go(done.after.go);
        else if (done.after) startHuddle(channel.id);
        return onSent();
      }
    }
    send(channel.id, { text, files, thread, broadcast });
    clear();
    setBroadcast(false);
    onSent();
  };
  const add = async (list: PickedFile[]): Promise<void> => {
    const items = await Promise.all(list.map(attach));
    setFiles((now) => [...now, ...items].slice(0, 10));
  };
  const ready = !!text.trim() || files.length > 0;
  const name = channel.kind === 'channel' ? `#${channel.name}` : nameOf(ws, channel);

  return (
    <div className='shrink-0 bg-[var(--s-bg)] @3xl:px-5 @3xl:pb-1'>
      {asked && hints.length > 0 && (
        <div
          role='listbox'
          aria-label='Suggestions'
          className='max-h-60 overflow-y-auto border-t border-[var(--s-line)] bg-[var(--s-raised)] py-1 @3xl:rounded-t-xl @3xl:border'
        >
          {hints.map((h, i) => (
            <button
              key={h.key}
              type='button'
              role='option'
              aria-selected={i === picked}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => insert(h.insert, asked.from)}
              className={cn(
                'flex w-full items-center gap-2.5 px-4 py-2 text-left',
                i === picked && 'bg-[var(--s-soft)]'
              )}
            >
              {h.face ? (
                <Face user={userOf(ws, h.face)} size={24} />
              ) : (
                asked.sign === '#' && <Hash size={17} className='text-[var(--s-dim)]' />
              )}
              <span className='shrink-0 text-[15px] font-bold'>{h.label}</span>
              <span className='truncate text-[13px] text-[var(--s-dim)]'>{h.note}</span>
            </button>
          ))}
        </div>
      )}
      {problem && (
        <p role='alert' className='px-4 py-2 text-[14px] text-[var(--s-red)]'>
          {problem}
        </p>
      )}
      {helping && (
        <HelperPanel
          app='slack'
          talk={draftKey}
          version={messagesIn(channel.id).at(-1)?.id}
          tone='[--ai:#7c3aed] [--ai-on:#fff] dark:[--ai:#c4a6ff] dark:[--ai-on:#1d1c1d]'
          text={text}
          write={setText}
          onClose={() => setHelping(false)}
          className='max-h-[52cqh] overflow-y-auto border-t border-[var(--s-line)] px-4 pt-3 pb-2'
        />
      )}
      <div
        className='border-t border-[var(--s-line)] px-3 pt-1 pb-1.5 shadow-[0_-1px_6px_rgb(0_0_0/0.04)] focus-within:border-[var(--s-dim)] @3xl:rounded-xl @3xl:border @3xl:pt-2'
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const dropped = [...event.dataTransfer.files];
          if (dropped.length)
            void importToPhone(dropped.map((file) => ({ file, relativePath: file.name }))).then(
              ({ files: done }) => add(done)
            );
        }}
      >
        <span
          aria-hidden
          className='mx-auto mb-1 block h-1 w-9 rounded-full bg-[var(--s-line)] @3xl:hidden'
        />
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label={thread ? 'Reply' : `Message ${name}`}
          placeholder={thread ? 'Reply...' : `Message ${name}`}
          onChange={(event) => {
            setText(event.target.value);
            look(event.target.value, event.target.selectionStart);
          }}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            if (!pasted.length) return;
            event.preventDefault();
            void importToPhone(pasted.map((file) => ({ file, relativePath: file.name }))).then(
              ({ files: done }) => add(done)
            );
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (asked && hints.length) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                return setPicked(
                  (picked + (event.key === 'ArrowDown' ? 1 : hints.length - 1)) % hints.length
                );
              }
              if (
                event.key === 'Tab' ||
                (event.key === 'Enter' && !(asked.sign === '/' && hints[picked]?.key === asked.word))
              ) {
                event.preventDefault();
                return insert(hints[picked].insert, asked.from);
              }
              if (event.key === 'Escape') {
                event.stopPropagation();
                return setAsked(null);
              }
            }
            if (event.key === 'Enter' && !event.shiftKey && !narrow) {
              event.preventDefault();
              submit();
            }
          }}
          className='block max-h-[200px] w-full resize-none bg-transparent px-1 py-1.5 text-[16px] leading-[22px] outline-none placeholder:text-[var(--s-dim)]'
        />
        {files.length > 0 && (
          <ul className='flex gap-2 overflow-x-auto py-1.5'>
            {files.map((file) => (
              <li key={file.id} className='relative shrink-0'>
                {file.kind === 'file' || file.kind === 'audio' ? (
                  <span className='flex h-16 w-40 items-center rounded-xl border border-[var(--s-line)] px-3 text-[13px] font-bold'>
                    <span className='truncate'>{file.name}</span>
                  </span>
                ) : (
                  <Media
                    item={file}
                    className='size-16 rounded-xl border border-[var(--s-line)] object-cover'
                  />
                )}
                <button
                  type='button'
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles(files.filter(({ id }) => id !== file.id))}
                  className='absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full border-2 border-[var(--s-bg)] bg-[#1d1c1d] text-white'
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {thread && (
          <label className='flex min-h-8 items-center gap-2 px-1 text-[13px] text-[var(--s-dim)]'>
            <input
              type='checkbox'
              checked={broadcast}
              onChange={(event) => setBroadcast(event.target.checked)}
              className='size-4 accent-[var(--s-link)]'
            />
            <span className='truncate'>
              Also send to {channel.kind === 'channel' ? `#${channel.name}` : 'the conversation'}
            </span>
          </label>
        )}
        <div className='flex items-center'>
          <IconButton
            label='Attach a file'
            className='rounded-full bg-[var(--s-soft)]'
            onClick={() => void pickFiles({ multiple: true, max: 10 }).then(add)}
          >
            <Plus size={20} />
          </IconButton>
          <Drop
            align='start'
            side='top'
            items={[
              { label: <b>Bold</b>, onSelect: () => wrap('*') },
              { label: <i>Italic</i>, onSelect: () => wrap('_') },
              { label: <s>Strikethrough</s>, onSelect: () => wrap('~') },
              { label: <code>Code</code>, onSelect: () => wrap('`') },
              { label: 'Code block', onSelect: () => wrap('```') },
              { label: 'Quote', onSelect: () => insert('> ') },
              { label: 'List', onSelect: () => insert('• ') }
            ]}
            trigger={
              <IconButton label='Formatting'>
                <CaseSensitive size={24} />
              </IconButton>
            }
          />
          <EmojiPicker
            align='start'
            keepOpen
            onPick={(emoji) => insert(emoji)}
            trigger={
              <IconButton label='Emoji'>
                <Smile size={20} />
              </IconButton>
            }
          />
          <IconButton label='Mention someone' onClick={() => insert('@')}>
            <AtSign size={19} />
          </IconButton>
          {!thread && (
            <IconButton
              label='Run a command'
              onClick={() => (text ? undefined : insert('/'))}
              disabled={!!text}
            >
              <Slash size={17} />
            </IconButton>
          )}
          {helps && (
            <IconButton
              label='Write with AI'
              onClick={() => setHelping(!helping)}
              className={cn(helping && 'bg-[var(--s-soft)]')}
            >
              <Mark size={19} />
            </IconButton>
          )}
          <span className='min-w-2 flex-1' />
          {!thread && text.trim() && !files.length && (
            <IconButton
              label='Schedule for later'
              onClick={() => open({ kind: 'later', channelId: channel.id, text, done: clear })}
            >
              <Clock size={18} />
            </IconButton>
          )}
          <button
            type='button'
            aria-label='Send'
            disabled={!ready}
            onPointerDown={(event) => event.preventDefault()}
            onClick={submit}
            className={cn(
              'ml-1 grid size-9 shrink-0 place-items-center rounded-full @3xl:rounded-lg',
              ready ? 'bg-[var(--s-green)] text-white' : 'text-[var(--s-dim)] opacity-50'
            )}
          >
            <SendHorizontal size={18} fill={ready ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
      <div className='flex h-5 items-center px-4'>
        <Typing names={typing.filter((name) => name !== userOf(ws, ME).name)} />
      </div>
    </div>
  );
}
