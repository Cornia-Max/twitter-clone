import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@/ui/spinner';
import { Icon } from '../core/icons';
import type { ReactNode } from 'react';

const TRIGGER = 64;

/** Drag the top of the list down with a finger to load what is new. */
export function PullToRefresh({
  scroller,
  onRefresh,
  busy,
  children
}: {
  scroller: HTMLElement | null;
  onRefresh: () => Promise<void>;
  /** Started from elsewhere (tapping Home again). */
  busy: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!scroller) return;
    let from: number | null = null;
    let distance = 0;
    const start = (event: TouchEvent): void => {
      from = scroller.scrollTop <= 0 ? event.touches[0].clientY : null;
    };
    const move = (event: TouchEvent): void => {
      if (from === null) return;
      distance = Math.max(0, event.touches[0].clientY - from) * 0.45;
      if (distance > 4 && event.cancelable) event.preventDefault();
      setPull(Math.min(distance, 90));
    };
    const end = (): void => {
      if (from !== null && distance >= TRIGGER) {
        setRefreshing(true);
        void refresh.current().finally(() => setRefreshing(false));
      }
      from = null;
      distance = 0;
      setPull(0);
    };
    scroller.addEventListener('touchstart', start, { passive: true });
    scroller.addEventListener('touchmove', move, { passive: false });
    scroller.addEventListener('touchend', end);
    scroller.addEventListener('touchcancel', end);
    return () => {
      scroller.removeEventListener('touchstart', start);
      scroller.removeEventListener('touchmove', move);
      scroller.removeEventListener('touchend', end);
      scroller.removeEventListener('touchcancel', end);
    };
  }, [scroller]);

  const waiting = refreshing || busy;
  return (
    <>
      <div
        aria-hidden={!waiting}
        className='grid place-items-center overflow-hidden text-(--x-accent)'
        style={{ height: waiting ? 52 : pull, transition: pull ? 'none' : 'height 200ms ease-out' }}
      >
        {waiting ? (
          <Spinner
            size={24}
            strokeWidth={4}
            variant='ring'
            color='var(--x-accent)'
            label='Loading new posts'
          />
        ) : (
          <Icon
            name='back'
            size={22}
            className='text-(--x-dim) transition-transform'
            style={{ transform: `rotate(${pull >= TRIGGER ? 90 : -90}deg)` }}
          />
        )}
      </div>
      {children}
    </>
  );
}
