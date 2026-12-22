import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Popover } from '@/ui/popover';
import { count, compact } from '@/ui/format';
import { useCounting, useRelation, useXAccount } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { useXClass } from '../core/theme';
import { FollowButton, FollowsYou } from './follow-button';
import { NameBadges, XAvatar } from './avatar';
import { PostText } from './post-text';
import { XLink } from './link';
import type { XAccount } from '../../engine';
import type { ReactNode } from 'react';

const OPEN_AFTER = 450;
const CLOSE_AFTER = 220;

export function FollowStats({
  account,
  className
}: {
  account: XAccount;
  className?: string;
}): React.JSX.Element {
  // Nobody has read the numbers of this account yet, apart from what a post of theirs may have told.
  const { unread } = account;
  const reading = useCounting(account.handle);
  if (unread && reading)
    return (
      <div aria-hidden className={cn('flex animate-pulse gap-x-5 py-0.5', className)}>
        <span className='h-4 w-24 rounded-full bg-(--x-line-strong)/60' />
        <span className='h-4 w-28 rounded-full bg-(--x-line-strong)/60' />
      </div>
    );
  return (
    <div className={cn('flex flex-wrap gap-x-5 gap-y-1', className)}>
      {(account.following > 0 || !unread) && (
        <XLink path={to.profile(account.handle, 'following')} className='hover:underline'>
          <b title={count(account.following)}>{compact(account.following)}</b>{' '}
          <span className='text-(--x-dim)'>Following</span>
        </XLink>
      )}
      {(account.followers > 0 || !unread) && (
        <XLink path={to.profile(account.handle, 'verified_followers')} className='hover:underline'>
          <b title={count(account.followers)}>{compact(account.followers)}</b>{' '}
          <span className='text-(--x-dim)'>{account.followers === 1 ? 'Follower' : 'Followers'}</span>
        </XLink>
      )}
    </div>
  );
}

function CardBody({ accountId }: { accountId: string }): React.JSX.Element | null {
  const account = useXAccount(accountId);
  const { followedBy } = useRelation(accountId);
  if (!account) return null;
  return (
    <div className='w-[300px] p-4'>
      <div className='flex items-start justify-between'>
        <XAvatar account={account} size={64} />
        <FollowButton account={account} size='md' />
      </div>
      <XLink
        path={to.profile(account.handle)}
        className='mt-2 flex items-center gap-0.5 text-[17px] font-bold'
      >
        <span className='truncate hover:underline'>{account.name}</span>
        <NameBadges account={account} size={20} />
      </XLink>
      <p className='flex items-center gap-1 text-(--x-dim)'>
        @{account.handle} {followedBy && <FollowsYou />}
      </p>
      {account.bio && (
        <p className='mt-3 line-clamp-6 whitespace-pre-line'>
          <PostText text={account.bio} />
        </p>
      )}
      <FollowStats account={account} className='mt-3 empty:hidden' />
    </div>
  );
}

/** Rest the mouse on a name or face to see who it is. Touch never triggers it. */
export function HoverCard({
  account,
  children,
  className
}: {
  account: XAccount;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const { layout, scroller } = useNav();
  const theme = useXClass();
  const holder = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [anchor, setAnchor] = useState<Element | null>(null);
  const later = (run: () => void, ms: number): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!anchor || !scroller) return;
    const hide = (): void => setAnchor(null);
    scroller.addEventListener('scroll', hide, { passive: true, once: true });
    return () => scroller.removeEventListener('scroll', hide);
  }, [anchor, scroller]);

  return (
    <>
      <span
        ref={holder}
        className={cn('contents', className)}
        onPointerOver={(event) => {
          if (event.pointerType !== 'mouse' || layout === 'narrow') return;
          later(() => setAnchor(holder.current?.firstElementChild ?? null), anchor ? 0 : OPEN_AFTER);
        }}
        onPointerLeave={() => later(() => setAnchor(null), CLOSE_AFTER)}
        onPointerOut={() => later(() => setAnchor(null), CLOSE_AFTER)}
        onPointerDown={() => clearTimeout(timer.current)}
      >
        {children}
      </span>
      <Popover
        open={!!anchor}
        anchor={anchor}
        onClose={() => setAnchor(null)}
        takeFocus={false}
        label={account.name}
        className={cn(theme, 'rounded-2xl shadow-(--x-shadow)')}
      >
        <div
          onPointerOver={() => clearTimeout(timer.current)}
          onPointerLeave={() => later(() => setAnchor(null), CLOSE_AFTER)}
          onClickCapture={() => later(() => setAnchor(null), CLOSE_AFTER)}
        >
          <CardBody accountId={account.id} />
        </div>
      </Popover>
    </>
  );
}
