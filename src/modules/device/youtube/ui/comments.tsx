import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { DAY, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { timeAgo } from '@/ui/format';
import { useAccount } from '@/world/accounts';
import { AccountPicture, Icon, IconBtn, More, TAP } from '../../shared/kit';
import { short, youtube } from '../videos';
import { comment, fill, isOwn, pictureOf, playerHandle, removeComment, talk, vote } from '../talk';
import type { BrainProblem } from '@/brain';
import type { Comment } from '../talk';

const NONE: Comment[] = [];

const PROBLEMS: Partial<Record<BrainProblem, [string, string, string?]>> = {
  no_key: ['Nobody can write here without your Claude API key.', 'Settings', '/claude'],
  bad_key: ['Your Claude API key was not accepted.', 'Settings', '/claude'],
  no_credit: ['Your Claude account has no credit left.', 'Settings', '/claude'],
  budget: ['Today’s budget for this world is used up.', 'Settings', '/claude']
};

/** The comments of this world under a video or a post, with the place to write one. */
export function Comments({
  room,
  channel,
  original,
  onClose,
  onlyList
}: {
  room: string;
  channel: string;
  /** Where the comments of the real video are. */
  original?: string;
  /** On a phone they lie over the page and can be closed. */
  onClose?: () => void;
  onlyList?: boolean;
}): React.JSX.Element {
  const list = talk.use((s) => s.byRef[room]?.comments) ?? NONE;
  const now = useNow(30_000);
  const [order, setOrder] = useState<'top' | 'new'>('top');
  const [state, setState] = useState<'busy' | 'done' | BrainProblem>('busy');
  const [answering, setAnswering] = useState<Comment>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let left = false;
    void fill(room).then((problem) => !left && setState(problem ?? 'done'));
    return () => void (left = true);
  }, [room, attempt]);

  const said = list.filter(({ at }) => at <= now + 1000);
  // What the player has just written stands on top for them.
  const fresh = ({ actorId, at }: Comment): boolean => !actorId && now - at < DAY;
  const heads = said
    .filter(({ to }) => !to)
    .sort((a, b) =>
      order === 'new' ? b.at - a.at : Number(fresh(b)) - Number(fresh(a)) || b.likes - a.likes || b.at - a.at
    );
  const problem = state !== 'busy' && state !== 'done' ? PROBLEMS[state] : undefined;
  return (
    <section
      aria-label='Comments'
      className={cn('flex flex-col', onClose && 'h-full bg-(--page)', !onClose && !onlyList && 'pt-6')}
    >
      <header className={cn('shrink-0', onClose && 'border-b border-(--hair)')}>
        <div className={cn('flex items-center gap-2', onClose && 'pr-1 pl-4')}>
          <h2 className='flex-1 py-3 text-lg font-bold @3xl:text-xl'>
            {onClose ? 'Comments' : `${said.length || ''} ${said.length === 1 ? 'Comment' : 'Comments'}`}
            {onClose && !!said.length && (
              <span className='pl-2 text-sm font-normal text-(--sub)'>{said.length}</span>
            )}
          </h2>
          {onClose && <IconBtn icon='close' label='Close comments' onClick={onClose} />}
        </div>
        <div className={cn('flex gap-2 pb-3', onClose && 'px-4')}>
          {(['top', 'new'] as const).map((key) => (
            <button
              key={key}
              type='button'
              aria-pressed={order === key}
              onClick={() => setOrder(key)}
              className={cn(
                'h-8 rounded-lg px-3 text-sm font-medium',
                order === key ? 'bg-(--text) text-(--page)' : 'bg-(--high)',
                TAP
              )}
            >
              {key === 'top' ? 'Top' : 'Newest'}
            </button>
          ))}
        </div>
      </header>
      {!onClose && <Writer room={room} answering={answering} onDone={() => setAnswering(undefined)} />}
      <div className={cn(onClose && 'thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4')}>
        <p className='py-3 text-xs leading-[18px] text-(--sub)'>
          Written by invented people of this world.
          {original && (
            <>
              {' '}
              The real comments are{' '}
              <a href={original} target='_blank' rel='noreferrer' className='text-(--primary)'>
                on YouTube
              </a>
              .
            </>
          )}
        </p>
        {heads.map((head) => (
          <Line
            key={head.id}
            one={head}
            room={room}
            channel={channel}
            now={now}
            answers={said.filter(({ to }) => to === head.id).sort((a, b) => a.at - b.at)}
            onAnswer={setAnswering}
          />
        ))}
        {state === 'busy' && <Waiting />}
        {problem && (
          <p className='py-6 text-center text-sm text-(--sub)'>
            {problem[0]}{' '}
            <button
              type='button'
              onClick={() => openApp('settings', problem[2])}
              className='min-h-11 font-medium text-(--primary)'
            >
              {problem[1]}
            </button>
          </p>
        )}
        {state !== 'busy' && state !== 'done' && !problem && (
          <p className='py-6 text-center text-sm text-(--sub)'>
            The comments did not load.{' '}
            <button
              type='button'
              onClick={() => {
                setState('busy');
                setAttempt(attempt + 1);
              }}
              className='min-h-11 font-medium text-(--primary)'
            >
              Try again
            </button>
          </p>
        )}
        {state === 'done' && !said.length && (
          <p className='py-6 text-center text-sm text-(--sub)'>No comments yet. Start the conversation.</p>
        )}
      </div>
      {onClose && <Writer room={room} answering={answering} onDone={() => setAnswering(undefined)} foot />}
    </section>
  );
}

const Waiting = (): React.JSX.Element => (
  <div role='status' aria-label='Loading comments' className='animate-pulse space-y-6 py-3'>
    {[80, 55, 70].map((width) => (
      <div key={width} className='flex gap-3'>
        <div className='size-8 rounded-full bg-(--high)' />
        <div className='flex-1 space-y-2'>
          <div className='h-3 w-24 rounded bg-(--high)' />
          <div className='h-3.5 rounded bg-(--high)' style={{ width: `${width}%` }} />
        </div>
      </div>
    ))}
  </div>
);

/** A comment and what stands under it. */
function Line({
  one,
  answers,
  room,
  channel,
  now,
  onAnswer
}: {
  one: Comment;
  answers: Comment[];
  room: string;
  channel: string;
  now: number;
  onAnswer: (one: Comment) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(answers.length > 0 && answers.some(({ actorId }) => !actorId));
  const [all, setAll] = useState(false);
  const picture = youtube.use((s) => Object.values(s.about).find(({ name }) => name === channel)?.picture);
  const mine = !one.actorId;
  return (
    <article className='flex gap-3 py-2.5'>
      {mine && !one.owner ? (
        <span className='shrink-0'>
          <AccountPicture size={one.to ? 24 : 32} />
        </span>
      ) : (
        <Avatar
          name={one.name.replace(/^@/, '')}
          src={one.owner ? picture : pictureOf(one.actorId)}
          size={one.to ? 24 : 32}
        />
      )}
      <div className='min-w-0 flex-1'>
        <p className='flex items-center gap-1.5 text-[13px] leading-[18px] text-(--sub)'>
          <span className={cn('truncate', one.owner && 'rounded-full bg-(--high) px-1.5 font-medium')}>
            {one.name}
          </span>
          <span className='shrink-0'>{timeAgo(one.at, { now: Math.max(now, one.at), style: 'long' })}</span>
        </p>
        <p
          className={cn(
            'pt-0.5 text-sm leading-5 break-words whitespace-pre-wrap',
            !all && one.text.length > 280 && 'line-clamp-4'
          )}
        >
          {one.text}
        </p>
        {!all && one.text.length > 280 && (
          <button type='button' onClick={() => setAll(true)} className='text-sm text-(--sub)'>
            Read more
          </button>
        )}
        <div className='-ml-2.5 flex items-center text-xs text-(--sub)'>
          <IconBtn
            icon={one.mine === 'up' ? 'thumb_up_fill' : 'thumb_up'}
            label='Like this comment'
            size={36}
            iconSize={18}
            pressed={one.mine === 'up'}
            onClick={() => vote(room, one.id, 'up')}
          />
          <span className='min-w-4'>{one.likes ? short(one.likes) : ''}</span>
          <IconBtn
            icon={one.mine === 'down' ? 'thumb_down_fill' : 'thumb_down'}
            label='Dislike this comment'
            size={36}
            iconSize={18}
            pressed={one.mine === 'down'}
            onClick={() => vote(room, one.id, 'down')}
          />
          <button
            type='button'
            onClick={() => onAnswer(one)}
            className={cn('h-9 rounded-full px-3 font-medium text-(--text)', TAP)}
          >
            Reply
          </button>
        </div>
        {!!answers.length && (
          <button
            type='button'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(
              '-ml-3 flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium text-(--primary)',
              TAP
            )}
          >
            <Icon name={open ? 'expand_less' : 'expand_more'} size={20} />
            {answers.length === 1 ? '1 reply' : `${answers.length} replies`}
          </button>
        )}
        {open &&
          answers.map((answer) => (
            <Line
              key={answer.id}
              one={answer}
              answers={NONE}
              room={room}
              channel={channel}
              now={now}
              onAnswer={onAnswer}
            />
          ))}
      </div>
      {(mine || isOwn(room)) && (
        <span className='-mt-2 -mr-2'>
          <More
            size={36}
            label='More about this comment'
            items={[
              {
                label: 'Delete',
                icon: <Icon name='delete' />,
                onSelect: () => {
                  removeComment(room, one.id);
                  toast('Comment deleted');
                }
              }
            ]}
          />
        </span>
      )}
    </article>
  );
}

function Writer({
  room,
  answering,
  onDone,
  foot
}: {
  room: string;
  answering?: Comment;
  onDone: () => void;
  foot?: boolean;
}): React.JSX.Element {
  const account = useAccount('google');
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (answering) field.current?.focus();
  }, [answering]);
  const send = (): void => {
    if (!text.trim()) return;
    if (!comment(room, text, answering?.id)) return toast('Comments are turned off');
    setText('');
    onDone();
  };
  if (!account)
    return (
      <button
        type='button'
        onClick={() => openUrl('https://accounts.google.com/', { preferApp: true })}
        className={cn(
          'flex min-h-12 shrink-0 items-center gap-3 text-sm text-(--primary)',
          foot && 'border-t border-(--hair) px-4'
        )}
      >
        <Icon name='account_circle' /> Sign in to add a comment
      </button>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className={cn('shrink-0', foot && 'border-t border-(--hair) px-3 py-2')}
    >
      {answering && (
        <p className='flex items-center gap-1 text-xs text-(--sub)'>
          <span className='truncate'>
            Replying to {answering.actorId ? answering.name : playerHandle()}: {answering.text}
          </span>
          <IconBtn icon='close' label='Do not reply' size={32} iconSize={16} onClick={onDone} />
        </p>
      )}
      <div className='flex items-center gap-3'>
        <AccountPicture size={foot ? 28 : 36} />
        <textarea
          ref={field}
          value={text}
          rows={1}
          maxLength={10_000}
          aria-label={answering ? 'Add a reply' : 'Add a comment'}
          placeholder={answering ? 'Add a reply...' : 'Add a comment...'}
          onChange={({ target }) => setText(target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
            event.preventDefault();
            send();
          }}
          className={cn(
            'field-sizing-content max-h-28 min-h-9 min-w-0 flex-1 resize-none text-base leading-6 outline-none placeholder:text-(--sub)',
            foot
              ? 'rounded-2xl bg-(--high) px-3 py-1.5'
              : 'border-b border-(--line) bg-transparent py-1 focus:border-(--text)'
          )}
        />
        <IconBtn
          icon='send'
          label={answering ? 'Send reply' : 'Comment'}
          disabled={!text.trim()}
          onClick={send}
        />
      </div>
    </form>
  );
}

/** The card under the video on a phone: how many there are and the best of them. */
export function CommentsCard({ room, onOpen }: { room: string; onOpen: () => void }): React.JSX.Element {
  const now = useNow(60_000);
  const said = (talk.use((s) => s.byRef[room]?.comments) ?? NONE).filter(({ at }) => at <= now + 1000);
  const best = said.filter(({ to }) => !to).sort((a, b) => b.likes - a.likes)[0];
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn('mt-3 block w-full rounded-xl bg-(--high) p-3 text-left text-sm @3xl:hidden', TAP)}
    >
      <span className='font-bold'>Comments</span>
      {!!said.length && <span className='pl-1.5 text-xs text-(--sub)'>{said.length}</span>}
      <span className='flex items-center gap-2 pt-2 text-xs leading-4'>
        {best ? (
          <>
            <Avatar name={best.name.replace(/^@/, '')} src={pictureOf(best.actorId)} size={24} />
            <span className='line-clamp-2'>{best.text}</span>
          </>
        ) : (
          <>
            <AccountPicture size={24} />
            <span className='flex-1 rounded-full bg-(--page) px-3 py-1.5 text-(--sub)'>
              See what people say
            </span>
          </>
        )}
      </span>
    </button>
  );
}
