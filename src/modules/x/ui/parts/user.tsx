import cn from 'clsx';
import { useRelation } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { HoverCard } from './hover-card';
import { FollowButton, FollowsYou } from './follow-button';
import { XAvatar, NameBadges } from './avatar';
import { PostText } from './post-text';
import type { XAccount } from '../../engine';
import type { ReactNode } from 'react';

/** One person in a list: follow lists, search, suggestions. */
export function UserCell({
  account,
  bio = true,
  action,
  onOpen,
  className
}: {
  account: XAccount;
  bio?: boolean;
  /** Replaces the follow button. */
  action?: ReactNode;
  onOpen?: () => void;
  className?: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const { followedBy } = useRelation(account.id);
  return (
    <div
      className={cn(
        'flex cursor-pointer gap-2 px-4 py-3 transition-colors duration-200 hover:bg-(--x-hover)',
        className
      )}
      onClick={() => (onOpen ? onOpen() : navigate(to.profile(account.handle)))}
      data-user={account.handle}
    >
      <HoverCard account={account}>
        <XAvatar account={account} />
      </HoverCard>
      <div className='min-w-0 flex-1'>
        <div className='flex items-center justify-between gap-3'>
          <div className='min-w-0'>
            <button
              type='button'
              className='flex max-w-full items-center gap-0.5 font-bold hover:underline'
              onClick={(event) => {
                event.stopPropagation();
                if (onOpen) onOpen();
                else navigate(to.profile(account.handle));
              }}
            >
              <span className='truncate'>{account.name}</span>
              <NameBadges account={account} />
            </button>
            <p className='flex items-center gap-1 text-(--x-dim)'>
              <span className='truncate'>@{account.handle}</span>
              {followedBy && <FollowsYou />}
            </p>
          </div>
          {action === undefined ? (
            <FollowButton account={account} />
          ) : (
            action && (
              <span className='shrink-0' onClick={(event) => event.stopPropagation()}>
                {action}
              </span>
            )
          )}
        </div>
        {bio && account.bio && (
          <p className='mt-1 whitespace-pre-line'>
            <PostText text={account.bio} />
          </p>
        )}
      </div>
    </div>
  );
}
