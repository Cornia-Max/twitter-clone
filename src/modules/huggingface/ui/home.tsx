import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { getHub, useHub } from '../data/client';
import { time } from '../data/api';
import { useMe } from '../engine/me';
import { canSee, ownerAvatar } from '../engine/repos';
import { hub, liveRepos, repos } from '../engine/state';
import { A, btn, Empty, HF_LOGO, Icon, link, Offline, Pills, soft, Time, Waiting, Who, wrap } from './kit';
import { AccountLinks, CREATE } from './frame';
import { fromDataset, fromModel, fromRecord, fromSpace, mergeInto, RepoCard } from './cards';
import { More, useTrendingScores } from './browse';
import { Pitch } from './pitch';
import type { RepoType } from '@/contracts/hub';
import type { DatasetsPage, ListedDataset, ListedModel, ModelsPage, Paper, SpacesPage } from '../data/api';
import type { Listed } from './cards';
import type { IconName } from '../data/icons';

/** The trending lists of the front page, with this world's own repos where they belong. */
export function useTrending(
  type: RepoType,
  count: number
): { list: Listed[]; loading: boolean; failed: boolean; reload: () => void } {
  const found = useHub<ModelsPage & DatasetsPage & SpacesPage>(
    `/${type}s-json?sort=trending&withCount=true&p=0`
  );
  const scores = useTrendingScores(type);
  repos.use();
  const now = clock.now();
  const { data } = found;
  const real = [
    ...(data?.models ?? []).map(fromModel),
    ...(data?.datasets ?? []).map(fromDataset),
    ...(data?.spaces ?? []).map(fromSpace)
  ].map((repo, i, all) => ({ ...repo, trending: scores.get(repo.id) ?? all.length - i }));
  const ours = liveRepos()
    .filter((repo) => repo.type === type && !repo.private && !repo.disabled)
    .map((repo) => fromRecord(repo, now))
    .filter(({ trending = 0 }) => trending >= 1);
  return { ...found, list: mergeInto(real, ours, 'trending', true, false).slice(0, count) };
}

const COLUMNS: { type: RepoType; title: string; icon: IconName; more: string }[] = [
  { type: 'model', title: 'Models', icon: 'models', more: 'Browse 2M+ models' },
  { type: 'space', title: 'Spaces', icon: 'spaces', more: 'Browse 1M+ applications' },
  { type: 'dataset', title: 'Datasets', icon: 'datasets', more: 'Browse 500k+ datasets' }
];

/** The page everybody sees who is not logged in. */
export function Landing(): React.JSX.Element {
  const art = 'https://huggingface.co/front/assets/homepage/models';
  return (
    <main className='flex-1'>
      <div className={cn(wrap, 'pt-2 @3xl:pt-14')}>
        <div className='relative flex flex-col justify-center overflow-hidden rounded-[25px] bg-gray-950 @max-5xl:items-center @max-5xl:pt-14 @max-5xl:text-center @5xl:h-[620px] @5xl:p-16 dark:bg-gray-900/60'>
          <img src={HF_LOGO} alt='' className='relative z-1 -mt-3 mb-7 w-20' />
          <h1 className='relative z-1 mb-8 max-w-lg px-3 text-4xl font-bold text-balance text-white @5xl:mb-10 @5xl:px-0 @5xl:text-5xl'>
            The AI community building the future.
          </h1>
          <p className='relative z-1 max-w-lg text-balance text-gray-300/80 @max-5xl:mb-9 @max-5xl:px-6 @5xl:pr-6 @5xl:text-lg'>
            The platform where the machine learning community collaborates on models, datasets, and
            applications.
          </p>
          <div className='relative z-1 flex items-center gap-2.5 text-sm whitespace-nowrap text-white @max-5xl:mb-12 @5xl:mt-11 @5xl:gap-3.5 @5xl:text-base'>
            <A
              to='/spaces'
              className='flex h-10 items-center rounded-full border border-gray-600 bg-linear-to-r from-transparent via-white/5 to-transparent px-[1.35rem] leading-none shadow-xl hover:via-white/10'
            >
              Explore AI Apps
            </A>
            <span className='opacity-50'>or</span>
            <A
              to='/models'
              className='text-gray-200 underline decoration-gray-600 underline-offset-8 hover:decoration-gray-300'
            >
              Browse 2M+ models
            </A>
          </div>
          <span className='pointer-events-none absolute -top-20 left-1/4 size-[450px] rounded-full bg-indigo-500/10 blur-3xl' />
          <img
            src={`${art}-mobile.webp`}
            alt=''
            className='pointer-events-none relative select-none @5xl:hidden'
          />
          <img
            src={`${art}-tablet.webp`}
            alt=''
            className='pointer-events-none absolute right-0 bottom-0 hidden h-[650px] select-none @5xl:block @7xl:hidden'
          />
          <img
            src={`${art}.webp`}
            alt=''
            className='pointer-events-none absolute right-0 bottom-0 hidden h-[650px] select-none @7xl:block'
          />
        </div>
      </div>
      <TrendingColumns />
      <Pitch />
    </main>
  );
}

function TrendingColumns(): React.JSX.Element {
  const rule = 'h-px flex-1 from-gray-200 to-transparent dark:from-gray-800';
  return (
    <div className={cn(wrap, 'mb-16 pt-12 @2xl:mb-32 @2xl:pt-20')}>
      <div className='mb-10 flex items-center justify-center gap-2 text-xl font-bold @2xl:mb-14'>
        <span className={cn(rule, 'bg-linear-to-l')} />
        Trending on
        <img src={HF_LOGO} alt='Hugging Face' className='w-8' />
        this week
        <span className={cn(rule, 'bg-linear-to-r')} />
      </div>
      <div className='relative grid gap-6 @5xl:grid-cols-3'>
        <span className='pointer-events-none absolute top-24 h-96 w-full -rotate-2 rounded-[50%] bg-linear-to-br from-indigo-200/30 to-red-100/40 blur-2xl dark:from-indigo-500/10 dark:to-red-500/10' />
        {COLUMNS.map((column) => (
          <TrendingColumn key={column.type} {...column} />
        ))}
      </div>
    </div>
  );
}

function TrendingColumn({ type, title, icon, more }: (typeof COLUMNS)[number]): React.JSX.Element {
  const { list, loading, failed, reload } = useTrending(type, 5);
  return (
    <section className='relative flex min-w-0 flex-col items-stretch text-center'>
      <h2 className='mb-5 flex items-center justify-center gap-2 text-lg font-semibold'>
        <Icon name={icon} className='text-gray-500' />
        {title}
      </h2>
      <div className='mb-3 flex flex-col gap-2.5 rounded-xl bg-white/40 p-3 text-left @2xl:mb-7 dark:bg-gray-900/40'>
        {loading ? (
          <Waiting rows={5} className='space-y-2.5!' />
        ) : failed && !list.length ? (
          <Offline reload={reload} what='this list' />
        ) : (
          list.map((repo) => (
            <div key={repo.provenance + repo.id} className='@container'>
              <RepoCard repo={repo} plain />
            </div>
          ))
        )}
      </div>
      <More to={`/${type}s`}>{more}</More>
    </section>
  );
}

/* ------------------------------------------------------- signed in -------------------------------------------------- */

interface Post {
  slug: string;
  rawContent: string;
  author: { name?: string; fullname?: string; avatarUrl?: string };
  publishedAt: string;
  url: string;
  numComments?: number;
  reactions?: { reaction: string; count: number }[];
  attachments?: { type?: string; url?: string }[];
}
interface Item {
  at: number;
  kind: 'model' | 'dataset' | 'space' | 'paper' | 'post';
  key: string;
  node: React.ReactNode;
}

/** New repos of everybody the player follows. */
function useFollowed(names: string[]): Listed[] {
  const [list, setList] = useState<Listed[]>([]);
  const key = names.slice(0, 8).join(',');
  useEffect(() => {
    let alive = true;
    const latest =
      '&sort=createdAt&direction=-1&limit=4&expand[]=createdAt&expand[]=likes&expand[]=downloads&expand[]=pipeline_tag&expand[]=lastModified';
    void Promise.all(
      (key ? key.split(',') : []).flatMap((name) => [
        getHub<(ListedModel & { createdAt?: string })[]>(`/api/models?author=${name}${latest}`).then(
          ({ data }) => (data ?? []).map((item) => ({ ...fromModel(item), createdAt: time(item.createdAt) }))
        ),
        getHub<(ListedDataset & { createdAt?: string })[]>(
          `/api/datasets?author=${name}${latest.replace('&expand[]=pipeline_tag', '')}`
        ).then(({ data }) =>
          (data ?? []).map((item) => ({ ...fromDataset(item), createdAt: time(item.createdAt) }))
        )
      ])
    ).then((found) => alive && setList(found.flat()));
    return () => {
      alive = false;
    };
  }, [key]);
  return list;
}

const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'model', label: 'Models' },
  { id: 'dataset', label: 'Datasets' },
  { id: 'space', label: 'Spaces' },
  { id: 'paper', label: 'Papers' },
  { id: 'post', label: 'Posts' }
] as const;

export function Home(): React.JSX.Element {
  const me = useMe();
  const { follows } = hub.use();
  repos.use();
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('all');
  const [trending, setTrending] = useState<'all' | RepoType>('all');
  const followed = useFollowed(Object.keys(follows));
  const posts = useHub<{ socialPosts: Post[] }>('/api/posts?limit=12');
  const papers = useHub<Paper[]>('/api/daily_papers?limit=6');
  const now = clock.now();

  const items: Item[] = [
    ...liveRepos()
      .filter(
        (repo) =>
          canSee(repo) &&
          !repo.private &&
          !repo.disabled &&
          now - (repo.publishedAt ?? repo.createdAt) < 30 * DAY
      )
      .filter((repo) => repo.by !== 'fictional' || follows[repo.owner.toLowerCase()])
      .map((repo): Item => ({
        at: repo.publishedAt ?? repo.createdAt,
        kind: repo.type,
        key: repo.key,
        node: (
          <NewRepo
            repo={fromRecord(repo, now)}
            avatarUrl={ownerAvatar(repo)}
            at={repo.publishedAt ?? repo.createdAt}
          />
        )
      })),
    ...followed
      .filter(({ createdAt = 0 }) => createdAt <= now)
      .map((repo): Item => ({
        at: repo.createdAt ?? 0,
        kind: repo.type,
        key: repo.type + repo.id,
        node: <NewRepo repo={repo} avatarUrl={repo.avatarUrl} at={repo.createdAt ?? 0} />
      })),
    ...(posts.data?.socialPosts ?? []).map((post): Item => ({
      at: time(post.publishedAt),
      kind: 'post',
      key: post.slug,
      node: <PostCard post={post} />
    })),
    ...(papers.data ?? []).map((entry): Item => ({
      at: time(entry.paper.submittedOnDailyAt ?? entry.publishedAt),
      kind: 'paper',
      key: entry.paper.id,
      node: (
        <article>
          <p className='mb-1.5 flex items-center gap-1.5 text-sm text-gray-500'>
            <Icon name='papers' /> Daily paper
          </p>
          <A to={`/papers/${entry.paper.id}`} className='font-semibold hover:underline'>
            {entry.paper.title}
          </A>
          <p className='mt-1 line-clamp-2 text-sm text-gray-500'>
            {entry.paper.ai_summary ?? entry.paper.summary}
          </p>
        </article>
      )
    }))
  ]
    .filter((item) => kind === 'all' || item.kind === kind)
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);

  return (
    <main className={cn(wrap, 'grid flex-1 content-start gap-6 pb-16 @5xl:grid-cols-12')}>
      <nav className={cn('hidden border-r pt-6 pr-2 @5xl:col-span-3 @5xl:block @7xl:col-span-2', soft)}>
        <div className='mb-2 flex gap-2'>
          {CREATE.map(([label, to, icon]) => (
            <A key={to} to={to} title={label} aria-label={label} className={cn(btn, 'flex-1 text-sm')}>
              <Icon name='new' className='mr-1 text-[0.6rem] text-gray-400' />
              <Icon name={icon} />
            </A>
          ))}
        </div>
        <div className='-mx-3 text-[.95rem]'>
          <AccountLinks />
        </div>
      </nav>
      <section className='min-w-0 pt-6 @5xl:col-span-5 @7xl:col-span-6'>
        <div className='mb-5 flex flex-wrap items-center gap-3'>
          <h1 className='flex items-center text-lg font-semibold'>
            <Icon name='activity' className='mr-2 text-gray-500' />
            {Object.keys(follows).length ? 'Following' : `Welcome, ${me?.username ?? ''}`}
          </h1>
          <Pills small options={KINDS} value={kind} onChange={setKind} />
        </div>
        {!items.length && (posts.loading || papers.loading) ? (
          <Waiting />
        ) : posts.failed && !items.length ? (
          <Offline reload={posts.reload} what='the feed' />
        ) : items.length ? (
          <div className='space-y-4'>
            {items.map((item) => (
              <div
                key={item.key}
                className='rounded-xl border border-gray-100 p-4 shadow-xs dark:border-gray-800'
              >
                {item.node}
              </div>
            ))}
          </div>
        ) : (
          <Empty>Nothing here yet. Follow people and organizations to see what they release.</Empty>
        )}
      </section>
      <aside className={cn('min-w-0 pt-6 @5xl:col-span-4 @5xl:border-l @5xl:pl-6', soft)}>
        <div className='mb-4 flex flex-wrap items-center gap-3'>
          <h2 className='flex items-center text-lg font-semibold'>
            <Icon name='fire' className='mr-2 text-gray-500' />
            Trending
          </h2>
          <Pills
            small
            options={
              [
                { id: 'all', label: 'All' },
                ...COLUMNS.map(({ type, title }) => ({ id: type, label: title }))
              ] as { id: 'all' | RepoType; label: string }[]
            }
            value={trending}
            onChange={setTrending}
          />
        </div>
        <TrendingList kind={trending} />
      </aside>
    </main>
  );
}

function TrendingList({ kind }: { kind: 'all' | RepoType }): React.JSX.Element {
  const lists = {
    model: useTrending('model', 8),
    space: useTrending('space', 8),
    dataset: useTrending('dataset', 8)
  };
  const shown =
    kind === 'all'
      ? [0, 1, 2, 3]
          .flatMap((i) => [lists.model.list[i], lists.space.list[i], lists.dataset.list[i]])
          .filter(Boolean)
      : lists[kind].list;
  if (!shown.length)
    return lists.model.failed ? (
      <Offline reload={lists.model.reload} what='the trending list' />
    ) : (
      <Waiting rows={6} />
    );
  return (
    <div className='space-y-3'>
      {shown.map((repo) => (
        <div key={repo.type + repo.provenance + repo.id} className='@container'>
          <RepoCard repo={repo} />
        </div>
      ))}
    </div>
  );
}

function NewRepo({
  repo,
  avatarUrl,
  at
}: {
  repo: Listed;
  avatarUrl?: string;
  at: number;
}): React.JSX.Element {
  const owner = repo.id.split('/')[0];
  return (
    <article>
      <p className='mb-2 flex flex-wrap items-center gap-x-1.5 text-sm text-gray-500'>
        <Who
          name={owner}
          avatarUrl={avatarUrl}
          provenance={repo.provenance}
          size={16}
          className='text-gray-800 dark:text-gray-200'
        />
        {`published a ${repo.type === 'space' ? 'Space' : repo.type}`}
        <Time at={at} className='text-xs text-gray-400' />
      </p>
      <div className='@container'>
        <RepoCard repo={repo} />
      </div>
    </article>
  );
}

function PostCard({ post }: { post: Post }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const long = post.rawContent.length > 420;
  const image = post.attachments?.find(({ url }) => url && /\.(png|jpe?g|webp|gif)$/i.test(url))?.url;
  return (
    <article>
      <p className='mb-2 flex items-center gap-1.5 text-sm text-gray-500'>
        <Who
          name={post.author.name ?? 'user'}
          avatarUrl={post.author.avatarUrl}
          size={20}
          className='text-gray-800 dark:text-gray-200'
        />
        posted
        <Time at={time(post.publishedAt)} className='text-xs text-gray-400' />
        <SimMark provenance='mirrored' />
      </p>
      <p
        className={cn(
          'text-[.95rem] leading-6 break-words whitespace-pre-line',
          long && !open && 'line-clamp-6'
        )}
      >
        {post.rawContent}
      </p>
      {long && !open && (
        <button
          type='button'
          onClick={() => setOpen(true)}
          className={cn(link, 'mt-1 cursor-pointer text-sm text-gray-500')}
        >
          See more
        </button>
      )}
      {image && (
        <img
          src={image}
          alt=''
          loading='lazy'
          className='mt-3 max-h-80 rounded-lg border border-gray-100 object-contain dark:border-gray-800'
        />
      )}
      <p className='mt-3 flex items-center gap-2 text-sm text-gray-500'>
        {(post.reactions ?? []).map(({ reaction, count }) => (
          <span key={reaction} className='rounded-lg border border-gray-100 px-1.5 dark:border-gray-800'>
            {reaction} {count}
          </span>
        ))}
        <A to={post.url} className='flex items-center gap-1 hover:underline'>
          <Icon name='comments' />
          {post.numComments ?? 0}
        </A>
      </p>
    </article>
  );
}
