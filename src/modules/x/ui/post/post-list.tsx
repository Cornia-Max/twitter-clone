import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { usePost } from '../../engine';
import { useNav } from '../core/nav';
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

/** A reply with the answers below it, joined by the thread line. */
function Chain({ ids }: { ids: Id[] }): React.JSX.Element {
  return (
    <>
      {ids.map((id, i) => (
        <PostCard
          key={id}
          id={id}
          lineUp={i > 0}
          lineDown={i < ids.length - 1}
          open={i < ids.length - 1}
          showReplyingTo={false}
        />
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
  parents,
  onEnd,
  footer
}: {
  ids?: Id[];
  /** Conversations instead of single posts. */
  groups?: Id[][];
  pinnedId?: Id;
  /** Shows the post an answer belongs to above it (profile replies, Following). */
  parents?: boolean;
  onEnd?: () => void;
  footer?: ReactNode;
}): React.JSX.Element | null {
  const { scroller, memory } = useNav();
  const list = useRef<VirtuosoHandle>(null);
  const all = groups?.map(([first]) => first) ?? (pinnedId ? [pinnedId, ...(ids ?? [])] : (ids ?? []));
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
        groups ? (
          <Chain ids={groups[i] ?? []} />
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
