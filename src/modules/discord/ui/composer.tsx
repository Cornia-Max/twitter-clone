import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import cn from 'clsx';
import { isOnline } from '@/os/connection';
import { File as FileIcon, Keyboard, Trash2, Wallet, X } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { basename, vfs } from '@/kernel/vfs';
import { EmojiPicker } from '@/ui/emoji-picker';
import { importToPhone, pickFiles } from '@/ui/file-picker';
import { bytes } from '@/ui/format';
import { Media } from '@/ui/media';
import { parseVfsUrl } from '@/ui/media-url';
import { mimeOf } from '@/ui/mime';
import { HelperPanel, Mark, useHelperOn } from '@/ui/helper';
import { openShareWallet, realNumberIn } from '@/ui/pay';
import { openGap } from '@/world/helper';
import { commandsFor, runCommand } from '../engine/commands';
import { dmWith, othersIn, relationTo } from '../engine/dms';
import { lengthLimit, send, slowmodeLeft, uploadLimit, whyNotSend } from '../engine/messages';
import { nameIn, userOf } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { resolveText } from '../engine/resolve-text';
import { channelOf, live, messagesIn, myId, talk, useMessages } from '../engine/state';
import { typingAt } from '../engine/burst';
import { SuggestionList, triggerAt, useSuggestions } from './autocomplete';
import { GifPicker } from './gif-picker';
import { GifIcon, PlusCircleIcon, PollIcon, SendIcon, SmileIcon, ThreadIcon } from './icons';
import { Button, DropMenu, IconButton, Pop, useShell } from './kit';
import { TypingDots } from './user-bits';
import type { PickedFile } from '@/ui/file-picker';
import type { MediaItem } from '@/contracts/common';
import type { Command } from '../engine/commands';
import type { Channel, Message, Server } from '../engine/types';
import type { Suggestion, Trigger } from './autocomplete';

const TEXTUAL =
  /\.(txt|md|log|csv|json|ya?ml|toml|ini|py|js|ts|tsx|jsx|html|css|sh|rs|go|c|cpp|java|sql|diff|patch)$/i;
const kindOf = (mime: string): MediaItem['kind'] =>
  mime === 'image/svg+xml'
    ? 'svg'
    : mime === 'image/gif'
      ? 'gif'
      : mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('video/')
          ? 'video'
          : mime.startsWith('audio/')
            ? 'audio'
            : 'file';

/** A file as an attachment. Whoever reads the message can read the beginning of a text file too. */
async function attach({ url, name, mime, sizeBytes, volume, path }: PickedFile): Promise<MediaItem> {
  const kind = kindOf(mime);
  const excerpt =
    kind === 'file' && TEXTUAL.test(name) && sizeBytes < 2_000_000
      ? (await vfs.readText(volume, path).catch(() => '')).slice(0, 1500)
      : undefined;
  return { id: newId('file'), kind, url, name, sizeBytes, alt: excerpt || undefined, provenance: 'player' };
}

/** Files that another app on the phone shares with Discord wait here for the chat that is opened next. */
let brought: string[] = [];
export const bring = (urls: string[]): void => void (brought = urls);

async function fileAt(url: string): Promise<PickedFile | null> {
  const file = parseVfsUrl(url);
  const stat = file && (await vfs.stat(file.volume, file.path));
  if (!file || !stat) return null;
  const name = basename(file.path);
  return { ...file, url, name, relativePath: name, mime: mimeOf(file.path), sizeBytes: stat.size };
}

/** What was typed but not sent, per channel, while the app is open. */
const drafts = new Map<string, { text: string; files: MediaItem[] }>();

export interface ComposerHandle {
  addFiles: (files: File[]) => void;
  focus: () => void;
}

export function Composer({
  channel,
  server,
  replyTo,
  onCancelReply,
  onEditLast,
  onSent,
  ref
}: {
  channel: Channel;
  server?: Server;
  replyTo: Message | null;
  onCancelReply: () => void;
  onEditLast: () => void;
  onSent: () => void;
  ref: React.Ref<ComposerHandle>;
}): React.JSX.Element {
  const shell = useShell();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => drafts.get(channel.id)?.text ?? '');
  const [files, setFiles] = useState<MediaItem[]>(() => drafts.get(channel.id)?.files ?? []);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [ping, setPing] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const helps = useHelperOn();
  const [helping, setHelping] = useState(false);
  const [slash, setSlash] = useState<{ command: Command; values: Record<string, string> } | null>(null);
  const [gifs, setGifs] = useState<{ anchor: Element; query: string } | null>(null);
  /** On a phone emoji and GIFs open where the keyboard was. */
  const [panel, setPanel] = useState<'emoji' | 'gif' | null>(null);
  const commands = useMemo(() => commandsFor(server, channel), [server, channel]);
  const suggestions = useSuggestions(trigger, server, channel, commands);

  useEffect(() => void drafts.set(channel.id, { text, files }), [channel.id, text, files]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, slash]);
  // On a desktop one just starts typing.
  useEffect(() => {
    if (!shell.narrow) field.current?.focus({ preventScroll: true });
  }, [shell.narrow, replyTo]);

  const openGifs = (anchor: Element): void =>
    shell.narrow ? setPanel('gif') : setGifs({ anchor, query: '' });

  const limit = uploadLimit(server);
  const add = useCallback(
    async (picked: PickedFile[]): Promise<void> => {
      const tooBig = picked.find(({ sizeBytes }) => sizeBytes > limit);
      if (tooBig) {
        shell.open({
          kind: 'confirm',
          title: 'Your files are too powerful',
          text: `"${tooBig.name}" is ${bytes(tooBig.sizeBytes)}. The limit is ${Math.round(limit / 1024 / 1024)}MB per file. Upgrade to Nitro to share up to 500MB per file.`,
          action: 'Get Nitro',
          run: () => shell.go('/store')
        });
      }
      const next = await Promise.all(picked.filter(({ sizeBytes }) => sizeBytes <= limit).map(attach));
      setFiles((current) => [...current, ...next].slice(0, 10));
    },
    [limit, shell]
  );
  useEffect(() => {
    if (!brought.length) return;
    const urls = brought;
    bring([]);
    void Promise.all(urls.map(fileAt)).then((list) => add(list.filter((file) => file !== null)));
  }, [add]);
  useImperativeHandle(ref, () => ({
    addFiles: (list) =>
      void importToPhone(list.map((file) => ({ file, relativePath: file.name }))).then(({ files: done }) =>
        add(done)
      ),
    focus: () => field.current?.focus()
  }));

  const close = (): void => setTrigger(null);
  const look = (value: string, cursor: number): void => {
    const next = triggerAt(value, cursor);
    if (next?.kind !== trigger?.kind || next?.query !== trigger?.query) setActive(0);
    setTrigger(next);
  };
  const insert = (value: string): void => {
    const el = field.current;
    const at = el?.selectionStart ?? text.length;
    setText(text.slice(0, at) + value + text.slice(el?.selectionEnd ?? at));
    if (panel) return;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + value.length, at + value.length);
    });
  };
  const start = (command: Command, anchor?: Element | null): void => {
    setText('');
    close();
    if (command.name === 'poll' && !command.appId) shell.open({ kind: 'poll', channelId: channel.id });
    else if (command.name === 'gif' && !command.appId) openGifs(anchor ?? (field.current as Element));
    else if (!command.options.length) void runCommand(command, channel, {});
    else setSlash({ command, values: {} });
  };
  const pick = (item: Suggestion): void => {
    if (item.command) return start(item.command);
    if (!trigger) return;
    const cursor = field.current?.selectionStart ?? text.length;
    const next = text.slice(0, trigger.from) + item.insert + text.slice(cursor);
    setText(next);
    close();
    requestAnimationFrame(() => {
      const at = trigger.from + item.insert.length;
      field.current?.focus();
      field.current?.setSelectionRange(at, at);
    });
  };

  const submit = (extra?: MediaItem): void => {
    const known = /^\/(\w+)(?:\s+([\s\S]*))?$/.exec(text.trim());
    const command = known && commands.find(({ name }) => name === known[1].toLowerCase());
    if (command && !extra) {
      const first = command.options[0];
      if (
        command.options.length <= 1 &&
        (known?.[2] || !first?.required) &&
        command.name !== 'poll' &&
        command.name !== 'gif'
      ) {
        setText('');
        void runCommand(command, channel, first && known?.[2] ? { [first.name]: known[2] } : {});
      } else start(command);
      return;
    }
    const real = !extra && (realNumberIn(text) || openGap(text));
    if (real) return setProblem(real);
    const mayPingEveryone = !server || permissionsIn(server, myId(), channel).has('mention_everyone');
    const draft = {
      text: extra ? '' : resolveText(text, { server, channel, mayPingEveryone }),
      attachments: extra ? [extra] : files,
      replyToId: replyTo?.id,
      pingReply: ping
    };
    if (!isOnline())
      return setProblem('You’re offline. Your message could not be sent. Try again when you’re connected.');
    const reason = whyNotSend(channelOf(channel.id) ?? channel, draft);
    if (reason) {
      if (reason.kind === 'too_long')
        shell.open({
          kind: 'confirm',
          title: 'Your message is too long!',
          text: `Messages can be up to ${lengthLimit().toLocaleString('en-US')} characters${lengthLimit() < 4000 ? '. With Nitro you can send up to 4,000.' : '.'} Or send it as a file.`,
          action: 'Send as file',
          run: () => {
            const file = new File([text], 'message.txt', { type: 'text/plain' });
            void importToPhone([{ file, relativePath: file.name }]).then(({ files: done }) => {
              setText('');
              return add(done);
            });
          }
        });
      else if (reason.kind === 'blocked_word')
        setProblem(
          `Your message could not be sent because it contains content blocked by this server: "${reason.word}".`
        );
      else if (reason.kind === 'permission') setProblem('You do not have permission to send this here.');
      return;
    }
    send(channel.id, draft);
    if (!extra) {
      setText('');
      setFiles([]);
      close();
    }
    setProblem(null);
    setPing(true);
    onCancelReply();
    onSent();
  };

  const showWallet = async (): Promise<void> => {
    const url = await openShareWallet({
      audience: server
        ? `Everyone in #${channel.name} will see it`
        : `Only ${title.replace(/^@/, '')} will see it`,
      everybody: !!server
    });
    if (!url) return;
    // Words that were already typed belong to it.
    const words = realNumberIn(text) ? '' : text.trim();
    const draft = { text: words ? `${words}\n${url}` : url, attachments: [] };
    if (whyNotSend(channelOf(channel.id) ?? channel, draft))
      return setProblem('You do not have permission to send this here.');
    send(channel.id, draft);
    if (words) setText('');
    onSent();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (trigger && suggestions.length) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        event.preventDefault();
        return setActive((active + move + suggestions.length) % suggestions.length);
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        event.preventDefault();
        return pick(suggestions[Math.min(active, suggestions.length - 1)]);
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        return close();
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !shell.narrow) {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape' && replyTo) {
      event.stopPropagation();
      onCancelReply();
    } else if (event.key === 'ArrowUp' && !text) {
      event.preventDefault();
      onEditLast();
    } else if ((event.ctrlKey || event.metaKey) && /^[biu]$/i.test(event.key)) {
      event.preventDefault();
      const el = event.currentTarget;
      const [from, to] = [el.selectionStart, el.selectionEnd];
      const mark = { b: '**', i: '*', u: '__' }[event.key.toLowerCase() as 'b'];
      setText(`${text.slice(0, from)}${mark}${text.slice(from, to)}${mark}${text.slice(to)}`);
      requestAnimationFrame(() => el.setSelectionRange(from + mark.length, to + mark.length));
    }
  };

  const title =
    channel.kind === 'dm'
      ? `@${userOf(othersIn(channel)[0] ?? '').name}`
      : channel.kind === 'group'
        ? channel.name || 'the group'
        : channel.kind === 'thread'
          ? `"${channel.name}"`
          : `#${channel.name}`;
  const left = lengthLimit() - text.length;
  const list = trigger && suggestions.length > 0 && !slash;
  const heading = {
    '@': 'Members',
    '#': 'Text channels',
    ':': `Emoji matching ${trigger?.query}`,
    '/': 'Commands'
  }[trigger?.kind ?? '@'];
  const canSend = !!text.trim() || files.length > 0;
  const upload = (): void => void pickFiles({ multiple: true, max: 10, title: 'Upload files' }).then(add);

  return (
    <div className='relative shrink-0 px-2 pb-2'>
      {list && (
        <SuggestionList
          items={suggestions}
          active={active}
          title={heading}
          onPick={pick}
          onHover={setActive}
        />
      )}
      {problem && (
        <div
          role='alert'
          className='mb-1 flex items-center gap-2 rounded-lg bg-[#d22d39]/15 px-3 py-2 text-[14px] text-(--d-critical)'
        >
          <span className='flex-1'>{problem}</span>
          <button type='button' aria-label='Dismiss' onClick={() => setProblem(null)}>
            <X size={16} />
          </button>
        </div>
      )}
      {replyTo && (
        <div
          className={cn(
            'flex h-9 items-center gap-3 border border-b-0 border-(--d-line) bg-(--d-low) px-4 text-[14px] text-(--d-subtle)',
            shell.narrow ? 'mb-1 rounded-lg border-b' : 'rounded-t-lg'
          )}
        >
          <span className='min-w-0 flex-1 truncate'>
            Replying to <b className='font-semibold text-(--d-strong)'>{nameIn(server, replyTo.authorId)}</b>
          </span>
          {replyTo.authorId !== myId() && (
            <button
              type='button'
              aria-pressed={ping}
              className={cn('font-bold', ping ? 'text-(--d-link)' : 'text-(--d-muted)')}
              onClick={() => setPing(!ping)}
            >
              @ {ping ? 'ON' : 'OFF'}
            </button>
          )}
          <button
            type='button'
            aria-label='Cancel reply'
            className='text-(--d-subtle) hover:text-(--d-strong)'
            onClick={onCancelReply}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {helping && helps && (
        <HelperPanel
          app='discord'
          talk={channel.id}
          version={messagesIn(channel.id).at(-1)?.id}
          tone='[--ai:#5865f2] [--ai-on:#fff] dark:[--ai:#949cf7] dark:[--ai-on:#1a1a1e]'
          text={text}
          write={setText}
          onClose={() => setHelping(false)}
          className='mb-2 max-h-[52cqh] overflow-y-auto rounded-lg bg-(--d-low) px-4 py-3'
        />
      )}
      {slash ? (
        <SlashForm
          key={slash.command.name}
          command={slash.command}
          server={server}
          channel={channel}
          onClose={() => setSlash(null)}
          onRun={(values) => {
            setSlash(null);
            if (slash.command.name === 'msg' && !slash.command.appId) {
              const target = dmWith(values.user);
              send(target.id, { text: values.message });
              shell.go(`/channels/@me/${target.id}`);
            } else void runCommand(slash.command, channel, values);
            onSent();
          }}
        />
      ) : (
        <div
          className={cn(
            'border-(--d-line) @max-[44rem]:border-0',
            !shell.narrow && 'border bg-(--d-composer)',
            !shell.narrow && (replyTo ? 'rounded-b-lg' : 'rounded-lg')
          )}
        >
          {files.length > 0 && (
            <ul className='flex gap-4 overflow-x-auto border-b border-(--d-line) p-3'>
              {files.map((file) => (
                <li
                  key={file.id}
                  className='relative flex w-[200px] shrink-0 flex-col rounded-lg bg-(--d-lower) p-2 @max-[44rem]:w-[132px]'
                >
                  <div className='grid h-[150px] place-items-center overflow-hidden rounded-[4px] @max-[44rem]:h-[88px]'>
                    {file.kind === 'file' || file.kind === 'audio' ? (
                      <FileIcon size={52} strokeWidth={1.2} className='text-(--d-muted)' />
                    ) : (
                      <Media item={file} className='size-full object-contain' />
                    )}
                  </div>
                  <div className='mt-2 truncate text-[14px]'>{file.name}</div>
                  <button
                    type='button'
                    aria-label={`Remove ${file.name}`}
                    className='absolute top-1 right-1 grid size-8 place-items-center rounded-lg border border-(--d-line) bg-(--d-high) text-(--d-critical)'
                    onClick={() => setFiles(files.filter(({ id }) => id !== file.id))}
                  >
                    <Trash2 size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className='flex items-end gap-2 @min-[44rem]:gap-0'>
            <DropMenu
              label='Add'
              side='top'
              align='start'
              items={[
                { label: 'Upload a File', icon: <PlusCircleIcon size={18} />, onSelect: upload },
                server &&
                  channel.kind !== 'thread' && {
                    label: 'Create Thread',
                    icon: <ThreadIcon size={18} />,
                    onSelect: () => shell.open({ kind: 'thread', channelId: channel.id })
                  },
                {
                  label: 'Create Poll',
                  icon: <PollIcon size={18} />,
                  onSelect: () => shell.open({ kind: 'poll', channelId: channel.id })
                },
                {
                  label: 'Share Wallet',
                  icon: <Wallet size={18} />,
                  onSelect: () => void showWallet()
                },
                helps && {
                  label: 'Write with AI',
                  icon: <Mark size={18} />,
                  onSelect: () => setHelping(true)
                },
                {
                  label: 'Use Commands',
                  hint: '/',
                  onSelect: () => {
                    setText('/');
                    setTrigger({ kind: '/', query: '', from: 0 });
                    requestAnimationFrame(() => field.current?.focus());
                  }
                }
              ]}
              trigger={
                <button
                  type='button'
                  aria-label='Add files, polls and more'
                  className={cn(
                    'grid shrink-0 place-items-center text-(--d-subtle) hover:text-(--d-strong)',
                    shell.narrow ? 'size-10 rounded-full bg-(--d-active)' : 'h-[54px] w-14'
                  )}
                >
                  <PlusCircleIcon size={shell.narrow ? 22 : 24} />
                </button>
              }
            />
            <div
              className={cn(
                'flex min-w-0 flex-1 items-end',
                shell.narrow && 'rounded-[20px] border border-(--d-line) bg-(--d-composer) pl-3.5'
              )}
            >
              <textarea
                ref={field}
                rows={1}
                value={text}
                aria-label={`Message ${title}`}
                placeholder={`Message ${title}`}
                className={cn(
                  'max-h-[50cqh] min-w-0 flex-1 resize-none bg-transparent text-[16px] leading-[1.375rem] text-(--d-text) outline-none placeholder:truncate placeholder:whitespace-nowrap placeholder:text-(--d-placeholder)',
                  shell.narrow ? 'py-[9px]' : 'py-4'
                )}
                onChange={(event) => {
                  setText(event.target.value);
                  look(event.target.value, event.target.selectionStart);
                }}
                onPointerDown={() => setPanel(null)}
                onSelect={(event) => look(event.currentTarget.value, event.currentTarget.selectionStart)}
                onBlur={() => setTimeout(close, 120)}
                onKeyDown={onKeyDown}
                onPaste={(event) => {
                  const pasted = [...event.clipboardData.files];
                  if (!pasted.length) return;
                  event.preventDefault();
                  void importToPhone(pasted.map((file) => ({ file, relativePath: file.name }))).then(
                    ({ files: done }) => add(done)
                  );
                }}
              />
              {left < 200 && (
                <span
                  className={cn(
                    'px-1 pb-4 text-[12px] tabular-nums',
                    left < 0 ? 'text-(--d-critical)' : 'text-(--d-muted)'
                  )}
                >
                  {left}
                </span>
              )}
              <div
                className={cn(
                  'flex shrink-0 items-center',
                  shell.narrow ? 'h-10 pr-1' : 'h-[54px] gap-1 pr-2'
                )}
              >
                {shell.narrow ? (
                  <IconButton
                    label={panel ? 'Keyboard' : 'Emoji and GIFs'}
                    onClick={() => {
                      setPanel(panel ? null : 'emoji');
                      if (panel) field.current?.focus();
                    }}
                  >
                    {panel ? <Keyboard size={22} /> : <SmileIcon size={22} />}
                  </IconButton>
                ) : (
                  <>
                    <IconButton label='GIF' onClick={(event) => openGifs(event.currentTarget)}>
                      <GifIcon size={24} />
                    </IconButton>
                    <EmojiPicker
                      side='top'
                      align='end'
                      keepOpen
                      onPick={insert}
                      trigger={
                        <button
                          type='button'
                          aria-label='Emoji'
                          className='grid size-8 place-items-center rounded-lg text-(--d-subtle) hover:bg-(--d-hover) hover:text-(--d-strong)'
                        >
                          <SmileIcon size={24} />
                        </button>
                      }
                    />
                  </>
                )}
              </div>
            </div>
            {shell.narrow && canSend && (
              <button
                type='button'
                aria-label='Send'
                className='grid size-10 shrink-0 place-items-center rounded-full bg-[#5865f2] text-white active:bg-[#4752c4]'
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => submit()}
              >
                <SendIcon size={20} />
              </button>
            )}
          </div>
        </div>
      )}
      <Status channel={channel} server={server} />
      {shell.narrow && panel && (
        <div className='-mx-2 -mb-2 flex h-[min(336px,46cqh)] flex-col border-t border-(--d-line) bg-(--d-low)'>
          <div className='mx-3 mt-2.5 flex rounded-lg bg-(--d-active) p-0.5' role='tablist'>
            {(['emoji', 'gif'] as const).map((id) => (
              <button
                key={id}
                type='button'
                role='tab'
                aria-selected={panel === id}
                className='h-8 flex-1 rounded-md text-[14px] font-semibold text-(--d-subtle) aria-selected:bg-[#97979f]/30 aria-selected:text-(--d-strong)'
                onClick={() => setPanel(id)}
              >
                {id === 'emoji' ? 'Emoji' : 'GIFs'}
              </button>
            ))}
          </div>
          <div className='min-h-0 flex-1'>
            {panel === 'emoji' ? (
              <EmojiPicker
                cell={44}
                placeholder='Find the perfect emoji'
                className='h-full! w-full! rounded-none! border-0! bg-transparent! text-(--d-text)!'
                onPick={insert}
              />
            ) : (
              <GifPicker
                fill
                onPick={(item) => {
                  setPanel(null);
                  submit(item);
                }}
              />
            )}
          </div>
        </div>
      )}
      <Pop
        open={gifs !== null}
        anchor={gifs?.anchor ?? null}
        onClose={() => setGifs(null)}
        side='top'
        align='end'
        label='GIFs'
        className='max-w-[calc(100cqw-16px)]'
      >
        <GifPicker
          initial={gifs?.query}
          onPick={(item) => {
            setGifs(null);
            submit(item);
          }}
        />
      </Pop>
    </div>
  );
}

/** Who is typing, and how long slow mode still holds. */
function Status({ channel, server }: { channel: Channel; server?: Server }): React.JSX.Element {
  const now = useNow(SECOND);
  const pending = talk.use((s) => ({ list: s.pending[channel.id] })).list;
  const thinking = live.use((s) => ({ list: s.typing[channel.id] })).list;
  useMessages(channel.id);
  const ids = [
    ...new Set([
      ...typingAt(pending ?? [], now),
      ...(thinking ?? []).filter(({ until }) => until > now).map(({ userId }) => userId)
    ])
  ].filter((id) => relationTo(id) !== 'blocked');
  const wait = channel.slowmodeSec ? slowmodeLeft(channel, now) : 0;
  const names = ids.map((id) => nameIn(server, id));
  return (
    <div
      className='flex h-6 items-center gap-1 px-2 text-[14px] leading-none text-(--d-text)'
      aria-live='polite'
    >
      {ids.length > 0 && (
        <>
          <TypingDots />
          <span className='ml-1 min-w-0 truncate'>
            {names.length > 3 ? (
              'Several people are typing…'
            ) : (
              <>
                {names.map((name, i) => (
                  <span key={i}>
                    {i > 0 && (i === names.length - 1 ? ' and ' : ', ')}
                    <b className='font-bold'>{name}</b>
                  </span>
                ))}{' '}
                {names.length > 1 ? 'are' : 'is'} typing…
              </>
            )}
          </span>
        </>
      )}
      {!!channel.slowmodeSec && (
        <span className='ml-auto shrink-0 text-[12px] text-(--d-muted)'>
          {wait ? `Slowmode: ${Math.ceil(wait / SECOND)}s` : 'Slowmode is enabled.'}
        </span>
      )}
    </div>
  );
}

function SlashForm({
  command,
  server,
  channel,
  onClose,
  onRun
}: {
  command: Command;
  server?: Server;
  channel: Channel;
  onClose: () => void;
  onRun: (values: Record<string, string>) => void;
}): React.JSX.Element {
  const [values, setValues] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const members = server ? Object.keys(server.members) : othersIn(channel);
  const run = (): void => {
    const out: Record<string, string> = {};
    for (const option of command.options) {
      const value = values[option.name]?.trim();
      if (!value) {
        if (option.required) return setMissing(option.name);
        continue;
      }
      if (option.type === 'user') {
        const wanted = value.replace(/^@/, '').toLowerCase();
        const id = members.find(
          (m) => userOf(m).username.toLowerCase() === wanted || nameIn(server, m).toLowerCase() === wanted
        );
        if (!id) return setMissing(option.name);
        out[option.name] = id;
      } else out[option.name] = value;
    }
    onRun(out);
  };
  return (
    <form
      className='rounded-lg border border-(--d-line) bg-(--d-composer) p-3'
      onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), onClose())}
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <div className='mb-2 flex items-center gap-2 text-[14px]'>
        <b className='text-[16px] text-(--d-strong)'>/{command.name}</b>
        <span className='min-w-0 flex-1 truncate text-(--d-muted)'>{command.description}</span>
        <button type='button' aria-label='Cancel command' onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className='flex flex-wrap items-start gap-2'>
        {command.options.map((option, i) => (
          <label
            key={option.name}
            className={cn(
              'flex min-w-[140px] flex-1 items-stretch overflow-hidden rounded-[4px] border text-[14px]',
              missing === option.name ? 'border-(--d-critical)' : 'border-(--d-line-normal)'
            )}
          >
            <span className='grid place-items-center bg-(--d-active) px-2 font-medium text-(--d-subtle)'>
              {option.name}
            </span>
            <input
              autoFocus={i === 0}
              value={values[option.name] ?? ''}
              list={option.type === 'user' ? 'discord-members' : undefined}
              placeholder={option.required ? option.description : 'optional'}
              className='h-9 min-w-0 flex-1 bg-transparent px-2 text-[15px] outline-none placeholder:text-(--d-placeholder)'
              onChange={(event) => {
                setMissing(null);
                setValues({ ...values, [option.name]: event.target.value });
              }}
            />
          </label>
        ))}
        <Button size='sm' type='submit' className='h-9'>
          Send
        </Button>
      </div>
      {missing && (
        <p role='alert' className='mt-2 text-[13px] text-(--d-critical)'>
          {command.options.find(({ name }) => name === missing)?.type === 'user'
            ? 'Pick somebody who is in this server.'
            : 'This option is required.'}
        </p>
      )}
      <datalist id='discord-members'>
        {members.slice(0, 80).map((id) => (
          <option key={id} value={userOf(id).username} />
        ))}
      </datalist>
    </form>
  );
}
