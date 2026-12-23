import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { History, ThumbsDown, ThumbsUp } from 'lucide-react';
import { RelativeTime } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { useMediaUrl } from '@/ui/media';
import { GrokIcon, Icon, IconButton, QuoteCard, to, useActions, useNav, XDialog, XMenu } from '../../../ui';
import { saveDraft, useMe, usePost } from '../../../engine';
import {
  ask,
  deleteChat,
  grokLeft,
  imagine,
  live,
  MODES,
  openChat,
  regenerate,
  renameChat,
  stopGrok,
  useGrokChats,
  voteTurn
} from '../../engine/grok';
import { SimLine } from '../parts';
import type { GrokChat, GrokTurn, Mode } from '../../engine/grok';
import type { MoreScreenProps } from '../../../ui';
import type { Id } from '@/contracts/common';

type Tab = 'ask' | 'imagine';

/** Grok inside X: questions, posts to explain, pictures. */
export default function Grok({ path }: MoreScreenProps): React.JSX.Element | null {
  const { navigate, close, layout } = useNav();
  const me = useMe();
  const query = useMemo(() => new URLSearchParams(path.split('?')[1]), [path]);
  const chatId = query.get('conversation') ?? undefined;
  const chats = useGrokChats();
  const chat = chats.find(({ id }) => id === chatId);
  const [tab, setTab] = useState<Tab>(query.get('tab') === 'imagine' ? 'imagine' : 'ask');
  const [history, setHistory] = useState(false);
  const [mode, setMode] = useState<Mode>('auto');
  const writing = live.use((s) => (chatId ? s.text[chatId] : undefined));
  const asked = useRef('');
  const postId = query.get('post') ?? undefined;
  const text = query.get('text') ?? undefined;

  const start = (question: string, about?: Id): void => {
    const id = openChat(question);
    if (!id) return;
    navigate(`${to.grok}?conversation=${id}`, { replace: true });
    void (tab === 'imagine' ? imagine(id, question) : ask(id, question, { mode, postId: about }));
  };
  // "Explain this post" starts by itself.
  useEffect(() => {
    if (!postId || asked.current === postId) return;
    asked.current = postId;
    start(text ?? 'Explain this post', postId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);
  if (!me) return null;

  const send = (question: string): void => {
    if (!chat) return start(question);
    void (tab === 'imagine' ? imagine(chat.id, question) : ask(chat.id, question, { mode }));
  };
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='grid h-[53px] shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2'>
        <span className='flex items-center'>
          {layout === 'narrow' && (
            <IconButton label='Back' onClick={close}>
              <Icon name='back' />
            </IconButton>
          )}
          {layout !== 'narrow' && (
            <span className='flex items-center gap-2 pl-2 text-xl font-bold'>
              <GrokIcon size={22} /> Grok
            </span>
          )}
        </span>
        <span role='tablist' aria-label='Grok' className='flex rounded-full bg-(--x-field) p-0.5'>
          {(['ask', 'imagine'] as const).map((id) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                'h-8 rounded-full px-4 text-[14px] font-semibold',
                tab === id ? 'bg-(--x-bg) shadow-sm' : 'text-(--x-dim)'
              )}
            >
              {id === 'ask' ? 'Ask' : 'Imagine'}
            </button>
          ))}
        </span>
        <span className='flex justify-end gap-1'>
          <IconButton label='History' onClick={() => setHistory(true)}>
            <History size={20} />
          </IconButton>
          <IconButton
            label='New chat'
            onClick={() => {
              setTab('ask');
              navigate(to.grok, { replace: true });
            }}
          >
            <Icon name='compose' />
          </IconButton>
        </span>
      </header>
      {chat ? (
        <Conversation chat={chat} writing={writing} drawing={tab === 'imagine'} mode={mode} />
      ) : (
        <Greeting tab={tab} onPick={send} />
      )}
      <Prompt
        key={chat?.id ?? 'new'}
        tab={tab}
        mode={mode}
        setMode={setMode}
        busy={writing !== undefined}
        onSend={send}
        onStop={() => chat && stopGrok(chat.id)}
      />
      <PastChats open={history} onClose={() => setHistory(false)} chats={chats} openId={chatId} />
    </div>
  );
}

const IDEAS: Record<Tab, string[]> = {
  ask: [
    'What’s happening in the world today?',
    'Write a post about what I’m working on',
    'What are people arguing about on X?'
  ],
  imagine: [
    'A tiny lighthouse in a storm, flat colours',
    'A logo for a coffee shop run by robots',
    'A mountain at night with a comet'
  ]
};

function Greeting({ tab, onPick }: { tab: Tab; onPick: (text: string) => void }): React.JSX.Element {
  return (
    <div className='flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5'>
      <span className='mb-4 flex items-center gap-2 text-[34px] font-semibold tracking-tight'>
        <GrokIcon size={34} /> {tab === 'ask' ? 'Grok' : 'Imagine'}
      </span>
      <p className='mb-6 text-center text-[17px] text-(--x-dim)'>
        {tab === 'ask' ? 'What do you want to know?' : 'Describe a picture. You can put it on a post.'}
      </p>
      <div className='flex w-full max-w-[520px] flex-col gap-2'>
        {IDEAS[tab].map((idea) => (
          <button
            key={idea}
            type='button'
            onClick={() => onPick(idea)}
            className='flex items-center justify-between gap-3 rounded-2xl border border-(--x-line) px-4 py-3 text-left transition-colors hover:bg-(--x-hover)'
          >
            {idea} <Icon name='up' size={16} className='rotate-45 text-(--x-dim)' />
          </button>
        ))}
      </div>
    </div>
  );
}

function Conversation({
  chat,
  writing,
  drawing,
  mode
}: {
  chat: GrokChat;
  writing?: string;
  drawing: boolean;
  mode: Mode;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.turns.length, writing]);
  return (
    <div
      ref={list}
      className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atEnd.current = scrollHeight - scrollTop - clientHeight < 80;
      }}
    >
      <div className='mx-auto flex max-w-[720px] flex-col gap-5 px-4 pt-2 pb-6'>
        {chat.turns.map((turn, i) => (
          <Turn key={turn.id} chatId={chat.id} turn={turn} last={i === chat.turns.length - 1} mode={mode} />
        ))}
        {writing !== undefined && (
          <div aria-live='polite'>
            {writing ? (
              <Markdown text={writing} className='text-[16px] leading-6' />
            ) : (
              <p className='flex items-center gap-2 text-(--x-dim)'>
                <GrokIcon size={18} className='animate-pulse' /> {drawing ? 'Drawing…' : 'Thinking…'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Turn({
  chatId,
  turn,
  last,
  mode
}: {
  chatId: Id;
  turn: GrokTurn;
  last: boolean;
  mode: Mode;
}): React.JSX.Element {
  const { navigate } = useNav();
  const { toast } = useActions();
  const post = usePost(turn.postId);
  const picture = useMediaUrl(turn.picture?.url);
  if (turn.role === 'user')
    return (
      <div className='flex flex-col items-end gap-2'>
        {post && (
          <div className='w-full max-w-[420px]'>
            <QuoteCard id={post.id} />
          </div>
        )}
        <p className='max-w-[85%] rounded-[20px] rounded-br-[6px] bg-(--x-field) px-4 py-2.5 text-[16px] leading-6 whitespace-pre-wrap'>
          {turn.text}
        </p>
      </div>
    );
  const attach = (text: string, media?: GrokTurn['picture']): void => {
    const draft = saveDraft({ text, media: media && [media] });
    navigate(to.compose({ draft }));
  };
  return (
    <div>
      {turn.text && <Markdown text={turn.text} className='text-[16px] leading-6' />}
      {turn.picture && (
        <img
          src={picture ?? ''}
          alt={turn.picture.alt ?? ''}
          className='max-h-[520px] w-full rounded-2xl border border-(--x-line) bg-(--x-field) object-contain'
          style={{ aspectRatio: `${turn.picture.width ?? 16} / ${turn.picture.height ?? 9}` }}
        />
      )}
      {turn.trouble && (
        <div role='alert' className='rounded-2xl bg-(--x-card) px-4 py-3'>
          <p>{turn.trouble}</p>
          {last && (
            <span className='mt-2 flex gap-4 text-(--x-accent)'>
              <button type='button' className='hover:underline' onClick={() => regenerate(chatId, mode)}>
                Try again
              </button>
              {turn.trouble.includes('limit') && (
                <button type='button' className='hover:underline' onClick={() => navigate(to.premium)}>
                  See Premium
                </button>
              )}
            </span>
          )}
        </div>
      )}
      {!turn.trouble && (
        <div className='mt-2 -ml-2 flex items-center text-(--x-dim)'>
          {turn.text && (
            <IconButton
              label='Copy'
              onClick={() =>
                void navigator.clipboard
                  .writeText(turn.text)
                  .then(() => toast('Copied to clipboard'))
                  .catch(() => toast('Your browser did not allow copying.'))
              }
            >
              <Icon name='copy' size={17} />
            </IconButton>
          )}
          {last && (
            <IconButton label='Regenerate' onClick={() => regenerate(chatId, mode)} disabled={!!turn.picture}>
              <Icon name='repost' size={17} />
            </IconButton>
          )}
          <IconButton
            label='Good answer'
            aria-pressed={turn.vote === 'up'}
            onClick={() => voteTurn(chatId, turn.id, 'up')}
            className={cn(turn.vote === 'up' && 'text-(--x-accent)')}
          >
            <ThumbsUp size={17} />
          </IconButton>
          <IconButton
            label='Bad answer'
            aria-pressed={turn.vote === 'down'}
            onClick={() => voteTurn(chatId, turn.id, 'down')}
            className={cn(turn.vote === 'down' && 'text-(--x-accent)')}
          >
            <ThumbsDown size={17} />
          </IconButton>
          <button
            type='button'
            className='ml-1 flex h-8 items-center gap-1.5 rounded-full border border-(--x-line-strong) px-3 text-[14px] font-bold text-(--x-text) hover:bg-(--x-press)'
            onClick={() =>
              turn.picture
                ? attach('', turn.picture)
                : attach(turn.text.replace(/[#*_`>]/g, '').slice(0, 280))
            }
          >
            <Icon name='compose' size={16} /> Post
          </button>
        </div>
      )}
    </div>
  );
}

function Prompt({
  tab,
  mode,
  setMode,
  busy,
  onSend,
  onStop
}: {
  tab: Tab;
  mode: Mode;
  setMode: (mode: Mode) => void;
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const { left } = grokLeft(tab === 'ask' ? 'grok' : 'imagine');
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = '0';
    element.style.height = `${Math.min(180, element.scrollHeight)}px`;
  }, [text]);
  const go = (): void => {
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <div className='mx-auto w-full max-w-[744px] shrink-0 px-3 pb-3'>
      <div className='rounded-[26px] border border-(--x-line-strong) bg-(--x-bg) p-2 focus-within:border-(--x-dim)'>
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label={tab === 'ask' ? 'Ask Grok' : 'Describe a picture'}
          placeholder={tab === 'ask' ? 'Ask anything' : 'Describe a picture'}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              go();
            }
          }}
          className='block w-full resize-none bg-transparent px-2.5 py-2 text-[16px] leading-6 outline-none placeholder:text-(--x-dim)'
        />
        <div className='flex items-center justify-between'>
          <span className='flex items-center gap-2'>
            {tab === 'ask' && (
              <XMenu
                label='Mode'
                sheet={false}
                align='start'
                trigger={
                  <button
                    type='button'
                    className='flex h-8 items-center gap-1 rounded-full px-3 text-[14px] font-semibold hover:bg-(--x-press)'
                  >
                    {MODES[mode].name} <Icon name='chevronDown' size={14} />
                  </button>
                }
                items={(Object.keys(MODES) as Mode[]).map((id) => ({
                  label: `${MODES[id].name}: ${MODES[id].text}`,
                  icon: <Icon name='check' size={18} className={cn(id !== mode && 'opacity-0')} />,
                  onSelect: () => setMode(id)
                }))}
              />
            )}
            <span className='text-[13px] text-(--x-dim)'>
              {left > 0 ? left < 6 && `${left} left` : 'Limit reached'}
            </span>
          </span>
          <button
            type='button'
            aria-label={busy ? 'Stop' : 'Send'}
            disabled={!busy && !text.trim()}
            onClick={busy ? onStop : go}
            className='grid size-9 place-items-center rounded-full bg-(--x-solid) text-(--x-on-solid) transition-opacity disabled:opacity-30'
          >
            {busy ? <span className='size-3 rounded-[2px] bg-current' /> : <Icon name='up' size={18} />}
          </button>
        </div>
      </div>
      <div className='pt-2'>
        <SimLine>
          Simulated: these answers are written by Claude, not by Grok or xAI. They can be wrong.
        </SimLine>
      </div>
    </div>
  );
}

function PastChats({
  open,
  onClose,
  chats,
  openId
}: {
  open: boolean;
  onClose: () => void;
  chats: GrokChat[];
  openId?: Id;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<Id>();
  const wanted = query.trim().toLowerCase();
  const list = chats.filter(
    (chat) =>
      !wanted ||
      chat.title.toLowerCase().includes(wanted) ||
      chat.turns.some(({ text }) => text.toLowerCase().includes(wanted))
  );
  return (
    <XDialog
      open={open}
      onClose={onClose}
      label='Grok history'
      className='flex h-[600px] max-h-[90cqh] flex-col'
    >
      <div className='flex h-[53px] shrink-0 items-center gap-2 px-2'>
        <IconButton label='Close' onClick={onClose}>
          <Icon name='close' />
        </IconButton>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Search your chats'
          aria-label='Search your chats'
          className='h-10 min-w-0 flex-1 rounded-full bg-(--x-field) px-4 outline-none placeholder:text-(--x-dim)'
        />
      </div>
      <ul className='min-h-0 flex-1 overflow-y-auto py-2'>
        {list.map((chat) => (
          <li
            key={chat.id}
            className={cn(
              'flex items-center pr-2 hover:bg-(--x-hover)',
              chat.id === openId && 'bg-(--x-card)'
            )}
          >
            {renaming === chat.id ? (
              <input
                autoFocus
                aria-label='New name'
                defaultValue={chat.title}
                className='mx-3 my-1.5 h-10 min-w-0 flex-1 rounded border border-(--x-accent) bg-transparent px-2 outline-none'
                onBlur={(event) => {
                  renameChat(chat.id, event.target.value);
                  setRenaming(undefined);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            ) : (
              <button
                type='button'
                className='min-w-0 flex-1 px-4 py-2.5 text-left'
                onClick={() => {
                  onClose();
                  navigate(`${to.grok}?conversation=${chat.id}`, { replace: true });
                }}
              >
                <span className='block truncate font-semibold'>{chat.title}</span>
                <span className='text-[13px] text-(--x-dim)'>
                  <RelativeTime at={chat.at} />
                </span>
              </button>
            )}
            <IconButton label={`Rename ${chat.title}`} onClick={() => setRenaming(chat.id)}>
              <Icon name='edit' size={17} />
            </IconButton>
            <IconButton
              label={`Delete ${chat.title}`}
              onClick={() => {
                deleteChat(chat.id);
                if (chat.id === openId) navigate(to.grok, { replace: true });
              }}
            >
              <Icon name='trash' size={17} />
            </IconButton>
          </li>
        ))}
        {!list.length && (
          <li className='px-8 py-10 text-center text-(--x-dim)'>
            {wanted ? 'No chats match.' : 'Your chats with Grok will be here.'}
          </li>
        )}
      </ul>
    </XDialog>
  );
}
