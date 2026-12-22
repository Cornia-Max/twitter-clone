import { useMemo } from 'react';
import { compact } from '@/ui/format';
import { removeFollower, useFollowList, useMyId, useProfile } from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { viewOriginal } from '../core/original';
import { to } from '../core/routes';
import { IconButton } from '../parts/button';
import { FollowButton } from '../parts/follow-button';
import { XMenu } from '../parts/menu';
import { Empty, Loading, PageHeader, XTabs } from '../parts/page';
import { UserCell } from '../parts/user';
import type { XAccount } from '../../engine';
import type { FollowTab } from '../core/routes';

const TABS: { id: FollowTab; label: string }[] = [
  { id: 'verified_followers', label: 'Verified Followers' },
  { id: 'followers', label: 'Followers' },
  { id: 'following', label: 'Following' }
];

function FollowerActions({ account }: { account: XAccount }): React.JSX.Element {
  const { confirm } = useActions();
  return (
    <span className='flex items-center gap-1'>
      <FollowButton account={account} />
      <XMenu
        label='More'
        trigger={
          <IconButton label='More' tone='accent' className='text-(--x-dim)!'>
            <Icon name='more' size={18.75} />
          </IconButton>
        }
        items={[
          {
            label: 'Remove this follower',
            icon: <Icon name='userMinus' size={18.75} />,
            onSelect: () =>
              confirm({
                title: 'Remove this follower?',
                text: `@${account.handle} will be removed from your followers and won’t be notified by X. They can follow you again in the future.`,
                confirm: 'Remove',
                danger: true,
                run: () => removeFollower(account.id)
              })
          }
        ]}
      />
    </span>
  );
}

/** Who follows an account and whom it follows. Real people's lists are not public without a login on X. */
export function Follows({ handle, tab }: { handle: string; tab: FollowTab }): React.JSX.Element {
  const { account } = useProfile(handle);
  const { navigate } = useNav();
  const mine = useMyId() === account?.id;
  const list = useFollowList(account?.id, tab === 'following' ? 'following' : 'followers');
  const people = useMemo(
    () => (tab === 'verified_followers' ? list.filter(({ verified }) => verified !== 'none') : list),
    [list, tab]
  );
  const total =
    tab === 'following' ? (account?.following ?? 0) : tab === 'followers' ? (account?.followers ?? 0) : 0;
  return (
    <>
      <PageHeader
        title={account?.name ?? `@${handle}`}
        subtitle={`@${account?.handle ?? handle}`}
        below={
          <XTabs
            label='Follow lists'
            tabs={TABS}
            value={tab}
            onChange={(next) => navigate(to.profile(handle, next), { replace: true })}
          />
        }
      />
      {!account ? (
        <Loading />
      ) : people.length ? (
        <>
          {people.map((person) => (
            <UserCell
              key={person.id}
              account={person}
              action={mine && tab !== 'following' ? <FollowerActions account={person} /> : undefined}
            />
          ))}
          {total > people.length && (
            <p className='px-8 py-8 text-center text-(--x-dim)'>and {compact(total - people.length)} more</p>
          )}
        </>
      ) : mine ? (
        tab === 'following' ? (
          <Empty
            title='Be in the know'
            action={{ label: 'Find people to follow', run: () => navigate(to.explore) }}
          >
            Following accounts is an easy way to curate your timeline and know what’s happening with the
            topics and people you’re interested in.
          </Empty>
        ) : (
          <Empty title='Looking for followers?'>
            When someone follows this account, they’ll show up here. Posting and interacting with others helps
            boost followers.
          </Empty>
        )
      ) : (
        <Empty
          title={
            total
              ? `${compact(total)} ${tab === 'following' ? 'following' : 'followers'}`
              : 'This list isn’t public'
          }
          action={
            account.provenance === 'mirrored'
              ? {
                  label: 'View original on X',
                  run: () => viewOriginal(`https://x.com/${account.handle}/${tab}`)
                }
              : undefined
          }
        >
          {account.provenance === 'mirrored'
            ? `X shows who is on it only to people who are logged in there.`
            : `@${account.handle} keeps to a small circle: nobody you can see here yet.`}
        </Empty>
      )}
    </>
  );
}
