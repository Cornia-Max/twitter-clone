import { useEffect, useRef } from 'react';
import { clock, useNow } from '@/kernel/clock';
import { followSpeed, holdTime } from '@/kernel/time';
import cn from 'clsx';
import { compact } from '@/ui/format';
import { inRoom, isAway } from '@/world/voice';
import { Icon } from '../../../ui/core/icons';
import { useNav } from '../../../ui/core/nav';
import { XLink } from '../../../ui/parts/link';
import { IconButton } from '../../../ui/parts/button';
import {
  isLive,
  keepTalking,
  leaveSpace,
  listenersAt,
  sayAloud,
  sitDown,
  spaceOf,
  stepOut,
  useMySpace,
  waitForVoice
} from '../../engine/spaces';

/** Keeps the room going while the player is anywhere in X, and shows the way back to it. */
export function SpaceDock({ path }: { path: string }): React.JSX.Element | null {
  const { layout } = useNav();
  const space = useMySpace();
  const id = space?.id;
  useNow(space ? 1000 : 60_000);
  const now = clock.now();
  const heard = useRef(0);
  const live = !!space && isLive(space, now);

  useEffect(() => {
    if (!id || !live) return;
    // After a reload, or when X was closed in between, they are still in it.
    if (!inRoom('space') && !isAway('space')) sitDown(id);
    // People talk at the speed of people, however fast the days go by.
    const stopHolding = holdTime('space', () => ({ why: 'You are in a Space on X', maySkip: true }));
    followSpeed();
    heard.current = clock.now();
    const timer = setInterval(() => void keepTalking(id), 3000);
    void keepTalking(id);
    return () => {
      clearInterval(timer);
      stopHolding();
      followSpeed();
      stepOut();
    };
  }, [id, live]);
  useEffect(() => {
    if (!space || !live) return;
    waitForVoice(space.id);
    // As it is now: the next one may just have been put off.
    for (const line of spaceOf(space.id)?.lines ?? [])
      if (line.at > heard.current && line.at <= now) {
        heard.current = line.at;
        sayAloud(space.id, line);
      }
  }, [space, live, now]);

  if (!space || !live || path === `/i/spaces/${id}`) return null;
  return (
    <div
      className={cn(
        'z-20 flex h-14 shrink-0 items-center gap-3 bg-[#7856ff] pr-2 pl-4 text-white',
        layout === 'narrow'
          ? 'relative'
          : 'absolute right-4 bottom-4 w-[350px] rounded-2xl shadow-(--x-shadow)'
      )}
    >
      <XLink path={`/i/spaces/${id}`} className='flex min-w-0 flex-1 items-center gap-3'>
        <Icon name='mic' size={20} />
        <span className='min-w-0'>
          <b className='block truncate leading-5'>{space.title}</b>
          <span className='block text-[13px] leading-4'>{compact(listenersAt(space, now))} listening</span>
        </span>
      </XLink>
      <IconButton label='Leave Space' onClick={leaveSpace} className='text-white!'>
        <Icon name='close' size={18} />
      </IconButton>
    </div>
  );
}
