import { useCallback, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { createSlice } from '@/kernel/slice';
import { isOnline } from '@/os/api';
import { TOPICS, useMe, useTimeline, useTopicTimeline } from '../../engine';
import { ComposerForm } from '../compose/composer';
import { useComposer } from '../compose/model';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { topicName } from '../core/topics';
import { AvatarImage } from '../parts/avatar';
import { IconButton } from '../parts/button';
import { Empty, Loading, Trouble, XTabs } from '../parts/page';
import { PostList } from '../post/post-list';
import { useHomeTabs } from '../../more/routes';
import { Drawer } from '../shell/drawer';
import { AccountNotice, KeyNotice } from '../shell/notices';
import { PullToRefresh } from '../shell/pull-to-refresh';
import { plural } from '@/ui/format';
import { chooseInterests, ChooseTimelines, useAsked, useTopicTabs } from './timelines';
import type { FeedKind, Topic } from '../../engine/types';

const view = createSlice('x.homeTab', () => ({ tab: 'foryou' }));

function InlineComposer(): React.JSX.Element {
  const composer = useComposer();
  return (
    <div className='border-b border-(--x-line)'>
      <ComposerForm composer={composer} variant='home' />
    </div>
  );
}

function Feed({ kind, refreshes }: { kind: FeedKind; refreshes: number }): React.JSX.Element {
  const { ids, pending, pendingAuthors, showNew, loadMore, refresh, returns, behind, loading, trouble } =
    useTimeline(kind);
  const { scroller, layout, navigate } = useNav();
  const [more, setMore] = useState(true);
  const [away, setAway] = useState(false);
  const [again, setAgain] = useState(false);
  const seen = useRef(refreshes);
  const { toast } = useActions();
  const renew = useCallback(async () => {
    if (!isOnline()) return toast('Something went wrong. Check your connection and try again.');
    await refresh();
    // Nothing moves under the thumb of somebody who is reading.
    if ((scroller?.scrollTop ?? 0) < 200) showNew();
  }, [refresh, showNew, scroller, toast]);

  // Home was tapped while already at the top, or the player comes back after hours.
  useEffect(() => {
    if (seen.current === refreshes + returns) return;
    seen.current = refreshes + returns;
    setAgain(true);
    void renew().finally(() => setAgain(false));
  }, [refreshes, returns, renew]);
  // After days that were skipped, what people wrote since stands on top as soon as it is there.
  useEffect(() => {
    if (behind && (scroller?.scrollTop ?? 0) < 200) showNew();
  }, [behind, showNew, scroller]);
  useEffect(() => {
    if (!scroller) return;
    const check = (): void => setAway(scroller.scrollTop > 500);
    check();
    scroller.addEventListener('scroll', check, { passive: true });
    return () => scroller.removeEventListener('scroll', check);
  }, [scroller]);
  const reveal = (): void => {
    showNew();
    scroller?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <PullToRefresh scroller={scroller} onRefresh={renew} busy={again}>
      {pending > 0 && away && (
        <div className='pointer-events-none sticky top-[118px] z-10 flex h-0 justify-center'>
          <button
            type='button'
            className='pointer-events-auto flex h-9 items-center gap-2 rounded-full bg-(--x-accent) px-3 text-[15px] text-(--x-on-accent) shadow-lg'
            onClick={reveal}
          >
            <Icon name='up' size={16} />
            <span className='flex -space-x-2'>
              {pendingAuthors.map((account) => (
                <AvatarImage
                  key={account.id}
                  account={account}
                  size={24}
                  className='ring-2 ring-(--x-accent)'
                />
              ))}
            </span>
            posted
          </button>
        </div>
      )}
      {pending > 0 && !away && (
        <button
          type='button'
          className='h-12 w-full border-b border-(--x-line) text-(--x-accent) transition-colors hover:bg-(--x-hover)'
          onClick={reveal}
        >
          Show {plural(pending, 'post')}
        </button>
      )}
      {ids.length > 0 ? (
        <PostList
          ids={ids}
          onEnd={() => setMore(loadMore())}
          footer={more ? <Loading /> : <div className='h-40' />}
        />
      ) : loading ? (
        <Loading />
      ) : trouble ? (
        <Trouble text={trouble} retry={() => void renew()} />
      ) : kind === 'following' ? (
        <Empty title='Welcome to X!' action={{ label: 'Let’s go!', run: () => navigate(to.explore) }}>
          This is the best place to see what’s happening in your world. Find some people and topics to follow
          now.
        </Empty>
      ) : (
        <Trouble text='Something went wrong. Try reloading.' retry={() => void renew()} />
      )}
      {layout === 'narrow' && <div className='h-4' />}
    </PullToRefresh>
  );
}

/** Shown once to a new account whose timeline knows nothing about it yet. */
function InterestsRow(): React.JSX.Element | null {
  const me = useMe();
  const done = useAsked(me?.id);
  const [chosen, setChosen] = useState<(typeof TOPICS)[number][]>([]);
  if (!me || done || me.following > 0 || me.posts > 0) return null;
  const finish = (): void => chooseInterests(chosen);
  return (
    <section className='border-b border-(--x-line) px-4 py-3'>
      <div className='flex items-start justify-between gap-2'>
        <h2 className='text-xl font-extrabold'>What do you want to see on X?</h2>
        <IconButton label='Skip' onClick={finish} className='-mt-1'>
          <Icon name='close' size={18} />
        </IconButton>
      </div>
      <p className='text-(--x-dim)'>Pick a few topics to shape your For you timeline.</p>
      <div className='mt-3 flex flex-wrap gap-2'>
        {TOPICS.map((topic) => {
          const on = chosen.includes(topic);
          return (
            <button
              key={topic}
              type='button'
              aria-pressed={on}
              className={cn(
                'rounded-full border px-3 py-1.5 text-[14px] font-bold transition-colors',
                on
                  ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)'
                  : 'border-(--x-line-strong) hover:bg-(--x-press)'
              )}
              onClick={() => setChosen(on ? chosen.filter((t) => t !== topic) : [...chosen, topic])}
            >
              {topicName(topic)}
            </button>
          );
        })}
      </div>
      {chosen.length > 0 && (
        <button type='button' className='mt-3 font-bold text-(--x-accent) hover:underline' onClick={finish}>
          Done
        </button>
      )}
    </section>
  );
}

function TopicFeed({ topic, refreshes }: { topic: Topic; refreshes: number }): React.JSX.Element {
  const { ids, loading, refresh } = useTopicTimeline(topic);
  const { scroller } = useNav();
  const seen = useRef(refreshes);
  useEffect(() => {
    if (seen.current === refreshes) return;
    seen.current = refreshes;
    void refresh();
  }, [refreshes, refresh]);
  return (
    <PullToRefresh scroller={scroller} onRefresh={refresh} busy={loading && ids.length > 0}>
      {ids.length ? (
        <PostList ids={ids} footer={<div className='h-40' />} />
      ) : loading ? (
        <Loading />
      ) : (
        <Trouble text='Something went wrong. Try reloading.' retry={() => void refresh()} />
      )}
    </PullToRefresh>
  );
}

/** For you, Following, and the subjects and Lists the player added. */
export function Home({ refreshes }: { refreshes: number }): React.JSX.Element {
  const me = useMe();
  const pinned = useHomeTabs();
  const wanted = view.use((s) => s.tab);
  const topics = useTopicTabs();
  const [choosing, setChoosing] = useState(false);
  const list = pinned.find(({ id }) => id === wanted);
  const topic = topics.find((one) => `topic:${one}` === wanted);
  const tab = list || topic || wanted === 'following' ? wanted : 'foryou';
  const { layout, scroller, navigate } = useNav();
  const [drawer, setDrawer] = useState(false);
  const narrow = layout === 'narrow';
  return (
    <>
      <header className='sticky top-0 z-20 border-b border-(--x-line) bg-(--x-glass) backdrop-blur-md'>
        {narrow && (
          <div className='grid h-[53px] grid-cols-[1fr_auto_1fr] items-center px-4'>
            {me ? (
              <button
                type='button'
                aria-label='Open account menu'
                className='w-fit'
                onClick={() => setDrawer(true)}
              >
                <AvatarImage account={me} size={32} />
              </button>
            ) : (
              <span />
            )}
            <button
              type='button'
              aria-label='Scroll to top'
              onClick={() => scroller?.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <Icon name='x' size={26} />
            </button>
            <IconButton
              label='Timeline settings'
              className='justify-self-end'
              onClick={() => navigate(to.settings)}
            >
              <Icon name='gear' />
            </IconButton>
          </div>
        )}
        <h2 className='sr-only'>Home timeline</h2>
        <div className='flex'>
          <XTabs
            label='Timelines'
            value={tab}
            tabs={[
              { id: 'foryou', label: 'For you' },
              { id: 'following', label: 'Following' },
              ...topics.map((one) => ({ id: `topic:${one}`, label: topicName(one) })),
              ...pinned.map(({ id, label }) => ({ id, label }))
            ]}
            onChange={(next) => {
              if (next === tab) return scroller?.scrollTo({ top: 0, behavior: 'smooth' });
              view.set((s) => void (s.tab = next));
              scroller?.scrollTo({ top: 0 });
            }}
          />
          {me && (
            <button
              type='button'
              aria-label='Add a timeline'
              title='Add a timeline'
              className='grid h-[53px] w-12 shrink-0 place-items-center text-(--x-dim) hover:text-(--x-text)'
              onClick={() => setChoosing(true)}
            >
              <Icon name='plus' size={18} />
            </button>
          )}
        </div>
      </header>
      <AccountNotice />
      <KeyNotice />
      {!narrow && <InlineComposer />}
      <InterestsRow />
      {topic ? (
        <TopicFeed key={topic} topic={topic} refreshes={refreshes} />
      ) : !list ? (
        <Feed key={tab} kind={tab === 'following' ? 'following' : 'foryou'} refreshes={refreshes} />
      ) : list.ids.length ? (
        <PostList key={tab} ids={list.ids} footer={<div className='h-40' />} />
      ) : (
        <Empty title='Waiting for posts'>Posts from {list.label} will show up here.</Empty>
      )}
      <ChooseTimelines open={choosing} onClose={() => setChoosing(false)} />
      {narrow && <Drawer open={drawer} onClose={() => setDrawer(false)} />}
    </>
  );
}
