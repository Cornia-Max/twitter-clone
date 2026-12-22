import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { useLive } from '../use-live';
import { signOut, useAccount } from '@/world/accounts';
import { timeAgo } from '@/ui/format';
import { hostOf, toUrl } from '../../engine/address';
import { reply, submit } from '../../hn/engine';
import { hn, placed, pointsAt } from '../../hn/state';
import { Login } from './login';
import { OwnText, RealText } from './hn-text';
import type { SurfaceProps } from '@/contracts/module';
import type { HnComment, HnThread } from '../../hn/state';

interface Item {
  id: string;
  title: string;
  url: string;
  points: number;
  author: string;
  comments: number;
  at: number;
  /** Exists only in this world. */
  sim?: boolean;
}

const asItem = (t: HnThread, now: number): Item => ({
  id: t.id,
  title: t.title,
  url: t.url,
  points: pointsAt(t, now),
  author: t.by,
  comments: t.comments.filter(({ at }) => at <= now).length,
  at: t.at,
  sim: true
});

const ago = (at: number): string => timeAgo(at, { style: 'long' });
const GREY = 'text-[#828282]';

const Sim = (): React.JSX.Element => (
  <span
    title='This thread exists only in this world. Its comments are written by AI, by people who do not exist.'
    className='ml-1.5 rounded-[3px] border border-[#ff6600] px-1 align-middle text-[9px] leading-3 font-bold text-[#ff6600]'
  >
    THIS WORLD
  </span>
);

interface PageProps {
  go: (to: string) => void;
  user?: string;
}

function Vote({ id, mine, user, go }: PageProps & { id: string; mine?: boolean }): React.JSX.Element {
  const { voted } = hn.use((s) => ({ voted: !!s.upvoted[id] }));
  if (mine) return <span className='w-4 shrink-0 text-center text-[#ff6600]'>*</span>;
  return (
    <button
      aria-label='Upvote'
      className={cn('grid h-5 w-4 shrink-0 place-items-center', voted && 'invisible')}
      onClick={() => (user ? hn.set((s) => void (s.upvoted[id] = clock.now())) : go('/login?goto=news'))}
    >
      <svg viewBox='0 0 10 10' width='10' height='10' aria-hidden>
        <path d='M5 1l4.5 8h-9z' fill='#828282' />
      </svg>
    </button>
  );
}

function Line({ item, n, go, user }: PageProps & { item: Item; n?: number }): React.JSX.Element {
  const { voted } = hn.use((s) => ({ voted: !!s.upvoted[item.id] }));
  const open = (): void => go(item.url || `/item?id=${item.id}`);
  const mine = item.sim && item.author === user;
  return (
    <div className='flex gap-1 pb-1.5'>
      {n !== undefined && (
        <span className={cn('w-7 shrink-0 text-right text-[13px] leading-[18px]', GREY)}>{n}.</span>
      )}
      <Vote id={item.id} mine={mine} user={user} go={go} />
      <div className='min-w-0'>
        <p className='text-[14px] leading-[18px] @3xl:text-[13.33px] @3xl:leading-4'>
          <button className='text-left' onClick={open}>
            {item.title}
          </button>
          {item.url && <span className={cn('ml-1 text-[11px]', GREY)}>({hostOf(item.url)})</span>}
          {item.sim && <Sim />}
        </p>
        <p className={cn('mt-0.5 text-[11px] leading-4 @3xl:text-[9.5px] @3xl:leading-3', GREY)}>
          {item.points + (voted ? 1 : 0)} {item.points + (voted ? 1 : 0) === 1 ? 'point' : 'points'} by{' '}
          <button
            className='hover:underline'
            onClick={() => go(item.sim ? `/item?id=${item.id}` : `/user?id=${item.author}`)}
          >
            {item.author}
          </button>{' '}
          {ago(item.at)}
          {voted && (
            <>
              {' | '}
              <button
                className='hover:underline'
                onClick={() => hn.set((s) => void delete s.upvoted[item.id])}
              >
                unvote
              </button>
            </>
          )}
          {' | '}
          <button className='hover:underline' onClick={() => hn.set((s) => void s.hidden.push(item.id))}>
            hide
          </button>
          {' | '}
          <button className='hover:underline' onClick={() => go(`/item?id=${item.id}`)}>
            {item.comments ? `${item.comments} ${item.comments === 1 ? 'comment' : 'comments'}` : 'discuss'}
          </button>
        </p>
      </div>
    </div>
  );
}

type Kind = 'top' | 'new' | 'best' | 'show' | 'ask';
const LISTS: Record<string, Kind> = {
  '/': 'top',
  '/news': 'top',
  '/newest': 'new',
  '/best': 'best',
  '/show': 'show',
  '/ask': 'ask'
};

function List({
  kind,
  page,
  path,
  ...props
}: PageProps & { kind: Kind; page: number; path: string }): React.JSX.Element {
  const now = useNow(30_000);
  const { data, loading, failed, reload } = useMirror(() => mirror.hackerNews(kind, 90), [kind]);
  const { threads, hidden } = hn.use((s) => ({ threads: s.threads, hidden: s.hidden }));
  const items = useMemo(() => {
    const ours = threads
      // Whoever hands it in has not come across it yet.
      .filter(({ at }) => at <= now)
      .filter((t) =>
        kind === 'show' ? /^show hn/i.test(t.title) : kind === 'ask' ? /^ask hn/i.test(t.title) : true
      )
      .map((t) => asItem(t, now));
    const real: Item[] = data ?? [];
    const all = kind === 'new' ? [...real, ...ours].sort((a, b) => b.at - a.at) : placed(real, ours, now);
    return all.filter(({ id }) => !hidden.includes(id));
  }, [data, threads, hidden, kind, now]);
  const shown = items.slice((page - 1) * 30, page * 30);
  if (loading && !data) return <p className='p-3 text-[13px]'>Loading...</p>;
  if (!shown.length)
    return (
      <p className='p-3 text-[13px]'>
        {failed ? 'Hacker News cannot be reached right now.' : 'Nothing here.'}{' '}
        {failed && (
          <button className='underline' onClick={reload}>
            Try again
          </button>
        )}
      </p>
    );
  return (
    <>
      {shown.map((item, i) => (
        <Line key={item.id} item={item} n={(page - 1) * 30 + i + 1} {...props} />
      ))}
      {items.length > page * 30 && (
        <button className='mt-2 ml-9 min-h-8 text-[13px]' onClick={() => props.go(`${path}?p=${page + 1}`)}>
          More
        </button>
      )}
    </>
  );
}

interface RealComment {
  id: number;
  author: string | null;
  text: string | null;
  created_at_i: number;
  children: RealComment[];
}

function Node({
  by,
  at,
  children,
  below,
  sim,
  onReply
}: {
  by: string;
  at: number;
  children: React.ReactNode;
  below?: React.ReactNode;
  sim?: boolean;
  onReply?: () => void;
}): React.JSX.Element {
  const [folded, setFolded] = useState(false);
  return (
    <div className='pt-3'>
      <p className={cn('text-[11px]', GREY)}>
        {by} {ago(at)} {sim && <span title='Written by AI. This person does not exist.'>(simulated)</span>}{' '}
        <button
          aria-label={folded ? 'Expand' : 'Collapse'}
          className='px-1'
          onClick={() => setFolded(!folded)}
        >
          [{folded ? '+' : '–'}]
        </button>
      </p>
      {!folded && (
        <>
          <div className='mt-1 text-[13px] leading-[1.4] break-words text-black @3xl:text-[12px]'>
            {children}
          </div>
          {onReply && (
            <button className='mt-1 min-h-6 text-[11px] underline' onClick={onReply}>
              reply
            </button>
          )}
          <div className='ml-4 @3xl:ml-10'>{below}</div>
        </>
      )}
    </div>
  );
}

function RealTree({ comments, go }: { comments: RealComment[]; go: PageProps['go'] }): React.JSX.Element {
  return (
    <>
      {comments
        .filter(({ author, text }) => author && text)
        .map((comment) => (
          <Node
            key={comment.id}
            by={comment.author ?? ''}
            at={clock.sameAge(comment.created_at_i * 1000)}
            below={<RealTree comments={comment.children} go={go} />}
          >
            <RealText html={comment.text ?? ''} onOpen={go} />
          </Node>
        ))}
    </>
  );
}

function RealThread({ id, ...props }: PageProps & { id: string }): React.JSX.Element {
  const { data, loading, reload } = useLive(async () => {
    const answer = await mirror.raw(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(id)}`);
    if (answer?.status !== 200) return null;
    return JSON.parse(answer.body) as {
      title: string | null;
      url: string | null;
      points: number | null;
      author: string;
      text: string | null;
      created_at_i: number;
      children: RealComment[];
    };
  }, id);
  if (!data)
    return (
      <p className='p-3 text-[13px]'>
        {loading ? 'Loading...' : 'No such item, or Hacker News cannot be reached right now. '}
        {!loading && (
          <button className='underline' onClick={reload}>
            Try again
          </button>
        )}
      </p>
    );
  const count = (list: RealComment[]): number =>
    list.reduce((sum, one) => sum + (one.text ? 1 : 0) + count(one.children), 0);
  return (
    <div data-page-title={`${data.title ?? `Comment by ${data.author}`} | Hacker News`} className='px-1'>
      {data.title && (
        <Line
          item={{
            id,
            title: data.title,
            url: data.url ?? '',
            points: data.points ?? 1,
            author: data.author,
            comments: count(data.children),
            at: clock.sameAge(data.created_at_i * 1000)
          }}
          {...props}
        />
      )}
      {data.text && (
        <div className='my-2 ml-5 text-[13px] leading-[1.4]'>
          <RealText html={data.text} onOpen={props.go} />
        </div>
      )}
      <p className={cn('my-3 ml-5 text-[12px]', GREY)}>The real thread, read only.</p>
      <RealTree comments={data.children} go={props.go} />
    </div>
  );
}

function Write({ button, onSend }: { button: string; onSend: (text: string) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <form
      className='my-3'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        onSend(text);
        setText('');
      }}
    >
      <textarea
        aria-label={button}
        rows={5}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className='block w-full max-w-[520px] border border-[#767676] bg-white p-1.5 font-mono text-[13px] text-black'
      />
      <button className='mt-2 rounded-[3px] border border-[#767676] bg-[#efefef] px-2 py-1 text-[13px] text-black'>
        {button}
      </button>
    </form>
  );
}

function SimTree({
  thread,
  parent,
  user,
  go,
  now
}: PageProps & { thread: HnThread; parent?: string; now: number }): React.JSX.Element {
  const [answering, setAnswering] = useState<string | null>(null);
  const mine = (c: HnComment): boolean => c.parentId === parent && (!c.seed || c.at <= now);
  return (
    <>
      {thread.comments.filter(mine).map((comment) => (
        <Node
          key={comment.id}
          by={comment.by}
          at={comment.at}
          sim={!!comment.seed}
          onReply={() =>
            user
              ? setAnswering(answering === comment.id ? null : comment.id)
              : go(`/login?goto=${encodeURIComponent(`item?id=${thread.id}`)}`)
          }
          below={
            <>
              {answering === comment.id && user && (
                <Write
                  button='reply'
                  onSend={(text) => {
                    reply(thread.id, text, user, comment.id);
                    setAnswering(null);
                  }}
                />
              )}
              <SimTree thread={thread} parent={comment.id} user={user} go={go} now={now} />
            </>
          }
        >
          <OwnText text={comment.text} onOpen={go} />
        </Node>
      ))}
    </>
  );
}

function SimThread({ thread, user, go }: PageProps & { thread: HnThread }): React.JSX.Element {
  const now = useNow(30_000);
  return (
    <div data-page-title={`${thread.title} | Hacker News`} className='px-1'>
      <Line item={asItem(thread, now)} user={user} go={go} />
      {thread.text && (
        <div className='my-2 ml-5 text-[13px] leading-[1.4]'>
          <OwnText text={thread.text} onOpen={go} />
        </div>
      )}
      <div className='ml-5'>
        <Write
          button='add comment'
          onSend={(text) =>
            user
              ? reply(thread.id, text, user)
              : go(`/login?goto=${encodeURIComponent(`item?id=${thread.id}`)}`)
          }
        />
        <SimTree thread={thread} user={user} go={go} now={now} />
        {!thread.comments.length && <p className={cn('py-4 text-[13px]', GREY)}>No comments yet.</p>}
      </div>
    </div>
  );
}

function Submit({ user, go, start }: PageProps & { start: URLSearchParams }): React.JSX.Element {
  const [error, setError] = useState('');
  if (!user) return <Login goTo={() => go('/submit')} />;
  return (
    <form
      className='max-w-[560px] p-2 text-[13px]'
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const [title, address, text] = ['title', 'url', 'text'].map((name) => String(form.get(name)).trim());
        const url = address ? (toUrl(/^https?:/i.test(address) ? address : `https://${address}`) ?? '') : '';
        if (!title) return setError('Please enter a title.');
        if (title.length > 80)
          return setError(`Please limit title to 80 characters. This had ${title.length}.`);
        if (address && !url) return setError('That is not a valid url.');
        if (!url && !text) return setError('Please enter a url or text.');
        const thread = submit({ title, url, text: text || undefined, by: user });
        go(`/item?id=${thread.id}`);
      }}
    >
      {error && <p className='pb-3'>{error}</p>}
      {(['title', 'url'] as const).map((name) => (
        <label key={name} className='mb-2 flex items-center gap-2'>
          <span className={cn('w-10', GREY)}>{name}</span>
          <input
            name={name}
            defaultValue={(start.get(name[0]) ?? '').slice(0, name === 'url' ? 2000 : 80)}
            className='h-8 min-w-0 flex-1 border border-[#767676] bg-white px-1.5 text-black'
            autoCapitalize='off'
          />
        </label>
      ))}
      <label className='mb-2 flex gap-2'>
        <span className={cn('w-10', GREY)}>text</span>
        <textarea
          name='text'
          rows={6}
          className='min-w-0 flex-1 border border-[#767676] bg-white p-1.5 font-mono text-black'
        />
      </label>
      <button className='ml-12 rounded-[3px] border border-[#767676] bg-[#efefef] px-2 py-1 text-black'>
        submit
      </button>
      <p className={cn('mt-5 ml-12 leading-5', GREY)}>
        Leave url blank to submit a question for discussion. If there is a url, text is optional. Begin the
        title with &quot;Show HN:&quot; when people can try what you made. This reaches the readers of this
        world only, never the real site.
      </p>
    </form>
  );
}

function User({ name, go }: PageProps & { name: string }): React.JSX.Element {
  const { threads } = hn.use((s) => ({ threads: s.threads }));
  const now = useNow(60_000);
  const account = useAccount('hackernews');
  const own = account?.username === name;
  const { data } = useLive(async () => {
    if (own) return null;
    const answer = await mirror.raw(
      `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(name)}.json`
    );
    return answer?.status === 200
      ? (JSON.parse(answer.body) as { karma: number; created: number; about?: string } | null)
      : null;
  }, `${name} ${own}`);
  const mine = threads.filter(({ mine }) => mine);
  const karma = own ? 1 + mine.reduce((sum, thread) => sum + pointsAt(thread, now) - 1, 0) : data?.karma;
  const created = own ? account.createdAt : data && data.created * 1000;
  return (
    <div className='p-2 text-[13px] leading-6'>
      <p>user: {name}</p>
      <p>
        created:{' '}
        {created
          ? new Date(created).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
          : 'unknown'}
      </p>
      <p>karma: {karma ?? 'unknown'}</p>
      {data?.about && (
        <div className='mt-1'>
          about: <RealText html={data.about} onOpen={go} />
        </div>
      )}
      {own && (
        <div className='mt-4'>
          <p>submissions:</p>
          {mine.map((thread) => (
            <Line key={thread.id} item={asItem(thread, now)} user={name} go={go} />
          ))}
          {!mine.length && <p className={GREY}>none yet</p>}
        </div>
      )}
    </div>
  );
}

/** news.ycombinator.com: the real front page, with threads of this world among them, each with its mark. */
export default function HackerNews({ path, navigate }: SurfaceProps): React.JSX.Element {
  const url = new URL(path, 'https://news.ycombinator.com');
  const page = url.pathname.replace(/\/$/, '') || '/';
  const account = useAccount('hackernews');
  const user = account?.username;
  const { threads } = hn.use((s) => ({ threads: s.threads }));
  const id = url.searchParams.get('id') ?? '';
  const go = (to: string): void => navigate(to);
  const props: PageProps = { go, user };
  const thread = threads.find((one) => one.id === id);
  const kind = LISTS[page];
  const nav: [string, string][] = [
    ['new', '/newest'],
    ['best', '/best'],
    ['ask', '/ask'],
    ['show', '/show'],
    ['submit', '/submit']
  ];

  return (
    <div
      className='@container h-full overflow-y-auto bg-white font-[Verdana,Geneva,sans-serif] text-black'
      style={{ colorScheme: 'light' }}
    >
      <div
        className='mx-auto w-full bg-[#f6f6ef] @3xl:my-2 @3xl:w-[85%]'
        data-page-title={kind === 'top' ? 'Hacker News' : undefined}
      >
        <header className='flex flex-wrap items-center gap-x-1.5 gap-y-1 bg-[#ff6600] p-1 text-[13px] leading-5'>
          <button
            aria-label='Hacker News'
            className='grid size-5 place-items-center border border-white text-xs font-bold text-white'
            onClick={() => go('/')}
          >
            Y
          </button>
          <button className='mr-1 font-bold' onClick={() => go('/')}>
            Hacker News
          </button>
          <nav className='flex flex-1 flex-wrap gap-x-1.5'>
            {nav.map(([label, to], i) => (
              <span key={to}>
                {i > 0 && '| '}
                <button className={cn('min-h-6', page === to && 'text-white')} onClick={() => go(to)}>
                  {label}
                </button>
              </span>
            ))}
          </nav>
          {user ? (
            <span>
              <button onClick={() => go(`/user?id=${user}`)}>{user}</button> |{' '}
              <button onClick={() => signOut('hackernews')}>logout</button>
            </span>
          ) : (
            <button onClick={() => go('/login?goto=news')}>login</button>
          )}
        </header>
        <main className='min-h-64 pt-2.5 pb-3'>
          {kind ? (
            <List
              key={page}
              kind={kind}
              page={Math.max(1, Number(url.searchParams.get('p')) || 1)}
              path={page}
              {...props}
            />
          ) : page === '/item' && thread ? (
            <SimThread key={id} thread={thread} {...props} />
          ) : page === '/item' && /^\d+$/.test(id) ? (
            <RealThread key={id} id={id} {...props} />
          ) : page === '/submit' || page === '/submitlink' ? (
            <Submit {...props} start={url.searchParams} />
          ) : page === '/login' ? (
            <Login goTo={() => go(`/${(url.searchParams.get('goto') ?? 'news').replace(/^\/+/, '')}`)} />
          ) : page === '/user' && id ? (
            <User key={id} name={id} {...props} />
          ) : (
            <p className='p-3 text-[13px]'>
              No such item.{' '}
              <button className='underline' onClick={() => go('/')}>
                Front page
              </button>
            </p>
          )}
        </main>
        <footer className='border-t-2 border-[#ff6600] py-3 text-center text-[11px]'>
          Real stories are mirrored, read only. <Sim /> marks threads that exist only here; their comments are
          written by AI.
        </footer>
      </div>
    </div>
  );
}
