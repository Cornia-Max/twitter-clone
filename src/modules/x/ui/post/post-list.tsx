import { Fragment, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { usePost, useXAccount } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { XLink } from '../parts/link';
import { PostCard } from './post-card';
import type { Id } from '@/contracts/common';
import type { ReactNode } from 'react';
import type { StateSnapshot, VirtuosoHandle } from 'react-virtuoso';

/** A post on its own, or an answer under what it answers when that is known. */
function Entry({ id, parents, pinned }: { id: Id; parents?: boolean; pinned?: boolean }): React.JSX.Element {
  const post = usePost(id);
  const parent = usePost(parents ? post?.replyToId : undefined);
  if (parents && post?.replyToId && parent && parent.status === 'live')
    return (
      <>
        <PostCard id={parent.id} lineDown open />
        <PostCard id={id} lineUp showReplyingTo={false} />
      </>
    );
  return <PostCard id={id} pinned={pinned} />;
}

/** Stands where a joined thread leaves posts out. */
function Between({ first, next }: { first: Id; next: Id }): React.JSX.Element | null {
  const post = usePost(next);
  const author = useXAccount(post?.authorId);
  if (!author || post?.replyToId === first) return null;
  return (
    <XLink
      path={to.post(author.handle, first)}
      className='flex items-center gap-2 px-4 text-(--x-accent) hover:bg-(--x-hover)'
    >
      <span className='grid w-10 justify-items-center gap-1 py-2' aria-hidden>
        {[0, 1, 2].map((dot) => (
          <span key={dot} className='size-[3px] rounded-full bg-(--x-line-strong)' />
        ))}
      </span>
      Show this thread
    </XLink>
  );
}

/** Posts that answer each other, joined by the thread line. */
function Chain({ ids, alone }: { ids: Id[]; alone?: boolean }): React.JSX.Element {
  return (
    <>
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i > 0 && <Between first={ids[i - 1]} next={id} />}
          <PostCard
            id={id}
            lineUp={i > 0}
            lineDown={i < ids.length - 1}
            open={i < ids.length - 1}
            showReplyingTo={!!alone && i === 0}
          />
        </Fragment>
      ))}
    </>
  );
}

/**
 * Any number of posts at 60 fps: only what is near the screen exists. Scrolls with the page, and finds its place again
 * after going back.
 */
export function PostList({
  ids,
  groups,
  pinnedId,
  ownThreads,
  parents,
  onEnd,
  footer
}: {
  ids?: Id[];
  /** Conversations instead of single posts. */
  groups?: Id[][];
  pinnedId?: Id;
  /** The groups stand on their own, so the first post says whom it answers. */
  ownThreads?: boolean;
  /** Shows the post an answer belongs to above it (profile replies, Following). */
  parents?: boolean;
  onEnd?: () => void;
  footer?: ReactNode;
}): React.JSX.Element | null {
  const { scroller, memory } = useNav();
  const list = useRef<VirtuosoHandle>(null);
  const all = [...(pinnedId ? [pinnedId] : []), ...(groups?.map(([first]) => first) ?? ids ?? [])];
  // Read once: later writes must not disturb the list that is on screen.
  const restored = useRef(memory.read());
  const latest = useRef(memory);
  useLayoutEffect(() => {
    latest.current = memory;
  });

  useLayoutEffect(() => {
    const handle = list.current;
    return () => handle?.getState((state) => latest.current.write({ list: state }));
  }, [scroller]);

  useEffect(() => {
    const top = restored.current?.top;
    if (!scroller || !top) return;
    // Heights are known from last time, so the page is tall enough as soon as the list has drawn itself.
    let tries = 0;
    let frame = requestAnimationFrame(function settle() {
      scroller.scrollTop = top;
      if (Math.abs(scroller.scrollTop - top) > 2 && tries++ < 20) frame = requestAnimationFrame(settle);
    });
    return () => cancelAnimationFrame(frame);
  }, [scroller]);

  const Footer = useCallback((): React.JSX.Element => <>{footer}</>, [footer]);
  if (!scroller) return null;
  return (
    <Virtuoso
      ref={list}
      customScrollParent={scroller}
      totalCount={all.length}
      computeItemKey={(i) => all[i] ?? i}
      itemContent={(i) =>
        groups && !(pinnedId && i === 0) ? (
          <Chain ids={groups[pinnedId ? i - 1 : i] ?? []} alone={ownThreads} />
        ) : (
          <Entry id={all[i]} parents={parents} pinned={i === 0 && !!pinnedId} />
        )
      }
      increaseViewportBy={{ top: 600, bottom: 1200 }}
      defaultItemHeight={280}
      restoreStateFrom={restored.current?.list as StateSnapshot | undefined}
      endReached={onEnd}
      components={{ Footer }}
    />
  );
}
