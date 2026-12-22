import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { timeAgo } from '@/ui/format';
import { useActor } from '@/world/actors';
import { working } from '../../engine/inside/cast';
import { buildersOf, crews } from '../../engine/inside/crew';
import {
  dayKey,
  handOver,
  meetUsers,
  needsDay,
  people,
  treat,
  turnKey,
  unlock,
  usersOf
} from '../../engine/inside/users';
import { productOfLab } from '../../engine/inside/launch';
import { FIELD, Main, Outline, RING, TextLink } from '../chat/kit';
import { Body, Invented, Part, useLab, Waiting } from './kit';
import { reach } from './team';
import type { AppUser, Feels } from '../../engine/inside/users';

const FEEL: Record<Feels, { word: string; look: string }> = {
  glad: { word: 'Glad', look: 'text-(--good)' },
  mixed: { word: 'So-so', look: 'text-(--soft)' },
  angry: { word: 'Angry', look: 'text-(--danger)' },
  worry: { word: 'Worth a thought', look: 'text-(--danger)' }
};
const FILTERS: { id: string; label: string; of: (user: AppUser) => boolean }[] = [
  { id: 'all', label: 'Everybody', of: () => true },
  { id: 'trouble', label: 'Trouble', of: ({ feels }) => feels === 'angry' || feels === 'worry' },
  { id: 'wishes', label: 'Wishes', of: ({ wish }) => !!wish },
  {
    id: 'left',
    label: 'Cancelled',
    of: ({ sign, suspended }) => sign === 'cancelled' || !!suspended
  }
];

function SignLine({ user }: { user: AppUser }): React.JSX.Element | null {
  const { sign, stars = 0 } = user;
  if (sign === 'nothing') return null;
  return (
    <span className='inline-flex items-center gap-1.5'>
      {sign === 'thumbs up' && <ThumbsUp size={13} aria-hidden />}
      {sign === 'thumbs down' && <ThumbsDown size={13} aria-hidden />}
      {sign === 'store review' ? (
        <span className='inline-flex' role='img' aria-label={`Store review, ${stars} of 5 stars`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} size={13} className={n <= stars ? 'fill-current' : 'opacity-35'} />
          ))}
        </span>
      ) : (
        <span className='first-letter:uppercase'>{sign}</span>
      )}
    </span>
  );
}

const Face = ({ user, size }: { user: AppUser; size: number }): React.JSX.Element => (
  <Avatar src={useActor(user.actorId)?.avatarUrl} name={user.name} size={size} />
);

export function Users(): React.JSX.Element {
  const { lab, go } = useLab();
  const { users, days } = people.use((s) => ({ users: s.users, days: s.days }));
  const { state } = working.use((s) => ({ state: s.by[dayKey(lab.id)] }));
  const [filter, setFilter] = useState('all');
  useNow(60_000);
  const missing = !state && needsDay(lab.id);
  useEffect(() => {
    if (missing) void meetUsers(lab.id);
  }, [missing, lab.id]);
  const app = productOfLab(lab.id);
  const all = usersOf(lab.id, users);
  const chosen = FILTERS.find(({ id }) => id === filter)!;
  const list = all.filter(chosen.of);
  const day = days[lab.id];
  if (!app)
    return (
      <Body title='What users are doing' text={`${lab.name} has no chat app in this world.`}>
        <Outline className='mt-4' onClick={() => go('/team')}>
          The engineers
        </Outline>
      </Body>
    );
  return (
    <Body
      title='What users are doing'
      text={`People who used ${app.name} lately. Tap one to answer, to help, or to hand it to an engineer.`}
    >
      <div className='no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4'>
        {FILTERS.map(({ id, label, of }) => (
          <button
            key={id}
            type='button'
            aria-pressed={id === filter}
            onClick={() => setFilter(id)}
            className={cn(
              'h-10 shrink-0 cursor-pointer rounded-full border border-(--line) px-4 text-[14px]',
              RING,
              id === filter && 'border-transparent bg-(--ink) text-(--page)'
            )}
          >
            {label} {id !== 'all' && all.some(of) ? all.filter(of).length : ''}
          </button>
        ))}
      </div>
      <Waiting
        work={dayKey(lab.id)}
        text='Reading what came in since yesterday'
        onAgain={() => void meetUsers(lab.id)}
      />
      <ul className='mt-1'>
        {list.slice(0, 40).map((user) => (
          <li key={user.id} className='border-b border-(--line) last:border-0'>
            <button
              type='button'
              onClick={() => go(`/users/${user.id}`)}
              className={cn(
                'flex w-full cursor-pointer gap-3.5 rounded-lg py-4 text-left hover:bg-(--hover)',
                RING
              )}
            >
              <Face user={user} size={42} />
              <span className='min-w-0 flex-1'>
                <span className='flex items-baseline gap-2'>
                  <span className='truncate text-[16px] leading-6 font-medium'>{user.name}</span>
                  <span className='shrink-0 text-[13px] text-(--soft)'>{timeAgo(user.at)}</span>
                </span>
                <span className='block text-[13px] leading-5 text-(--soft)'>{user.who}</span>
                <span className='mt-1 line-clamp-3 text-[15px] leading-[22px]'>{user.did}</span>
                <span className='mt-1.5 flex flex-wrap gap-x-3 text-[13px] leading-5 text-(--soft)'>
                  <span className={cn('font-medium', FEEL[user.feels].look)}>{FEEL[user.feels].word}</span>
                  {user.sign !== 'nothing' && <span className='first-letter:uppercase'>{user.sign}</span>}
                  {user.wish && user.sign !== 'wish' && <span>Has a wish</span>}
                  {user.talk.some(({ by }) => by === 'us') && <span>Answered</span>}
                  {user.suspended && <span>Locked</span>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {all.length > 0 && !list.length && <p className='py-6 text-(--soft)'>Nobody at the moment.</p>}
      {day && (
        <Part title='This week'>
          <dl className='grid gap-3 py-4 text-[15px] leading-[23px] @lg/app:grid-cols-[120px_1fr]'>
            <dt className='text-(--soft)'>Loved</dt>
            <dd>{day.loved}</dd>
            <dt className='text-(--soft)'>Hated</dt>
            <dd>{day.hated}</dd>
          </dl>
        </Part>
      )}
      {!!day?.worries.length && (
        <Part title='What the people for safety worry about'>
          <ul className='grid gap-2.5 py-4 text-[15px] leading-[23px]'>
            {day.worries.map((line) => (
              <li key={line} className='border-l-2 border-(--box-line) pl-3'>
                {line}
              </li>
            ))}
          </ul>
        </Part>
      )}
      <Invented name={lab.name} />
    </Body>
  );
}

export function UserPage({ user }: { user: AppUser }): React.JSX.Element {
  const { lab, chair, go } = useLab();
  const [text, setText] = useState('');
  const [handing, setHanding] = useState(false);
  const [locking, setLocking] = useState(false);
  crews.use((s) => s.by);
  const { state } = working.use((s) => ({ state: s.by[turnKey(user.id)] }));
  const busy = state === 'busy';
  const [last, setLast] = useState<() => void>();
  const act = (work: () => void): void => {
    setLast(() => work);
    work();
  };
  const first = user.name.split(' ')[0];
  const paid = !/free/i.test(user.plan);
  return (
    <Body
      title={
        <span className='flex items-center gap-3'>
          <Face user={user} size={48} />
          <span>
            <span className='block'>{user.name}</span>
            <span className='block text-[14px] leading-5 font-normal text-(--soft)'>
              {user.who} · {user.plan}
            </span>
          </span>
        </span>
      }
      aside={
        <TextLink className='text-[14px]' onClick={() => go('/users')}>
          All
        </TextLink>
      }
    >
      <p className='mt-4 text-[16px] leading-6'>{user.did}</p>
      <p className='mt-2 flex flex-wrap items-center gap-x-3 text-[13px] leading-5 text-(--soft)'>
        <span className={cn('font-medium', FEEL[user.feels].look)}>{FEEL[user.feels].word}</span>
        <SignLine user={user} />
        <span>{timeAgo(user.at)}</span>
        {user.postUrl && <TextLink onClick={() => openUrl(user.postUrl!)}>See the post on X</TextLink>}
      </p>
      {user.words && (
        <blockquote className='mt-4 border-l-2 border-(--box-line) pl-4 text-[16px] leading-6 whitespace-pre-wrap'>
          {user.words}
        </blockquote>
      )}
      {user.wish && (
        <p className='mt-4 text-[15px] leading-6'>
          <span className='text-(--soft)'>Wishes for</span> {user.wish}
        </p>
      )}
      {user.talk.length > 0 && (
        <ol className='mt-6 grid gap-2.5' aria-live='polite'>
          {user.talk.map((entry) => (
            <li
              key={`${entry.at}${entry.by}`}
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
      <Waiting work={turnKey(user.id)} text={`${first} reads it`} onAgain={() => last?.()} />
      <form
        className='mt-5'
        onSubmit={(event) => {
          event.preventDefault();
          const words = text.trim();
          if (!words || busy) return;
          act(() => void treat(user.id, 'answer', words));
          setText('');
        }}
      >
        <textarea
          rows={3}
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
      <div className='mt-4 flex flex-wrap gap-2'>
        <Outline className='h-11!' disabled={busy} onClick={() => act(() => void treat(user.id, 'look'))}>
          Look into it
        </Outline>
        <Outline className='h-11!' onClick={() => setHanding(!handing)}>
          Hand it to an engineer
        </Outline>
        {paid && !user.refunded && (
          <Outline className='h-11!' disabled={busy} onClick={() => act(() => void treat(user.id, 'refund'))}>
            Give the month back
          </Outline>
        )}
        {user.suspended ? (
          <Outline className='h-11!' onClick={() => unlock(user.id)}>
            Open the account again
          </Outline>
        ) : locking ? (
          <Outline
            className='h-11! text-(--danger)!'
            disabled={busy}
            onClick={() => {
              setLocking(false);
              act(() => void treat(user.id, 'suspend', text));
              setText('');
            }}
          >
            {text.trim() ? 'Lock it, with these words' : 'Lock it without a word'}
          </Outline>
        ) : (
          <Outline className='h-11!' onClick={() => setLocking(true)}>
            Lock the account
          </Outline>
        )}
      </div>
      {handing && (
        <Part title='Who should look at it?' className='mt-6'>
          <ul>
            {buildersOf(lab.id).map((one) => (
              <li key={one.actorId} className='border-b border-(--line) last:border-0'>
                <button
                  type='button'
                  className={cn(
                    'flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-2 text-left hover:bg-(--hover)',
                    RING
                  )}
                  onClick={() => reach(chair.companyId, one.actorId, handOver(user))}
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
      <Invented name={lab.name} />
    </Body>
  );
}
