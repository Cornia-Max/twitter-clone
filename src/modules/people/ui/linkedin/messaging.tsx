import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  ArchiveRestore,
  MailOpen,
  Paperclip,
  PenLine,
  Smile,
  Star,
  Trash2,
  WalletMinimal,
  X
} from 'lucide-react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { isOnline, openUrl, toast, useOnScreen } from '@/os/api';
import { EmojiPicker } from '@/ui/emoji-picker';
import { pickFiles } from '@/ui/file-picker';
import { bytes, timeAgo, timeOfDay } from '@/ui/format';
import { Media } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { Menu } from '@/ui/menu';
import { HelperPanel, Mark, useHelperOn } from '@/ui/helper';
import { openShareWallet, PayCards, realNumberIn } from '@/ui/pay';
import { SimMark } from '@/ui/sim-mark';
import { getActor } from '@/world/actors';
import { openGap } from '@/world/helper';
import { applicationOf, linkedin, ME, memberOf, threads } from '../../engine/state';
import { deleteThread, markRead, reachable, send, unreadIn, updateThread } from '../../engine/threads';
import { searchPeople } from '../../engine/network';
import {
  Button,
  Card,
  Chip,
  Empty,
  Face,
  Field,
  Go,
  look,
  NameLine,
  Rich,
  RoundButton,
  Silent,
  Small,
  SubBar,
  useNav,
  useWho
} from './kit';
import { Dots } from './post';
import type { Id } from '@/contracts/common';
import type { Message, Thread } from '../../engine/types';

type Filter = 'all' | 'unread' | 'jobs' | 'starred' | 'archived';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Focused' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'unread', label: 'Unread' },
  { id: 'starred', label: 'Starred' },
  { id: 'archived', label: 'Archived' }
];

export function Messaging({ id }: { id?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const writing = id === 'compose';
  const open = !!id;
  return (
    <div className='mx-auto flex h-full max-w-[1128px] @3xl:px-4 @3xl:py-6 @7xl:px-0'>
      <Card className='flex min-w-0 flex-1 overflow-hidden'>
        <div
          className={cn(
            'flex min-w-0 flex-col border-(--li-line) @3xl:w-[320px] @3xl:shrink-0 @3xl:border-r',
            open ? 'hidden @3xl:flex' : 'w-full'
          )}
        >
          <SubBar title='Messaging'>
            <RoundButton aria-label='Compose message' onClick={() => navigate('/messaging/compose')}>
              <PenLine size={22} />
            </RoundButton>
          </SubBar>
          <div className='hidden h-12 items-center justify-between border-b border-(--li-line) pr-1 pl-4 @3xl:flex'>
            <h1 className='text-[16px] font-semibold'>Messaging</h1>
            <RoundButton aria-label='Compose message' onClick={() => navigate('/messaging/compose')}>
              <PenLine size={20} />
            </RoundButton>
          </div>
          <Inbox current={id} />
        </div>
        <div className={cn('min-w-0 flex-1 flex-col', open ? 'flex' : 'hidden @3xl:flex')}>
          {writing ? (
            <Compose />
          ) : id && getActor(id) ? (
            <Conversation key={id} id={id} />
          ) : (
            <Empty
              art='letter'
              title='Select a message'
              text='Choose from your conversations, or write to somebody new.'
            >
              <Button look='line' onClick={() => navigate('/messaging/compose')}>
                Send a message
              </Button>
            </Empty>
          )}
        </div>
      </Card>
    </div>
  );
}

function Inbox({ current }: { current?: string }): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('all');
  const [words, setWords] = useState('');
  const all = threads.use((s) => Object.values(s.byId));
  const list = all
    .filter((t) => t.messages.length > 0)
    .filter((t) => (filter === 'archived' ? t.archived : !t.archived))
    .filter((t) => filter !== 'unread' || unreadIn(t) > 0)
    .filter((t) => filter !== 'starred' || t.starred)
    .filter((t) => filter !== 'jobs' || applicationOf(t.id))
    .filter((t) => {
      const wanted = words.trim().toLowerCase();
      return (
        !wanted ||
        getActor(t.id)?.name.toLowerCase().includes(wanted) ||
        t.messages.some((m) => m.text.toLowerCase().includes(wanted))
      );
    })
    .sort((a, b) => b.messages.at(-1)!.at - a.messages.at(-1)!.at);
  return (
    <>
      <div className='p-2'>
        <input
          value={words}
          aria-label='Search messages'
          placeholder='Search messages'
          className='h-9 w-full rounded-[4px] bg-(--li-field) px-3 text-[14px] outline-none placeholder:text-(--li-soft)'
          onChange={({ target }) => setWords(target.value)}
        />
        <div className={cn('mt-2 flex gap-1.5 overflow-x-auto', look.hideBar)}>
          {FILTERS.map(({ id, label }) => (
            <Chip key={id} on={id === filter} onClick={() => setFilter(id)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>
      <ul className='min-h-0 flex-1 overflow-y-auto'>
        {list.map((t) => (
          <Line key={t.id} thread={t} on={t.id === current} />
        ))}
        {!list.length && (
          <Empty
            art='letter'
            title={words ? 'No messages found' : 'No messages yet'}
            text={words ? undefined : 'Reach out and start a conversation. Great things might happen.'}
          />
        )}
      </ul>
    </>
  );
}
function Line({ thread: t, on }: { thread: Thread; on: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  const { name } = useWho(t.id);
  const now = useNow(MINUTE);
  const last = t.messages.at(-1)!;
  const unread = unreadIn(t);
  return (
    <li>
      <button
        type='button'
        aria-current={on}
        className={cn(
          'flex w-full items-center gap-2 border-b border-(--li-line) py-3 pr-3 pl-3 text-left hover:bg-(--li-hover)',
          on && 'border-l-4 border-l-(--li-green) bg-(--li-blue-wash) pl-2'
        )}
        onClick={() => navigate(`/messaging/${t.id}`)}
      >
        <Face id={t.id} size={56} />
        <span className='min-w-0 flex-1'>
          <span className='flex items-baseline justify-between gap-2'>
            <span className={cn('truncate text-[16px] leading-6', unread && 'font-semibold')}>{name}</span>
            <Small className='shrink-0'>{timeAgo(last.at, { style: 'chat', now })}</Small>
          </span>
          <span className='flex items-center gap-2'>
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-[14px] leading-5',
                unread ? 'font-semibold' : 'text-(--li-soft)'
              )}
            >
              {last.from === 'player' && 'You: '}
              {last.text || last.files?.[0]?.name}
            </span>
            {t.starred && <Star size={14} className='shrink-0 fill-(--li-gold) text-(--li-gold)' />}
            {unread > 0 && (
              <span className='grid h-5 min-w-5 place-items-center rounded-full bg-(--li-blue) px-1 text-[12px] font-semibold text-(--li-on-blue)'>
                {unread}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

function Conversation({ id }: { id: Id }): React.JSX.Element {
  const { navigate, back } = useNav();
  const who = useWho(id);
  const thread = threads.use((s) => s.byId[id]);
  const now = useNow(SECOND);
  const end = useRef<HTMLDivElement>(null);
  const { premium, connections } = linkedin.use((s) => ({ premium: s.premium, connections: s.connections }));
  const application = applicationOf(id);
  const messages = thread?.messages ?? [];
  const typing = (thread?.typingUntil ?? 0) > now;
  const way = reachable(id);
  const onScreen = useOnScreen('linkedin');
  useEffect(() => {
    if (!onScreen) return;
    markRead(id);
    end.current?.scrollIntoView({ block: 'end' });
  }, [id, messages.length, typing, onScreen]);
  const lastMine = messages.findLast(({ from }) => from === 'player');
  return (
    <>
      <header className='flex min-h-14 shrink-0 items-center gap-1 border-b border-(--li-line) bg-(--li-bar) py-1 pr-2 pl-1 @3xl:pl-4'>
        <RoundButton aria-label='Back' className='@3xl:hidden' onClick={back}>
          <svg viewBox='0 0 24 24' width={24} fill='none' stroke='currentColor' strokeWidth={2} aria-hidden>
            <path d='M20 12H5m6-7-7 7 7 7' />
          </svg>
        </RoundButton>
        <div className='min-w-0 flex-1'>
          <NameLine id={id} sim className='text-[16px]' />
          <Small className='truncate'>{typing ? 'Typing…' : who.headline}</Small>
        </div>
        {application && (
          <Button
            look='line'
            className='hidden @xl:inline-flex'
            onClick={() => navigate(`/hiring/jobs/${application.jobId}/applicants/${application.id}`)}
          >
            Application
          </Button>
        )}
        <Menu
          align='end'
          trigger={
            <RoundButton aria-label='Conversation options'>
              <Dots />
            </RoundButton>
          }
          items={[
            { label: 'View profile', icon: <Face id={id} size={18} />, onSelect: () => navigate(who.path) },
            ...(application
              ? [
                  {
                    label: 'View application',
                    icon: <PenLine size={18} />,
                    onSelect: () => navigate(`/hiring/jobs/${application.jobId}/applicants/${application.id}`)
                  }
                ]
              : []),
            {
              label: thread?.starred ? 'Remove star' : 'Star',
              icon: <Star size={18} />,
              onSelect: () => updateThread(id, { starred: !thread?.starred })
            },
            {
              label: 'Mark as unread',
              icon: <MailOpen size={18} />,
              disabled: !messages.some(({ from }) => from === 'actor'),
              onSelect: () => {
                navigate('/messaging');
                const last = messages.findLast(({ from }) => from === 'actor');
                if (last) setTimeout(() => updateThread(id, { readAt: last.at - 1 }));
              }
            },
            {
              label: thread?.archived ? 'Restore' : 'Archive',
              icon: thread?.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />,
              onSelect: () => {
                updateThread(id, { archived: !thread?.archived });
                navigate('/messaging');
              }
            },
            {
              label: 'Delete conversation',
              icon: <Trash2 size={18} />,
              danger: true,
              onSelect: () => {
                deleteThread(id);
                navigate('/messaging');
              }
            }
          ]}
        />
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='border-b border-(--li-line) p-4'>
          <Go to={who.path} label={who.name}>
            <Face id={id} size={72} />
          </Go>
          <div className='mt-1'>
            <NameLine id={id} className='text-[16px]' />
            <p className='text-[14px] leading-5'>{who.headline}</p>
            {memberOf(id)?.investor && <Small className='mt-1'>{memberOf(id)?.investor?.firm}</Small>}
          </div>
        </div>
        {thread?.subject && <p className='px-4 pt-3 text-[16px] font-semibold'>{thread.subject}</p>}
        {thread?.inmail && <Small className='px-4 pt-1'>InMail</Small>}
        <ol className='space-y-1 py-3'>
          {messages.map((m, i) => (
            <Bubble key={m.id} message={m} before={messages[i - 1]} id={id} now={now} />
          ))}
        </ol>
        {lastMine && lastMine === messages.at(-1) && (thread?.seenAt ?? 0) >= lastMine.at && (
          <p className='flex justify-end px-4 pb-2' title={`Seen by ${who.name}`}>
            <Face id={id} size={16} />
          </p>
        )}
        {typing && (
          <p className='flex items-center gap-2 px-4 pb-3 text-[14px] text-(--li-soft)' role='status'>
            <Face id={id} size={24} /> {who.name.split(' ')[0]} is typing…
          </p>
        )}
        <Silent what='Nobody can answer' />
        <div ref={end} />
      </div>
      {way === 'premium' ? (
        <div className='border-t border-(--li-line) p-4 text-center'>
          <p className='text-[14px] leading-5'>
            {premium
              ? 'You have no InMail credits left this month.'
              : `Message ${who.name.split(' ')[0]} with Premium, or connect first.`}
          </p>
          <div className='mt-3 flex justify-center gap-2'>
            <Button look='grey' onClick={() => navigate(who.path)}>
              Connect
            </Button>
            <Button look='gold' onClick={() => navigate('/premium')}>
              {premium ? 'See plans' : 'Try Premium'}
            </Button>
          </div>
        </div>
      ) : (
        <Writer id={id} inmail={way === 'inmail' && !thread?.inmail && !connections[id]} />
      )}
    </>
  );
}
function Bubble({
  message: m,
  before,
  id,
  now
}: {
  message: Message;
  before?: Message;
  id: Id;
  now: number;
}): React.JSX.Element {
  const from = m.from === 'player' ? ME : id;
  const { name } = useWho(from);
  const day = new Date(m.at).toDateString() !== (before && new Date(before.at).toDateString());
  const head = day || before?.from !== m.from || m.at - before.at > 10 * MINUTE;
  return (
    <li>
      {day && (
        <p className='flex items-center gap-3 px-4 py-2 text-[12px] font-semibold text-(--li-soft) uppercase before:h-px before:flex-1 before:bg-(--li-line) after:h-px after:flex-1 after:bg-(--li-line)'>
          {new Date(m.at).toDateString() === new Date(now).toDateString()
            ? 'Today'
            : new Date(m.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'long' })}
        </p>
      )}
      <div className={cn('flex gap-2 px-4', head && 'pt-2')}>
        <span className='w-10 shrink-0'>{head && <Face id={from} size={40} />}</span>
        <div className='min-w-0 flex-1'>
          {head && (
            <p className='flex items-center gap-1 text-[14px] leading-5'>
              <b className='font-semibold'>{name}</b>
              {m.provenance === 'simulated' && <SimMark provenance='simulated' />}
              <span className='text-[12px] text-(--li-soft)'>· {timeOfDay(m.at)}</span>
            </p>
          )}
          <p className='text-[14px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap'>
            <Rich text={m.text} />
          </p>
          <PayCards
            text={m.text}
            authorId={m.from === 'player' ? undefined : id}
            at={m.at}
            look='linkedin'
            place={{ app: 'linkedin', ref: id }}
            className='my-1.5'
          />
          {m.files?.map((f) => (
            <Media
              key={f.url}
              className={
                mimeOf(f.name).startsWith('image/') ? 'mt-1.5 max-h-72 max-w-full rounded-lg' : 'mt-1'
              }
              item={{
                id: f.url,
                kind: mimeOf(f.name).startsWith('image/') ? 'image' : 'file',
                url: f.url,
                name: f.name,
                sizeBytes: f.sizeBytes,
                provenance: m.provenance
              }}
              onClick={f.url.startsWith('http') ? () => openUrl(f.url) : undefined}
            />
          ))}
        </div>
      </div>
    </li>
  );
}

function Writer({ id, inmail }: { id: Id; inmail: boolean }): React.JSX.Element {
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [files, setFiles] = useState<NonNullable<Message['files']>>([]);
  const credits = linkedin.use((s) => s.premium?.inmails ?? 0);
  const { navigate } = useNav();
  const helps = useHelperOn();
  const [helping, setHelping] = useState(false);
  const { last } = threads.use((s) => ({ last: s.byId[id]?.messages.at(-1)?.id }));
  const submit = (): void => {
    if (!text.trim() && !files.length) return;
    const real = realNumberIn(text) || openGap(text);
    if (real) return toast(real);
    if (!isOnline()) return toast('You’re offline. Your message was not sent.');
    const result = send(id, text, { ...(inmail && subject.trim() && { subject: subject.trim() }), files });
    if (!result.ok) return navigate('/premium');
    setText('');
    setFiles([]);
  };
  const tool = 'grid size-9 place-items-center rounded-full text-(--li-button) hover:bg-(--li-hover)';
  return (
    <>
      {helping && helps && (
        <HelperPanel
          app='linkedin'
          talk={id}
          version={last}
          tone='[--ai:var(--li-blue)] [--ai-on:var(--li-on-blue)]'
          text={text}
          write={setText}
          onClose={() => setHelping(false)}
          className='max-h-[52cqh] shrink-0 overflow-y-auto border-t border-(--li-line) bg-(--li-bar) px-4 pt-3 pb-2'
        />
      )}
      <form
        className='shrink-0 border-t border-(--li-line) bg-(--li-bar)'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {inmail && (
          <div className='flex items-center gap-2 border-b border-(--li-line) px-3 py-2 text-[14px]'>
            <input
              value={subject}
              aria-label='Subject'
              placeholder='Subject (optional)'
              className='min-w-0 flex-1 bg-transparent outline-none'
              onChange={({ target }) => setSubject(target.value)}
            />
            <Small className='shrink-0'>Uses 1 of {credits} InMail credits</Small>
          </div>
        )}
        <div className='p-3 pb-1'>
          <textarea
            rows={2}
            value={text}
            aria-label='Write a message'
            placeholder='Write a message…'
            className='field-sizing-content max-h-52 min-h-[60px] w-full resize-none rounded-[8px] bg-(--li-field) px-3 py-2 text-[14px] leading-5 outline-none placeholder:text-(--li-soft)'
            onChange={({ target }) => setText(target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || matchMedia('(pointer: coarse)').matches) return;
              event.preventDefault();
              submit();
            }}
          />
          {files.map((f) => (
            <p
              key={f.url}
              className='mt-1 flex items-center gap-2 rounded bg-(--li-box) px-2 py-1 text-[12px]'
            >
              <Paperclip size={14} /> <span className='min-w-0 flex-1 truncate'>{f.name}</span>
              {f.sizeBytes ? bytes(f.sizeBytes) : ''}
              <button
                type='button'
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles(files.filter((x) => x !== f))}
              >
                <X size={16} />
              </button>
            </p>
          ))}
        </div>
        <div className='flex items-center px-2 pb-2'>
          <button
            type='button'
            aria-label='Attach a file'
            className={tool}
            onClick={() =>
              void pickFiles({ multiple: true, title: 'Attach a file' }).then((picked) =>
                setFiles((old) => [
                  ...old,
                  ...picked.map(({ name, url, sizeBytes }) => ({ name, url, sizeBytes }))
                ])
              )
            }
          >
            <Paperclip size={20} />
          </button>
          <button
            type='button'
            aria-label='Share wallet'
            className={tool}
            onClick={() =>
              void openShareWallet({ audience: 'Only the people in this chat will see it' }).then(
                (url) => url && setText((now) => (now.trim() ? `${now.trimEnd()} ${url}` : url))
              )
            }
          >
            <WalletMinimal size={20} />
          </button>
          <EmojiPicker
            keepOpen
            align='start'
            trigger={
              <button type='button' aria-label='Open emoji keyboard' className={tool}>
                <Smile size={20} />
              </button>
            }
            onPick={(emoji) => setText((t) => t + emoji)}
          />
          {helps && (
            <button
              type='button'
              className='ml-1 inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[14px] font-semibold text-(--li-button) hover:bg-(--li-hover)'
              onClick={() => setHelping(!helping)}
            >
              <Mark size={17} /> {text.trim() ? 'Rewrite with AI' : 'Write with AI'}
            </button>
          )}
          <Button type='submit' className='ml-auto' disabled={!text.trim() && !files.length}>
            Send
          </Button>
        </div>
      </form>
    </>
  );
}

function Compose(): React.JSX.Element {
  const { navigate } = useNav();
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Id[]>();
  const [busy, setBusy] = useState(false);
  const { connections } = linkedin.use((s) => ({ connections: s.connections }));
  const near = Object.keys(connections).filter((id) =>
    getActor(id)?.name.toLowerCase().includes(words.trim().toLowerCase())
  );
  const ids = [...new Set([...near, ...(found ?? [])])].slice(0, 30);
  return (
    <>
      <SubBar title='New message' />
      <h2 className='hidden border-b border-(--li-line) px-4 py-3 text-[16px] font-semibold @3xl:block'>
        New message
      </h2>
      <form
        className='flex items-end gap-2 p-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (!words.trim()) return;
          setBusy(true);
          void searchPeople(words)
            .then(setFound, () => toast('The search did not work. Try again.'))
            .finally(() => setBusy(false));
        }}
      >
        <Field
          label='To'
          placeholder='Type a name'
          autoFocus
          boxClass='flex-1'
          value={words}
          onChange={({ target }) => setWords(target.value)}
        />
        <Button type='submit' look='line' busy={busy}>
          Search all
        </Button>
      </form>
      <ul className='min-h-0 flex-1 overflow-y-auto'>
        {ids.map((id) => (
          <Target key={id} id={id} onPick={() => navigate(`/messaging/${id}`)} />
        ))}
        {!ids.length && (
          <Empty
            art='people'
            title={found ? 'Nobody found' : 'Who do you want to write to?'}
            text='Your connections appear while you type. “Search all” looks through all of LinkedIn.'
          />
        )}
      </ul>
    </>
  );
}
function Target({ id, onPick }: { id: Id; onPick: () => void }): React.JSX.Element {
  const { name, headline } = useWho(id);
  return (
    <li>
      <button
        type='button'
        className='flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-(--li-hover)'
        onClick={onPick}
      >
        <Face id={id} size={48} />
        <span className='min-w-0'>
          <b className='block truncate text-[14px]'>{name}</b>
          <Small className='truncate'>{headline}</Small>
        </span>
      </button>
    </li>
  );
}
