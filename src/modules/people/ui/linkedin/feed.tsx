import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Bookmark, CalendarDays, FileText, Image as ImageIcon, Users } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { clock, HOUR, useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { openUrl } from '@/os/api';
import { Menu } from '@/ui/menu';
import { timeAgo } from '@/ui/format';
import { useCompany } from '@/world/company';
import { feedIsOld, reactionsAt, refreshFeed } from '../../engine/feed';
import { pageFollowers, profileViews, suggestPeople } from '../../engine/network';
import { linkedin, ME, members, PAGE, posts, useMe } from '../../engine/state';
import { Composer } from './composer';
import { Icon } from './icons';
import {
  Bones,
  Button,
  Card,
  Cover,
  Empty,
  Face,
  Go,
  Small,
  Silent,
  SubBar,
  Trouble,
  useNav,
  useWho,
  useLoad
} from './kit';
import { ConnectButton } from './network';
import { PostCard } from './post';
import type { Post } from '../../engine/types';

const STEP = 8;

export function Feed(): React.JSX.Element {
  const [writing, setWriting] = useState(false);
  const [order, setOrder] = useState<'top' | 'recent'>('top');
  const [shown, setShown] = useState(STEP);
  const all = posts.use((s) => s.items);
  const now = useNow(HOUR);
  const end = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = arrange(all, order, now);
  const [state, load] = useLoad('feed', (again) => {
    if (!again) void suggestPeople().catch(() => undefined);
    if (!brainAvailable('live') || (!again && !feedIsOld())) return undefined;
    return refreshFeed().then((ok) => ok || Promise.reject(new Error('Nothing came')));
  });
  const more = list.length > shown;
  useEffect(() => {
    if (!end.current) return;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setShown((n) => n + STEP), {
      rootMargin: '600px'
    });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more]);
  return (
    <div ref={scroller} className='h-full overflow-y-auto'>
      <div className='mx-auto grid max-w-[1128px] items-start gap-2 @3xl:gap-6 @3xl:px-4 @3xl:py-6 @4xl:grid-cols-[225px_minmax(0,1fr)] @5xl:grid-cols-[225px_minmax(0,1fr)_300px] @7xl:px-0'>
        <Rail side='me' className='hidden @4xl:block' />
        <div className='min-w-0'>
          <Card className='hidden px-4 pt-3 pb-1 @3xl:block'>
            <div className='flex gap-2'>
              <Go to='/me' label='Your profile'>
                <Face id={ME} size={48} />
              </Go>
              <button
                type='button'
                className='h-12 flex-1 rounded-full px-4 text-left text-[14px] font-semibold text-(--li-soft) shadow-[inset_0_0_0_1px_var(--li-rule)] hover:bg-(--li-hover)'
                onClick={() => setWriting(true)}
              >
                Start a post
              </button>
            </div>
            <div className='mt-1 flex justify-around'>
              <Quick
                icon={<ImageIcon size={22} className='text-[#378fe9]' />}
                label='Media'
                onClick={() => setWriting(true)}
              />
              <Quick
                icon={<CalendarDays size={22} className='text-[#c37d16]' />}
                label='Hiring'
                to='/hiring'
              />
              <Quick
                icon={<FileText size={22} className='text-[#e06847]' />}
                label='Write article'
                onClick={() => setWriting(true)}
              />
            </div>
          </Card>
          <div className='my-2 hidden items-center gap-2 text-[12px] text-(--li-soft) @3xl:flex'>
            <span className='h-px flex-1 bg-(--li-rule)' />
            <Menu
              align='end'
              trigger={
                <button type='button'>
                  Sort by: <b className='text-(--li-text)'>{order === 'top' ? 'Top' : 'Recent'} ▾</b>
                </button>
              }
              items={[
                { label: 'Top', checked: order === 'top', onSelect: () => setOrder('top') },
                { label: 'Recent', checked: order === 'recent', onSelect: () => setOrder('recent') }
              ]}
            />
          </div>
          {state === 'loading' && list.length > 0 && (
            <div className='h-1 animate-pulse bg-(--li-blue)' role='status' aria-label='Loading new posts' />
          )}
          <div className='space-y-2'>
            {list.slice(0, shown).map((post, i) => (
              <div key={post.id} className='space-y-2'>
                <PostCard post={post} />
                {i === 2 && <PeopleStrip />}
              </div>
            ))}
          </div>
          {!list.length && state === 'loading' && (
            <Card>
              <Bones rows={4} />
            </Card>
          )}
          {!list.length && state !== 'loading' && (
            <Card>
              <Empty
                art='people'
                title='Your feed starts with your network'
                text='Connect with people and follow companies to see what they post.'
              >
                <Button look='line' onClick={() => setWriting(true)}>
                  Start a post
                </Button>
                {brainAvailable('live') && <Button onClick={load}>Load posts</Button>}
              </Empty>
              <Silent what='Nobody can post' />
            </Card>
          )}
          {state === 'failed' && list.length > 0 && (
            <Trouble text='New posts could not be loaded.' onRetry={load} />
          )}
          {list.length > shown ? (
            <div ref={end} className='h-24' />
          ) : (
            list.length > 0 && (
              <div className='flex flex-col items-center gap-3 py-8'>
                <Small>You’re all caught up</Small>
                <Button look='grey' busy={state === 'loading'} onClick={load}>
                  Show more posts
                </Button>
              </div>
            )
          )}
        </div>
        <Rail side='news' className='hidden @5xl:block' />
      </div>
      <Composer open={writing} onClose={() => setWriting(false)} />
    </div>
  );
}
function Quick({
  icon,
  label,
  onClick,
  to
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  to?: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <button
      type='button'
      className='flex h-12 items-center gap-2 rounded px-3 text-[14px] font-semibold text-(--li-soft) hover:bg-(--li-hover)'
      onClick={onClick ?? (() => navigate(to ?? '/feed'))}
    >
      {icon} {label}
    </button>
  );
}

/** "Top" weighs freshness against how much it moves people; the player's own newest post stays on top for a while. */
function arrange(all: Post[], order: 'top' | 'recent', now: number): Post[] {
  const visible = all.filter((p) => !p.deleted && p.at <= clock.now());
  if (order === 'recent') return [...visible].sort((a, b) => b.at - a.at);
  const score = (p: Post): number =>
    (Math.log10(reactionsAt(p, now) + 10) + (p.authorId === ME || p.authorId === PAGE ? 1.4 : 0)) /
    (1 + Math.max(0, now - p.at) / (20 * HOUR));
  return [...visible].sort((a, b) => score(b) - score(a));
}

function PeopleStrip(): React.JSX.Element | null {
  const { suggested, dismissed } = members.use((s) => ({ suggested: s.suggested, dismissed: s.dismissed }));
  const { connections } = linkedin.use((s) => ({ connections: s.connections }));
  const ids = suggested.filter((id) => !connections[id] && !dismissed.includes(id)).slice(0, 8);
  if (ids.length < 2) return null;
  return (
    <Card className='py-3'>
      <div className='flex items-center justify-between px-4'>
        <h2 className='text-[16px] font-semibold'>People you may know</h2>
        <Go to='/mynetwork' className='text-[14px] font-semibold text-(--li-soft) hover:underline'>
          Show all
        </Go>
      </div>
      <div className='mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]'>
        {ids.map((id) => (
          <Mate key={id} id={id} />
        ))}
      </div>
    </Card>
  );
}
function Mate({ id }: { id: string }): React.JSX.Element {
  const who = useWho(id);
  return (
    <div className='flex w-[170px] shrink-0 flex-col items-center rounded-lg border border-(--li-line) p-3 text-center'>
      <Go to={who.path} className='flex flex-col items-center'>
        <Face id={id} size={72} />
        <b className='mt-2 line-clamp-1 text-[14px]'>{who.name}</b>
        <Small className='line-clamp-2 h-8'>{who.headline}</Small>
      </Go>
      <ConnectButton id={id} className='mt-3 w-full' />
    </div>
  );
}

/* --------------------------------------------------------- rails ------------------------------------------------- */

export function Rail({ side, className }: { side: 'me' | 'news'; className?: string }): React.JSX.Element {
  return <aside className={cn('space-y-2', className)}>{side === 'me' ? <MyRail /> : <News />}</aside>;
}
function MyRail(): React.JSX.Element {
  const me = useMe();
  const who = useWho(ME);
  const company = useCompany();
  const { page, premium, n } = linkedin.use((s) => ({
    page: s.page,
    premium: s.premium,
    n: Object.keys(s.connections).length
  }));
  const { named, hidden } = profileViews(me);
  const row =
    'flex items-center justify-between px-3 py-1.5 text-[12px] font-semibold text-(--li-soft) hover:bg-(--li-hover)';
  return (
    <>
      <Card className='overflow-hidden'>
        <Cover seed={me?.slug ?? 'me'} url={me?.coverUrl} className='h-14' />
        <div className='px-3 pb-4'>
          <Go to='/me' className='-mt-9 block w-fit rounded-full border-2 border-(--li-card)'>
            <Face id={ME} size={72} />
          </Go>
          <Go to='/me' className='mt-2 block text-[20px] leading-6 font-semibold hover:underline'>
            {who.name}
          </Go>
          <p className='mt-1 text-[12px] leading-4'>{me?.headline}</p>
          <Small className='mt-1'>{me?.location}</Small>
        </div>
      </Card>
      <Card className='py-2'>
        <Go to='/me/profile-views' className={row}>
          Profile viewers{' '}
          <span className='text-(--li-blue)'>{(named.length + hidden).toLocaleString('en-US')}</span>
        </Go>
        <Go to='/mynetwork/connections' className={row}>
          Connections <span className='text-(--li-blue)'>{n}</span>
        </Go>
      </Card>
      {company && (
        <Card className='py-2'>
          <Go
            to={page ? `/company/${page.slug}` : '/company/setup/new'}
            className={cn(row, 'justify-start gap-2')}
          >
            <Face id={PAGE} size={24} />
            <span className='min-w-0 flex-1 truncate text-(--li-text)'>{company.name}</span>
          </Go>
          {page ? (
            <Go to={`/company/${page.slug}`} className={row}>
              Page followers <span className='text-(--li-blue)'>{pageFollowers(page)}</span>
            </Go>
          ) : (
            <Go
              to='/company/setup/new'
              className='block px-3 py-1.5 text-[12px] font-semibold text-(--li-blue) hover:underline'
            >
              Create a Company Page
            </Go>
          )}
        </Card>
      )}
      <Card className='py-2'>
        {!premium && (
          <Go to='/premium' className={cn(row, 'justify-start gap-2 text-(--li-text)')}>
            <span className='size-4 rounded-[2px] bg-[linear-gradient(135deg,#f8c77e,#c37d16)]' /> Try Premium
            free
          </Go>
        )}
        <Go to='/my-items/saved-posts' className={cn(row, 'justify-start gap-2 text-(--li-text)')}>
          <Bookmark size={16} fill='currentColor' /> Saved items
        </Go>
        <Go to='/mynetwork' className={cn(row, 'justify-start gap-2 text-(--li-text)')}>
          <Users size={16} fill='currentColor' /> My network
        </Go>
      </Card>
    </>
  );
}

/** Real headlines of today, as LinkedIn's editors show them. */
export function News(): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(
    () => mirror.news({ topic: 'business', limit: 12 }),
    []
  );
  const [all, setAll] = useState(false);
  return (
    <Card className='py-3'>
      <h2 className='px-3 text-[20px] leading-7 font-semibold'>LinkedIn News</h2>
      <p className='mb-1 px-3 text-[16px] font-semibold text-(--li-soft)'>Top stories</p>
      {loading && !data && <Bones rows={3} />}
      {failed && <Trouble text='The news cannot be reached right now.' onRetry={reload} />}
      <ul>
        {(data ?? []).slice(0, all ? 12 : 5).map((item) => (
          <li key={item.id}>
            <button
              type='button'
              className='block w-full px-3 py-1.5 text-left hover:bg-(--li-hover)'
              onClick={() => openUrl(item.url)}
            >
              <b className='line-clamp-2 text-[14px] leading-5 font-semibold'>{item.title}</b>
              <Small>
                {item.source} · {timeAgo(item.publishedAt)}
              </Small>
            </button>
          </li>
        ))}
      </ul>
      {(data?.length ?? 0) > 5 && (
        <button
          type='button'
          className='mt-1 ml-1 rounded px-2 py-1 text-[16px] font-semibold text-(--li-soft) hover:bg-(--li-hover)'
          onClick={() => setAll(!all)}
        >
          {all ? 'Show less' : 'Show more'} {all ? '▴' : '▾'}
        </button>
      )}
    </Card>
  );
}

export function SavedPosts(): React.JSX.Element {
  const saved = posts.use((s) => s.items.filter((p) => p.saved && !p.deleted));
  const { navigate } = useNav();
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Saved posts' />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[555px] space-y-2 @3xl:py-6'>
          <h1 className='hidden text-[24px] font-semibold @3xl:block'>Saved posts</h1>
          <Button look='link' onClick={() => navigate('/my-items/saved-jobs')}>
            <Icon name='jobs' size={18} /> Saved and applied jobs
          </Button>
          {saved.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}
          {!saved.length && (
            <Card>
              <Empty title='Nothing saved yet' text='Save a post from its menu and it is kept here.' />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
