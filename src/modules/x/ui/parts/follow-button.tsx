import { useState } from 'react';
import { block, follow, useMyId, useRelation } from '../../engine';
import { useActions } from '../core/act';
import { XButton } from './button';
import type { XAccount } from '../../engine';

export const FollowsYou = (): React.JSX.Element => (
  <span className='shrink-0 rounded-[4px] bg-(--x-field) px-1 text-[11px] leading-4 font-medium text-(--x-dim)'>
    Follows you
  </span>
);

/** Follow, Following (Unfollow on hover), Follow back, Blocked (Unblock on hover). */
export function FollowButton({
  account,
  size = 'sm'
}: {
  account: XAccount;
  size?: 'sm' | 'md';
}): React.JSX.Element | null {
  const me = useMyId();
  const relation = useRelation(account.id);
  const { attempt, confirm } = useActions();
  const [over, setOver] = useState(false);
  if (me === account.id) return null;
  const { handle, id, name } = account;

  if (relation.blocked)
    return (
      <XButton
        look='danger'
        size={size}
        className='min-w-24'
        onPointerEnter={(event) => event.pointerType === 'mouse' && setOver(true)}
        onPointerLeave={() => setOver(false)}
        onClick={(event) => {
          event.stopPropagation();
          confirm({
            title: `Unblock @${handle}?`,
            text: 'They will be able to follow you and engage with your public posts.',
            confirm: 'Unblock',
            run: () => attempt(() => block(id))
          });
        }}
      >
        {over ? 'Unblock' : 'Blocked'}
      </XButton>
    );

  if (relation.following)
    return (
      <XButton
        look={over ? 'outline-danger' : 'outline'}
        size={size}
        className='min-w-[102px]'
        aria-label={`Following @${handle}`}
        onPointerEnter={(event) => event.pointerType === 'mouse' && setOver(true)}
        onPointerLeave={() => setOver(false)}
        onClick={(event) => {
          event.stopPropagation();
          confirm({
            title: `Unfollow @${handle}?`,
            text: 'Their posts will no longer show up in your For You timeline. You can still view their profile, unless their posts are protected.',
            confirm: 'Unfollow',
            run: () => attempt(() => follow(id))
          });
        }}
      >
        {over ? 'Unfollow' : 'Following'}
      </XButton>
    );

  return (
    <XButton
      size={size}
      aria-label={`Follow @${handle}`}
      disabled={relation.blockedMe}
      onClick={(event) => {
        event.stopPropagation();
        attempt(() => follow(id), {
          icon: 'userPlus',
          tone: 'accent',
          title: `Follow ${name} to see what they share on X.`,
          text: 'Sign up so you never miss their posts.'
        });
        setOver(false);
      }}
    >
      {relation.followedBy ? 'Follow back' : 'Follow'}
    </XButton>
  );
}
