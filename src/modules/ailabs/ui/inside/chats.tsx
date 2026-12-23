import { useDeferredValue, useEffect, useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, os } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { timeAgo } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { useActor } from '@/world/actors';
import { behaviour, keepExample } from '../../engine/inside/behaviour';
import { working } from '../../engine/inside/cast';
import { buildersOf, crews } from '../../engine/inside/crew';
import { productOfLab } from '../../engine/inside/launch';
import {
  chatKey,
  chatsOf,
  englishKey,
  fetchChats,
  handChat,
  inboxKey,
  inEnglish,
  messages,
  moreDue,
  readChat,
  safetyKey,
  seeChat,
  toSafety
} from '../../engine/inside/messages';
import { people, treat, turnKey, unlock, usersOf } from '../../engine/inside/users';
import { modelById } from '../../engine/race/state';
import { themeOf } from '../chat/app';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Body, Invented, Part, Said, useLab, Waiting } from './kit';
import { reach } from './team';
import { Users } from './users';
import type { ProductId } from '../../engine/chat/products';
import type { Chat } from '../../engine/inside/messages';
import type { AppUser } from '../../engine/inside/users';

const FILTERS: { id: string; label: string; of: (chat: Chat) => boolean }[] = [
  { id: 'all', label: 'All', of: () => true },
  { id: 'new', label: 'New', of: ({ read }) => !read },
  { id: 'thanks', label: 'Thanks', of: ({ topic }) => topic === 'thanks' },
  { id: 'wishes', label: 'Wishes', of: ({ topic }) => topic === 'wish' },
  { id: 'trouble', label: 'Trouble', of: ({ topic, how }) => topic === 'trouble' || how === 'reported' },
  { id: 'funny', label: 'Funny', of: ({ topic }) => topic === 'funny' }
];

const Pill = ({
  on,
  onClick,
  children
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'h-11 shrink-0 cursor-pointer rounded-full border border-(--line) px-4 text-[15px]',
      RING,
      on && 'border-transparent bg-(--ink) text-(--page)'
    )}
  >
    {children}
  </button>
);

/** Chats and the people behind them: two ways to look at the same app. */
export function Messages({ who }: { who?: boolean }): React.JSX.Element {
  const { lab, go } = useLab();
  const app = productOfLab(lab.id);
  if (!app)
    return (
      <Body title='Messages' text={`${lab.name} has no chat app in this world, so nobody writes to it here.`}>
        <Outline className='mt-4 h-11!' onClick={() => go('/lineup')}>
          The line-up
        </Outline>
      </Body>
    );
  return (
    <>
      <div className='mx-auto w-full max-w-[860px] px-4 pt-4 @3xl/app:px-8'>
        <div className='grid grid-cols-2 gap-1 rounded-xl bg-(--hover) p-1' role='tablist'>
          {[
            ['Chats', '/messages', !who],
            ['People', '/users', !!who]
          ].map(([label, path, on]) => (
            <button
              key={path as string}
              type='button'
              role='tab'
              aria-selected={on as boolean}
              onClick={() => go(path as string, { replace: true })}
              className={cn(
                'h-10 cursor-pointer rounded-lg text-[15px]',
                RING,
                on ? 'bg-(--page) font-medium shadow-sm' : 'text-(--soft)'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {who ? <Users /> : <Inbox />}
    </>
  );
}

function Inbox(): React.JSX.Element {
  const { lab } = useLab();
  const { chats } = messages.use((s) => ({ chats: s.chats }));
  const { users } = people.use((s) => ({ users: s.users }));
  const { state } = working.use((s) => ({ state: s.by[inboxKey(lab.id)] }));
  const [filter, setFilter] = useState('all');
  const [words, setWords] = useState('');
  const looked = useDeferredValue(words.trim().toLowerCase());
  const now = useNow(30_000);
  const due = !state && moreDue(lab.id, now);
  useEffect(() => {
    // Nobody reads on a phone that lies in a pocket.
    if (due && document.visibilityState === 'visible') void fetchChats(lab.id);
  }, [due, now, lab.id]);
  const all = chatsOf(lab.id, chats);
  const byId = new Map(usersOf(lab.id, users).map((user) => [user.id, user]));
  const chosen = FILTERS.find(({ id }) => id === filter)!;
  const list = all.filter((chat) => {
    if (!chosen.of(chat)) return false;
    if (!looked) return true;
    const user = byId.get(chat.userId);
    return [
      chat.opening,
      chat.about,
      chat.language,
      user?.name,
      user?.who,
      ...(chat.turns ?? []).map(({ text }) => text)
    ]
      .join(' ')
      .toLowerCase()
      .includes(looked);
  });
  return (
    <Body title='Messages' text='Chats people agreed to share, and chats that were reported.'>
      <label className='relative mt-4 block'>
        <Search size={18} className='absolute top-1/2 left-3.5 -translate-y-1/2 text-(--faint)' aria-hidden />
        <input
          type='search'
          aria-label='Search messages'
          placeholder='Search'
          value={words}
          onChange={(event) => setWords(event.target.value)}
          className={cn(FIELD, 'h-11 pl-10! text-[16px]!')}
        />
      </label>
      <div className='no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4'>
        {FILTERS.map(({ id, label, of }) => (
          <Pill key={id} on={id === filter} onClick={() => setFilter(id)}>
            {label} {id !== 'all' && all.some(of) ? all.filter(of).length : ''}
          </Pill>
        ))}
      </div>
      <Waiting
        work={inboxKey(lab.id)}
        text={all.length ? 'Somebody is writing' : 'Reading what people wrote today'}
        onAgain={() => void fetchChats(lab.id)}
      />
      <ul className='mt-1'>
        {list.map((chat) => (
          <Row key={chat.id} chat={chat} user={byId.get(chat.userId)} />
        ))}
      </ul>
      {all.length > 0 && !list.length && (
        <p className='py-6 text-(--soft)'>
          {looked ? `Nothing with “${words.trim()}” in it.` : 'None at the moment.'}
        </p>
      )}
      <Invented name={lab.name} />
    </Body>
  );
}

function Row({ chat, user }: { chat: Chat; user?: AppUser }): React.JSX.Element {
  const { go } = useLab();
  const face = useActor(user?.actorId ?? '')?.avatarUrl;
  const name = user?.name ?? 'Somebody';
  return (
    <li className='border-b border-(--line) last:border-0'>
      <button
        type='button'
        onClick={() => go(`/messages/${chat.id}`)}
        className={cn(
          'flex -mx-3 w-[calc(100%+24px)] px-3 cursor-pointer gap-3.5 rounded-lg py-4 text-left hover:bg-(--hover)',
          RING
        )}
      >
        <Avatar src={face} name={name} size={42} />
        <span className='min-w-0 flex-1'>
          <span className='flex items-baseline gap-2'>
            <span
              className={cn('truncate text-[16px] leading-6', chat.read ? 'font-medium' : 'font-semibold')}
            >
              {name}
            </span>
            <span className='shrink-0 text-[13px] text-(--soft)'>{timeAgo(chat.at)}</span>
            {!chat.read && (
              <span
                className='ml-auto size-2.5 shrink-0 self-center rounded-full bg-(--link)'
                role='img'
                aria-label='New'
              />
            )}
          </span>
          <span className='block truncate text-[13px] leading-5 text-(--soft)'>{user?.who}</span>
          <span
            dir='auto'
            className={cn(
              'mt-1 line-clamp-2 text-[15px] leading-[22px] wrap-anywhere',
              chat.refused && 'text-(--soft)'
            )}
          >
            {chat.refused ?? chat.opening}
          </span>
          <span className='mt-1.5 flex flex-wrap gap-x-3 text-[13px] leading-5 text-(--soft)'>
            {chat.language !== 'English' && <span>{chat.language}</span>}
            {chat.how === 'reported' && <span className='text-(--danger)'>Reported</span>}
            {!!user?.talk.some(({ by }) => by === 'us') && <span>Answered</span>}
            {user?.suspended && <span>Locked</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

/** Once, when it opens below the edge of the screen. */
const intoView = (list: HTMLElement | null): void =>
  list?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });

const BUBBLE: Record<ProductId, string> = {
  claude: 'rounded-xl bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  chatgpt: 'rounded-[22px] bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  gemini: 'rounded-3xl rounded-tr-md bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  grok: 'rounded-[20px] border border-(--line) bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)'
};

export function ChatPage({ chat, user }: { chat: Chat; user?: AppUser }): React.JSX.Element {
  const { lab, chair, go } = useLab();
  const app = productOfLab(lab.id);
  const dark = os.use((s) => s.theme === 'dark');
  const { state } = working.use((s) => ({ state: s.by[chatKey(chat.id)] }));
  const { examples } = behaviour.use((s) => ({ examples: s.examples[lab.id] }));
  crews.use((s) => s.by);
  const [english, setEnglish] = useState(false);
  const [handing, setHanding] = useState(false);
  const missing = !chat.turns && !chat.refused && !state;
  useEffect(() => {
    seeChat(chat.id);
    if (missing) void readChat(chat.id);
  }, [missing, chat.id]);
  const name = user?.name ?? 'Somebody';
  const face = useActor(user?.actorId ?? '')?.avatarUrl;
  const model = chat.modelId ? modelById(chat.modelId) : undefined;
  const turns = chat.turns ?? (chat.opening ? [{ by: 'them' as const, text: chat.opening }] : []);
  const kept = examples?.includes(chat.opening);
  const foreign = chat.language !== 'English';
  return (
    <Body
      title={
        <span className='flex items-center gap-3'>
          <Avatar src={face} name={name} size={44} />
          <span className='min-w-0'>
            <span className='block text-[20px] leading-6'>{name}</span>
            <span className='block text-[14px] leading-5 font-normal text-(--soft)'>
              {[user?.who, user?.plan].filter(Boolean).join(' · ')}
            </span>
          </span>
        </span>
      }
      aside={
        <TextLink className='py-2 text-[14px]' onClick={() => go('/messages')}>
          All messages
        </TextLink>
      }
    >
      <p className='mt-3 flex flex-wrap items-center gap-x-3 text-[13px] leading-5 text-(--soft)'>
        <span>{timeAgo(chat.at)}</span>
        {model && <span>{model.name}</span>}
        <span className={cn(chat.how === 'reported' && 'text-(--danger)')}>
          {chat.how === 'reported' ? 'Reported' : 'Shared'}
        </span>
        {foreign && <span>{chat.language}</span>}
      </p>
      {chat.refused ? (
        <p className='mt-4 rounded-xl bg-(--hover) px-4 py-3.5 text-[16px] leading-6'>{chat.refused}</p>
      ) : (
        app && (
          <div
            className={cn(
              themeOf(app.id, dark),
              '-mx-4 mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 border-y border-(--line) bg-(--page) px-4 py-5 text-(--ink) @3xl/app:mx-0 @3xl/app:rounded-2xl @3xl/app:border'
            )}
          >
            {turns.map((turn, i) => {
              const text = (english && 'english' in turn && turn.english) || turn.text;
              return turn.by === 'them' ? (
                <div
                  key={i}
                  dir='auto'
                  className={cn(
                    'max-w-[85%] justify-self-end text-[16px] leading-6 wrap-anywhere whitespace-pre-wrap',
                    BUBBLE[app.id]
                  )}
                >
                  {text}
                </div>
              ) : (
                <div
                  key={i}
                  dir='auto'
                  className='min-w-0 font-(family-name:--answer) text-[16px] leading-[26px] wrap-anywhere'
                >
                  <Markdown text={text} />
                </div>
              );
            })}
            <Waiting work={chatKey(chat.id)} text='Opening the chat' onAgain={() => void readChat(chat.id)} />
          </div>
        )
      )}
      {foreign && chat.turns && (
        <Outline
          className='mt-4 h-11!'
          onClick={() => {
            setEnglish(!english);
            if (!english) void inEnglish(chat.id);
          }}
        >
          {english ? `In ${chat.language}` : 'In English'}
        </Outline>
      )}
      {english && !chat.turns?.[0]?.english && (
        <Waiting work={englishKey(chat.id)} text='Translating' onAgain={() => void inEnglish(chat.id)} />
      )}
      {user && <Reply user={user} />}
      <div className='mt-4 flex flex-wrap gap-2'>
        <Outline className='h-11!' onClick={() => setHanding(!handing)}>
          Hand it to an engineer
        </Outline>
        {!chat.refused && (
          <Outline className='h-11!' disabled={kept} onClick={() => keepExample(lab.id, chat.opening)}>
            {kept ? 'Kept for “Try it”' : 'Keep for “Try it”'}
          </Outline>
        )}
        {!chat.safety && (
          <Outline className='h-11!' onClick={() => void toSafety(chat.id)}>
            Pass to safety
          </Outline>
        )}
        {user && <Lock user={user} />}
      </div>
      {handing && user && (
        <Part title='Who should look at it?' className='mt-6'>
          <ul ref={intoView}>
            {buildersOf(lab.id).map((one) => (
              <li key={one.actorId} className='border-b border-(--line) last:border-0'>
                <button
                  type='button'
                  className={cn(
                    'flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-2 text-left hover:bg-(--hover)',
                    RING
                  )}
                  onClick={() => reach(chair.companyId, one.actorId, handChat(chat, user))}
                >
                  <span className='text-[16px] font-medium'>{one.name}</span>
                  <span className='text-right text-[13px] text-(--soft)'>{one.trade ?? one.title}</span>
                </button>
              </li>
            ))}
          </ul>
          {!buildersOf(lab.id).length && (
            <Outline className='mt-3 h-11!' onClick={() => go('/team')}>
              See who builds here
            </Outline>
          )}
        </Part>
      )}
      {kept && (
        <TextLink className='mt-3 py-1 text-[15px]' onClick={() => go('/behaviour')}>
          Try it with other instructions
        </TextLink>
      )}
      <Waiting
        work={safetyKey(chat.id)}
        text='The people for safety read it'
        onAgain={() => void toSafety(chat.id)}
      />
      {chat.safety && (
        <ul className='mt-3'>
          <Said who={chat.safety.who} text={chat.safety.text} />
        </ul>
      )}
      <Invented name={lab.name} />
    </Body>
  );
}

function Lock({ user }: { user: AppUser }): React.JSX.Element {
  const [sure, setSure] = useState(false);
  const { state } = working.use((s) => ({ state: s.by[turnKey(user.id)] }));
  if (user.suspended)
    return (
      <Outline className='h-11!' onClick={() => unlock(user.id)}>
        Open the account again
      </Outline>
    );
  return (
    <Outline
      className={cn('h-11!', sure && 'text-(--danger)!')}
      disabled={state === 'busy'}
      onClick={() => {
        if (sure) void treat(user.id, 'suspend');
        setSure(!sure);
      }}
    >
      {sure ? 'Lock it now' : 'Lock the account'}
    </Outline>
  );
}

/** What the company and this person wrote each other, and a line to go on with. */
function Reply({ user }: { user: AppUser }): React.JSX.Element {
  const { lab } = useLab();
  const [text, setText] = useState('');
  const [last, setLast] = useState('');
  const { state } = working.use((s) => ({ state: s.by[turnKey(user.id)] }));
  const busy = state === 'busy';
  const first = user.name.split(' ')[0];
  return (
    <section className='mt-6'>
      {user.talk.length > 0 && (
        <h2 className='mb-3 text-[13px] text-(--soft)'>
          {lab.name} and {first}
        </h2>
      )}
      {user.talk.length > 0 && (
        <ol className='mb-4 grid gap-2.5' aria-live='polite'>
          {user.talk.map((entry) => (
            <li
              key={`${entry.at}${entry.by}`}
              dir='auto'
              className={cn(
                'text-[15px] leading-[22px] whitespace-pre-wrap',
                entry.by === 'note'
                  ? 'py-1 text-[14px] text-(--soft)'
                  : 'max-w-[85%] rounded-2xl px-4 py-2.5',
                entry.by === 'us' && 'justify-self-end bg-(--select)',
                entry.by === 'them' && 'justify-self-start border border-(--line)'
              )}
            >
              {entry.text}
            </li>
          ))}
        </ol>
      )}
      <Waiting
        work={turnKey(user.id)}
        text={`${first} reads it`}
        onAgain={() => last && void treat(user.id, 'answer', last)}
      />
      {user.postUrl && (
        <TextLink className='mb-3 py-1' onClick={() => openUrl(user.postUrl!)}>
          See what {first} posted on X
        </TextLink>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const words = text.trim();
          if (!words || busy) return;
          setLast(words);
          void treat(user.id, 'answer', words);
          setText('');
        }}
      >
        <textarea
          rows={2}
          aria-label={`Write to ${user.name}`}
          placeholder={`Write to ${first} as ${lab.name}`}
          value={text}
          maxLength={1500}
          onChange={(event) => setText(event.target.value)}
          className={cn(FIELD, 'text-[16px]!')}
        />
        <Main type='submit' className='mt-2.5 h-11! w-full' disabled={!text.trim() || busy}>
          Send
        </Main>
      </form>
    </section>
  );
}
