import { useMemo, useState } from 'react';
import cn from 'clsx';
import { LineChart } from '@/ui/charts';
import { compact, shortDate } from '@/ui/format';
import { postsBy, storedPost, useMe, usePost } from '../../../engine';
import {
  DialogHeader,
  Empty,
  PageHeader,
  to,
  useNav,
  XButton,
  XDialog,
  XTabs,
  PostContent
} from '../../../ui';
import { useMembership, isCreatorPlan } from '../../engine/premium';
import {
  audienceOf,
  engagementRate,
  engagementsOf,
  gained,
  RANGES,
  seriesOf,
  totalsOf,
  verifiedFollowers
} from '../../engine/stats';
import { Card, Chip, Meter, useTime } from '../parts';
import type { MoreScreenProps } from '../../../ui';
import type { Bucket, Totals } from '../../engine/stats';

type Metric = 'views' | 'engagements' | 'follows' | 'likes' | 'replies' | 'reposts' | 'bookmarks';
const METRICS: { id: Metric; name: string; of: (t: Totals) => number; day: (b: Bucket) => number }[] = [
  { id: 'views', name: 'Impressions', of: (t) => t.views, day: (b) => b.metrics.views },
  { id: 'engagements', name: 'Engagements', of: (t) => t.engagements, day: (b) => engagementsOf(b.metrics) },
  { id: 'follows', name: 'New follows', of: (t) => t.follows, day: (b) => b.follows },
  { id: 'likes', name: 'Likes', of: (t) => t.likes, day: (b) => b.metrics.likes },
  { id: 'replies', name: 'Replies', of: (t) => t.replies, day: (b) => b.metrics.replies },
  {
    id: 'reposts',
    name: 'Reposts',
    of: (t) => t.reposts + t.quotes,
    day: (b) => b.metrics.reposts + b.metrics.quotes
  },
  { id: 'bookmarks', name: 'Bookmarks', of: (t) => t.bookmarks, day: (b) => b.metrics.bookmarks }
];
const MINUTE = 60_000;
export const percent = (share: number): string => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

/** What changed against the time before, as X shows it: "+12%". */
function Change({ now, before }: { now: number; before: number }): React.JSX.Element | null {
  if (!before) return null;
  const share = (now - before) / before;
  if (Math.abs(share) < 0.005) return <span className='text-(--x-dim)'>0%</span>;
  return (
    <span className={share > 0 ? 'text-(--x-repost)' : 'text-(--x-danger)'}>
      {share > 0 ? '+' : ''}
      {compact(Math.round(share * 100))}%
    </span>
  );
}

/** Account analytics: every figure is read from the curves the posts' public numbers follow. */
export default function Analytics(): React.JSX.Element | null {
  const { navigate, layout } = useNav();
  const me = useMe();
  const membership = useMembership();
  const now = useTime(MINUTE);
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('4W');
  const [metric, setMetric] = useState<Metric>('views');
  const [tab, setTab] = useState<'overview' | 'audience' | 'content'>('overview');
  const days = RANGES.find(({ id }) => id === range)?.days ?? 28;
  const id = me?.id ?? '';
  const [buckets, before] = useMemo(() => {
    const all = seriesOf(id, days * 2, now);
    return [all.slice(days), all.slice(0, days)];
  }, [id, days, now]);
  if (!me) return null;
  const totals = totalsOf(buckets);
  const past = totalsOf(before);
  const chosen = METRICS.find((m) => m.id === metric) ?? METRICS[0];

  if (!isCreatorPlan(membership?.plan))
    return (
      <>
        <PageHeader title='Analytics' subtitle={`@${me.handle}`} />
        <Empty
          title='See how your posts perform'
          action={{ label: 'Subscribe', run: () => navigate(to.premium) }}
        >
          Account analytics are part of Premium: impressions, engagements and who follows you, day by day. The
          figures for a single post are free, under its view count.
        </Empty>
      </>
    );
  return (
    <>
      <PageHeader
        title='Analytics'
        subtitle={`@${me.handle}`}
        below={
          <XTabs
            label='Analytics'
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'audience', label: 'Audience' },
              { id: 'content', label: 'Content' }
            ]}
          />
        }
      />
      <div className='flex flex-col gap-4 p-4 pb-12'>
        {tab !== 'audience' && (
          <div className='flex gap-2' role='group' aria-label='Time range'>
            {RANGES.map((r) => (
              <Chip key={r.id} on={r.id === range} onClick={() => setRange(r.id)}>
                {r.id}
              </Chip>
            ))}
          </div>
        )}
        {tab === 'overview' && (
          <>
            <div className={cn('grid gap-3', layout === 'narrow' ? 'grid-cols-2' : 'grid-cols-3')}>
              <Figure
                name='Verified followers'
                value={`${compact(verifiedFollowers(id))} / ${compact(me.followers)}`}
              />
              {METRICS.slice(0, 1).map((m) => (
                <Figure
                  key={m.id}
                  name={m.name}
                  value={compact(m.of(totals))}
                  now={m.of(totals)}
                  before={m.of(past)}
                />
              ))}
              <Figure
                name='Engagement rate'
                value={percent(engagementRate(totals))}
                now={engagementRate(totals)}
                before={engagementRate(past)}
              />
              {METRICS.slice(1).map((m) => (
                <Figure
                  key={m.id}
                  name={m.name}
                  value={compact(m.of(totals))}
                  now={m.of(totals)}
                  before={m.of(past)}
                />
              ))}
            </div>
            <Card className='px-2!'>
              <div className='no-scrollbar mb-3 flex gap-2 overflow-x-auto px-2'>
                {METRICS.map((m) => (
                  <Chip key={m.id} on={m.id === metric} onClick={() => setMetric(m.id)}>
                    {m.name}
                  </Chip>
                ))}
              </div>
              <LineChart
                height={240}
                xType='time'
                area
                label={`${chosen.name} per day`}
                series={[
                  {
                    name: chosen.name,
                    color: 'var(--x-accent)',
                    points: buckets.map((b) => ({ x: b.from, y: chosen.day(b) }))
                  }
                ]}
                formatY={(y) => compact(y)}
              />
            </Card>
            <Card>
              <h2 className='mb-2 font-bold'>Follows over time</h2>
              <LineChart
                height={180}
                xType='time'
                label='Follows and unfollows per day'
                series={[
                  {
                    name: 'Follows',
                    color: 'var(--x-accent)',
                    points: buckets.map((b) => ({ x: b.from, y: b.follows }))
                  },
                  {
                    name: 'Unfollows',
                    color: 'var(--x-like)',
                    points: buckets.map((b) => ({ x: b.from, y: b.unfollows }))
                  }
                ]}
                formatY={(y) => compact(y)}
              />
            </Card>
          </>
        )}
        {tab === 'audience' && <AudienceView />}
        {tab === 'content' && <Content from={buckets[0]?.from ?? 0} now={now} />}
      </div>
    </>
  );
}

function Figure({
  name,
  value,
  now,
  before
}: {
  name: string;
  value: string;
  now?: number;
  before?: number;
}): React.JSX.Element {
  return (
    <Card className='p-3!'>
      <p className='truncate text-[13px] text-(--x-dim)'>{name}</p>
      <p className='mt-1 flex items-baseline gap-2'>
        <span className='text-xl font-extrabold'>{value}</span>
        <span className='text-[13px]'>{now !== undefined && <Change now={now} before={before ?? 0} />}</span>
      </p>
    </Card>
  );
}

const TOPIC_WORDS: Record<string, string> = { ai: 'AI', dev: 'Software development', sport: 'Sports' };
export const topicName = (topic: string): string =>
  TOPIC_WORDS[topic] ?? topic[0].toUpperCase() + topic.slice(1);

function AudienceView(): React.JSX.Element {
  const audience = audienceOf();
  if (audience.known < 3)
    return (
      <Empty title='Not enough followers yet'>
        Once a few more people follow you, you’ll see what they care about and where they are.
      </Empty>
    );
  const block = (title: string, rows: { label: string; people: number }[]): React.JSX.Element => (
    <Card>
      <h2 className='mb-3 font-bold'>{title}</h2>
      {rows.map(({ label, people }) => (
        <div key={label} className='mb-3 last:mb-0'>
          <p className='mb-1 flex justify-between gap-3'>
            <span className='truncate'>{label}</span>
            <span className='text-(--x-dim)'>{percent(people / audience.known)}</span>
          </p>
          <Meter value={people} max={audience.known} />
        </div>
      ))}
      {!rows.length && <p className='text-(--x-dim)'>Your followers don’t say.</p>}
    </Card>
  );
  return (
    <>
      <p className='text-(--x-dim)'>From {audience.known} followers whose profiles are known.</p>
      {block(
        'Interests',
        audience.topics.map(({ topic, people }) => ({ label: topicName(topic), people }))
      )}
      {block(
        'Location',
        audience.places.map(({ place, people }) => ({ label: place, people }))
      )}
    </>
  );
}

function Content({ from, now }: { from: number; now: number }): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  if (!me) return <></>;
  const list = postsBy(me.id, now)
    .filter((p) => !p.repostOfId)
    .map((p) => ({ post: p, metrics: gained(p, from, now) }))
    .filter(({ metrics }) => metrics.views > 0)
    .sort((a, b) => b.metrics.views - a.metrics.views)
    .slice(0, 50);
  if (!list.length)
    return (
      <Empty
        title='No posts in this period'
        action={{ label: 'Write a post', run: () => navigate('/compose/post') }}
      >
        Posts and replies that people saw show up here.
      </Empty>
    );
  return (
    <ul className='-mx-4 border-t border-(--x-line)'>
      {list.map(({ post, metrics }) => (
        <li key={post.id} className='border-b border-(--x-line)'>
          <button
            type='button'
            className='w-full px-4 py-3 text-left hover:bg-(--x-hover)'
            onClick={() => navigate(to.postAnalytics(me.handle, post.id))}
          >
            <span className='line-clamp-2'>{post.article?.title ?? (post.text || 'Post with media')}</span>
            <span className='mt-1 flex flex-wrap gap-x-4 text-[13px] text-(--x-dim)'>
              <span>{shortDate(post.createdAt)}</span>
              <span>
                <b className='text-(--x-text)'>{compact(metrics.views)}</b> impressions
              </span>
              <span>
                <b className='text-(--x-text)'>{compact(engagementsOf(metrics))}</b> engagements
              </span>
              <span>{percent(engagementRate(metrics))}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** "Post analytics", over the post. */
export function PostAnalytics({ path }: MoreScreenProps): React.JSX.Element {
  const { close, navigate } = useNav();
  const id = path.split('/')[3]?.split('?')[0];
  const post = usePost(id);
  const now = useTime(5000);
  const me = useMe();
  const stored = storedPost(id);
  if (!post || !stored || post.authorId !== me?.id)
    return (
      <XDialog open onClose={close} label='Post analytics' className='p-8 text-center'>
        <p className='text-[17px] font-bold'>These figures belong to the author.</p>
        <p className='mt-1 mb-5 text-(--x-dim)'>You can only open analytics for your own posts.</p>
        <XButton onClick={close}>Close</XButton>
      </XDialog>
    );
  const { metrics } = post;
  const follows = Math.round(
    (me.growth ?? [])
      .filter((g) => g.postId === id && g.amount > 0)
      .reduce((sum, g) => sum + g.amount * (1 - Math.exp(-Math.max(0, now - g.at) / g.tau)), 0)
  );
  const hours = Math.max(1, Math.min(72, Math.ceil((now - post.createdAt) / 3_600_000)));
  const step = (now - post.createdAt) / Math.min(36, hours * 4);
  const points = Array.from({ length: Math.min(36, hours * 4) + 1 }, (_, i) => {
    const at = post.createdAt + step * i;
    return { x: at, y: gained(stored, 0, Math.max(at, post.createdAt + 1)).views };
  });
  return (
    <XDialog open onClose={close} label='Post analytics' className='flex max-h-[90cqh] flex-col'>
      <DialogHeader title='Post Analytics' onClose={close} />
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-6'>
        <div className='mb-4 rounded-2xl border border-(--x-line) p-3'>
          <p className='mb-1 flex gap-1'>
            <b>{me.name}</b>
            <span className='text-(--x-dim)'>@{me.handle}</span>
          </p>
          <PostContent post={post} author={me} />
        </div>
        <div className='grid grid-cols-4 border-b border-(--x-line) pb-4 text-center'>
          {(
            [
              ['Likes', metrics.likes],
              ['Replies', metrics.replies],
              ['Reposts', metrics.reposts + metrics.quotes],
              ['Bookmarks', metrics.bookmarks]
            ] as const
          ).map(([name, value]) => (
            <span key={name}>
              <span className='block text-[13px] text-(--x-dim)'>{name}</span>
              <b className='text-[17px]'>{compact(value)}</b>
            </span>
          ))}
        </div>
        <div className='grid grid-cols-2 gap-x-6 gap-y-4 py-4'>
          {(
            [
              ['Impressions', compact(metrics.views), 'Times this post was seen on X'],
              ['Engagements', compact(engagementsOf(metrics)), 'Times people interacted with it'],
              ['Engagement rate', percent(engagementRate(metrics)), 'Engagements per impression'],
              ['New followers', compact(follows), 'Followers gained from this post']
            ] as const
          ).map(([name, value, text]) => (
            <span key={name}>
              <span className='block text-(--x-dim)'>{name}</span>
              <b className='text-[23px] leading-8'>{value}</b>
              <span className='block text-[13px] leading-4 text-(--x-dim)'>{text}</span>
            </span>
          ))}
        </div>
        <LineChart
          height={170}
          xType='time'
          area
          label='Impressions since it was posted'
          series={[{ name: 'Impressions', color: 'var(--x-accent)', points }]}
          formatY={(y) => compact(y)}
        />
        <div className='mt-5 flex items-center justify-between gap-3 rounded-2xl bg-(--x-card) p-4'>
          <span>
            <b className='block'>Get more eyes on this post</b>
            <span className='text-(--x-dim)'>Promote it to people who don’t follow you yet.</span>
          </span>
          <XButton look='accent' onClick={() => navigate(to.promote(id))}>
            Promote
          </XButton>
        </div>
      </div>
    </XDialog>
  );
}
