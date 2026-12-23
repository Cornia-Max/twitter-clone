import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { share } from '@/os/api';
import { compact, count, duration, timeAgo } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { useMovedTo } from '@/world/offices';
import {
  block,
  isSubscriber,
  mute,
  myId,
  toggleAlerts,
  useOlderPosts,
  useProfile,
  useProfilePosts,
  useXAccount,
  usePost
} from '../../engine';
import { useActions } from '../core/act';
import { GrokIcon, Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { viewOriginal } from '../core/original';
import { profilePath, to } from '../core/routes';
import { AvatarImage, NameBadges } from '../parts/avatar';
import { IconButton, XButton } from '../parts/button';
import { FollowButton, FollowsYou } from '../parts/follow-button';
import { FollowStats } from '../parts/hover-card';
import { useOpenLink } from '../parts/link';
import { XMenu } from '../parts/menu';
import { Empty, Loading, PageHeader, Trouble, XTabs } from '../parts/page';
import { PostText } from '../parts/post-text';
import { PostImage } from '../post/media-grid';
import { PostList } from '../post/post-list';
import { useCopyLink } from '../post/share';
import type { Id } from '@/contracts/common';
import type { XAccount } from '../../engine';
import type { IconName } from '../core/icons';
import type { XTab } from '../parts/page';
import type { XProfileTab } from '../../engine/types';
import type { OlderPosts, ProfileView } from '../../engine';

const joined = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

function Banner({ account }: { account: XAccount }): React.JSX.Element {
  const url = useMediaUrl(account.bannerUrl);
  const [failed, setFailed] = useState(false);
  const sized =
    url && /pbs\.twimg\.com\/profile_banners/.test(url) && !/\/\d+x\d+$/.test(url) ? `${url}/1500x500` : url;
  return (
    <div
      data-page-title={`${account.name} (@${account.handle}) / X`}
      className='aspect-[3/1] w-full overflow-hidden bg-(--x-line-strong)/60'
    >
      {sized && !failed && (
        <img
          src={sized}
          alt=''
          referrerPolicy='no-referrer'
          className='size-full object-cover'
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

const joinToFollow = (name: string) =>
  ({
    icon: 'userPlus',
    tone: 'accent',
    title: `Follow ${name} to see what they share on X.`,
    text: 'Sign up so you never miss their posts.'
  }) as const;

interface ButtonLook {
  tone?: 'plain' | 'dark';
  className?: string;
}
const AskGrok = ({ handle, ...look }: { handle: string } & ButtonLook): React.JSX.Element => {
  const { navigate } = useNav();
  return (
    <IconButton
      label='Ask Grok about this profile'
      onClick={() => navigate(`${to.grok}?profile=${handle}`)}
      {...look}
    >
      <GrokIcon size={18} />
    </IconButton>
  );
};

/** Everything else that can be done with an account. */
function MoreMenu({
  account,
  view: { relation },
  tone,
  className
}: { account: XAccount; view: ProfileView } & ButtonLook): React.JSX.Element {
  const { navigate } = useNav();
  const { attempt, toast, confirm, report } = useActions();
  const copy = useCopyLink();
  const { id, handle, name } = account;
  const url = `https://x.com/${handle}`;
  const join = joinToFollow(name);
  const mine = myId() === id;
  return (
    <XMenu
      label='More'
      sheet={false}
      trigger={
        <IconButton label='More' tone={tone} className={className}>
          <Icon name='more' />
        </IconButton>
      }
      items={[
        {
          label: 'Copy link to profile',
          icon: <Icon name='link' size={18.75} />,
          onSelect: () => copy(url)
        },
        {
          label: 'Share profile via …',
          icon: <Icon name='share' size={18.75} />,
          onSelect: () => void share({ url, title: `${name} (@${handle}) on X` })
        },
        {
          label: `Search @${handle}’s posts`,
          icon: <Icon name='search' size={18.75} />,
          onSelect: () => navigate(to.search(`from:${handle}`))
        },
        account.provenance === 'mirrored' && {
          label: 'View original on X',
          icon: <Icon name='x' size={18.75} />,
          onSelect: () => viewOriginal(account.sourceUrl ?? url)
        },
        !mine && {
          label: `Add/remove @${handle} from Lists`,
          icon: <Icon name='list' size={18.75} />,
          onSelect: () => attempt(() => navigate(to.addToList(handle)), join)
        },
        !mine && {
          label: relation.muted ? `Unmute @${handle}` : 'Mute',
          icon: <Icon name='mute' size={18.75} />,
          onSelect: () => {
            if (attempt(() => mute(id), join))
              toast(`@${handle} has been ${relation.muted ? 'unmuted' : 'muted'}`);
          }
        },
        !mine && {
          label: relation.blocked ? `Unblock @${handle}` : `Block @${handle}`,
          icon: <Icon name='block' size={18.75} />,
          onSelect: () =>
            relation.blocked
              ? attempt(() => block(id))
              : confirm({
                  title: `Block @${handle}?`,
                  text: `They will be able to see your public posts, but will no longer be able to engage with them. @${handle} will also not be able to follow or message you, and you will not see notifications from them.`,
                  confirm: 'Block',
                  danger: true,
                  run: () => attempt(() => block(id), join)
                })
        },
        !mine && {
          label: `Report @${handle}`,
          icon: <Icon name='flag' size={18.75} />,
          onSelect: () => (myId() ? report({ accountId: id }) : attempt(() => undefined, join))
        }
      ]}
    />
  );
}

function Actions({ account, view }: { account: XAccount; view: ProfileView }): React.JSX.Element {
  const { navigate, layout } = useNav();
  const { attempt, toast } = useActions();
  const { relation, messaging } = view;
  const { id, handle } = account;
  if (myId() === id)
    return (
      <XButton look='outline' onClick={() => navigate(to.editProfile)}>
        Edit profile
      </XButton>
    );
  const outline = 'size-9! border border-(--x-line-strong)';
  return (
    <>
      {layout !== 'narrow' && (
        <>
          <MoreMenu account={account} view={view} className={outline} />
          <AskGrok handle={handle} className={outline} />
        </>
      )}
      {messaging.ok && (
        <IconButton label='Message' className={outline} onClick={() => navigate(to.message(handle))}>
          <Icon name='mail' />
        </IconButton>
      )}
      {relation.following && (
        <IconButton
          label={relation.alerts ? 'Turn off notifications' : 'Notify me about their posts'}
          className={outline}
          onClick={() => {
            if (attempt(() => toggleAlerts(id)))
              toast(
                relation.alerts
                  ? `You will no longer receive notifications about @${handle}’s posts.`
                  : `You will receive notifications for new posts from @${handle}.`
              );
          }}
        >
          <Icon name={relation.alerts ? 'bellFill' : 'bellPlus'} />
        </IconButton>
      )}
      <FollowButton account={account} size='md' />
    </>
  );
}

function Facts({ account }: { account: XAccount }): React.JSX.Element {
  const open = useOpenLink();
  const website = account.website;
  // Whoever moved in this world stands there with the new town.
  const moved = useMovedTo(account.actorId);
  return (
    <div className='mt-3 flex flex-wrap empty:hidden gap-x-3 gap-y-0.5 text-(--x-dim)'>
      {account.category && (
        <span className='flex items-center gap-1'>
          <Icon name='article' size={18.75} /> {account.category}
        </span>
      )}
      {(moved ?? account.location) && (
        <span className='flex items-center gap-1'>
          <Icon name='place' size={18.75} /> {moved ?? account.location}
          {moved && <SimMark provenance='simulated' />}
        </span>
      )}
      {website && (
        <span className='flex min-w-0 items-center gap-1'>
          <Icon name='link' size={18.75} className='shrink-0' />
          <a
            href={website}
            className='truncate text-(--x-accent) hover:underline'
            onClick={(event) => {
              event.preventDefault();
              open(/^https?:/.test(website) ? website : `https://${website}`);
            }}
          >
            {website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
          </a>
        </span>
      )}
      {account.joinedAt > 0 && (
        <span className='flex items-center gap-1'>
          <Icon name='calendar' size={18.75} /> Joined {joined(account.joinedAt)}
        </span>
      )}
    </div>
  );
}

const EMPTY: Record<XProfileTab, [mine: [string, string], theirs: [string, string]]> = {
  posts: [
    ['You haven’t posted yet', 'When you post, it will show up here.'],
    ['@% hasn’t posted', 'When they do, their posts will show up here.']
  ],
  replies: [
    ['You haven’t replied yet', 'Your posts and replies will show up here.'],
    ['@% hasn’t replied', 'When they do, their replies will show up here.']
  ],
  reposts: [
    ['You haven’t reposted yet', 'Posts you share with your followers will show up here.'],
    ['@% hasn’t reposted', 'When they do, those posts will show up here.']
  ],
  highlights: [
    ['Highlight on your profile', 'Your best posts will show up here once you have some.'],
    ['Nothing to see here yet', '@% hasn’t highlighted anything.']
  ],
  articles: [
    ['Write Articles on X', 'When you publish an article it will show up in this tab.'],
    ['Nothing to see here yet', '@% hasn’t published any articles.']
  ],
  media: [
    ['Lights, camera … attachments!', 'When you post photos or videos, they will show up here.'],
    ['@% hasn’t posted media', 'Once they do, those posts will show up here.']
  ],
  likes: [
    [
      'You don’t have any likes yet',
      'Tap the heart on any post to show it some love. When you do, it’ll show up here.'
    ],
    ['Likes are private', 'Only @% can see which posts they liked.']
  ]
};

function MediaCell({ id }: { id: Id }): React.JSX.Element | null {
  const post = usePost(id);
  const { navigate } = useNav();
  const author = useXAccount(post?.authorId);
  const [item] = post?.media ?? [];
  if (!post || !author || !item) return null;
  const film = item.kind === 'video' || (item.kind === 'gif' && !!item.posterUrl);
  return (
    <button
      type='button'
      aria-label={item.alt || post.text.slice(0, 80) || 'Media'}
      className='relative aspect-square overflow-hidden bg-(--x-field) hover:brightness-90'
      onClick={() => navigate(to.photo(author.handle, id, 0))}
    >
      <PostImage
        item={film ? { ...item, kind: 'image', url: item.posterUrl ?? '' } : item}
        className='absolute inset-0 size-full object-cover'
      />
      {item.kind === 'video' && !!item.durationMs && (
        <span className='absolute bottom-1 left-1 rounded-[4px] bg-black/77 px-1 text-[12px] text-white'>
          {duration(item.durationMs, 'clock')}
        </span>
      )}
      {post.media.length > 1 && (
        <span className='absolute right-1.5 bottom-1 text-white drop-shadow'>
          <Icon name='copy' size={16} />
        </span>
      )}
    </button>
  );
}

/** What stands below the last post that is there. */
function Below({ older }: { older: OlderPosts }): React.JSX.Element {
  if (older.trouble) return <Trouble text={older.trouble} retry={older.more} />;
  return older.end ? <div className='h-40' /> : <Loading />;
}

/** Tells when the end of a grid comes near. */
function EndMark({ onNear }: { onNear: () => void }): React.JSX.Element {
  const mark = useRef<HTMLDivElement>(null);
  const { scroller } = useNav();
  useEffect(() => {
    if (!mark.current) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && onNear(), {
      root: scroller,
      rootMargin: '1200px'
    });
    watcher.observe(mark.current);
    return () => watcher.disconnect();
  }, [onNear, scroller]);
  return <div ref={mark} />;
}

function ProfilePosts({
  account,
  tab,
  view
}: {
  account: XAccount;
  tab: XProfileTab;
  view: ProfileView;
}): React.JSX.Element {
  const mine = myId() === account.id;
  const { ids, pinnedId, threads } = useProfilePosts(account.handle, tab);
  const older = useOlderPosts(account.id, tab);
  if (!mine && tab === 'likes') return <Nothing tab='likes' mine={false} handle={account.handle} />;
  if (ids.length || pinnedId) {
    if (tab === 'media')
      return (
        <>
          <div className='grid grid-cols-3 gap-1'>
            {ids.map((id) => (
              <MediaCell key={id} id={id} />
            ))}
          </div>
          {/* A new mark after every page: the old one may not have left the screen. */}
          <EndMark key={ids.length} onNear={older.more} />
          <Below older={older} />
        </>
      );
    return (
      <PostList
        key={tab}
        ids={ids}
        groups={threads}
        ownThreads
        pinnedId={pinnedId}
        parents={tab === 'replies'}
        onEnd={older.more}
        footer={<Below older={older} />}
      />
    );
  }
  if (view.loading || older.loading) return <Loading />;
  if (view.trouble)
    return (
      <Trouble
        text={account.unread ? `@${account.handle} couldn’t be loaded from X right now.` : view.trouble}
        retry={view.retry}
      />
    );
  // Whether they have posted anything is not known yet.
  if (account.unread) return <Loading />;
  if (account.protected && account.provenance === 'mirrored' && !mine)
    return (
      <Empty title='These posts are protected'>
        Only approved followers can see @{account.handle}’s posts. To request access, click Follow.
      </Empty>
    );
  if (older.trouble) return <Trouble text={older.trouble} retry={older.more} />;
  if (!older.end && account.posts > 0) return <FirstPage more={older.more} />;
  return <Nothing tab={tab} mine={mine} handle={account.handle} />;
}

/** The profile came without posts: ask for them. */
function FirstPage({ more }: { more: () => void }): React.JSX.Element {
  useEffect(more, [more]);
  return <Loading />;
}

function Nothing({
  tab,
  mine,
  handle
}: {
  tab: XProfileTab;
  mine: boolean;
  handle: string;
}): React.JSX.Element {
  const [title, text] = EMPTY[tab][mine ? 0 : 1];
  return <Empty title={title.replace('%', handle)}>{text.replace('%', handle)}</Empty>;
}

/** On the phone the banner reaches the top and carries the buttons; the name comes when it has been scrolled away. */
function PhoneHeader({ account, view }: { account: XAccount; view: ProfileView }): React.JSX.Element {
  const { close, navigate, scroller } = useNav();
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!scroller) return;
    const check = (): void => setPast(scroller.scrollTop > scroller.clientWidth / 3 - 20);
    check();
    scroller.addEventListener('scroll', check, { passive: true });
    return () => scroller.removeEventListener('scroll', check);
  }, [scroller]);
  const look = { tone: past ? 'plain' : 'dark' } as const;
  return (
    <header className='sticky top-0 z-20 h-0'>
      <div
        className={cn(
          'flex h-[53px] items-center gap-3 px-3 transition-colors',
          past && 'border-b border-(--x-line) bg-(--x-glass) backdrop-blur-md'
        )}
      >
        <IconButton label='Back' onClick={close} {...look}>
          <Icon name='back' />
        </IconButton>
        <div className={cn('min-w-0 flex-1', !past && 'invisible')}>
          <p className='flex items-center gap-1 text-[17px] leading-5 font-bold'>
            <span className='truncate'>{account.name}</span>
            <NameBadges account={account} size={18} />
          </p>
          {account.posts > 0 && (
            <p className='text-[13px] leading-4 text-(--x-dim)'>
              {compact(account.posts)} {account.posts === 1 ? 'post' : 'posts'}
            </p>
          )}
        </div>
        <AskGrok handle={account.handle} {...look} />
        <IconButton
          label={`Search @${account.handle}’s posts`}
          onClick={() => navigate(to.search(`from:${account.handle}`))}
          {...look}
        >
          <Icon name='search' />
        </IconButton>
        <MoreMenu account={account} view={view} {...look} />
      </div>
    </header>
  );
}

export function Profile({ handle, tab }: { handle: string; tab: XProfileTab }): React.JSX.Element {
  const view = useProfile(handle);
  const { account, relation, loading, missing, trouble, retry } = view;
  const { navigate, layout } = useNav();
  const [peek, setPeek] = useState(false);
  const mine = !!account && account.id === myId();

  if (!account || account.suspended || missing)
    return (
      <>
        <PageHeader title={account?.suspended ? `@${account.handle}` : 'Profile'} />
        <div className='relative'>
          <div className='aspect-[3/1] bg-(--x-field)' />
          <div className='px-4'>
            <div className='-mt-[15%] aspect-square w-[25%] max-w-[134px] rounded-full border-4 border-(--x-bg) bg-(--x-card)' />
            <p className='mt-3 text-xl font-extrabold'>@{account?.handle ?? handle}</p>
          </div>
          {account?.suspended ? (
            <Empty title='Account suspended'>X suspends accounts which violate the X Rules.</Empty>
          ) : missing ? (
            <Empty title='This account doesn’t exist'>Try searching for another.</Empty>
          ) : trouble ? (
            <Trouble text={`@${handle} couldn’t be loaded from X. ${trouble}`} retry={retry} />
          ) : (
            loading && <Loading />
          )}
        </div>
      </>
    );

  const hidden = (relation.blocked && !peek) || relation.blockedMe;
  const phone = layout === 'narrow';
  const open = (next: XProfileTab): void => navigate(profilePath(account.handle, next), { replace: true });
  const front = tab === 'highlights' ? 'highlights' : 'posts';
  const icon = (id: XProfileTab, label: string, name: IconName): XTab<XProfileTab> => ({
    id,
    label,
    icon: <Icon name={name} size={19} />,
    iconOnly: true
  });
  const tabs: XTab<XProfileTab>[] = phone
    ? [
        {
          ...icon(front, front === 'posts' ? 'Posts' : 'Highlights', 'edit'),
          iconOnly: tab !== front,
          opens: true
        },
        icon('replies', 'Replies', 'reply'),
        icon('reposts', 'Reposts', 'repost'),
        icon('media', 'Media', 'image'),
        icon('articles', 'Articles', 'article'),
        ...(mine ? [icon('likes', 'Likes', 'heart')] : [])
      ]
    : [
        { id: 'posts', label: 'Posts' },
        { id: 'replies', label: 'Replies' },
        { id: 'highlights', label: 'Highlights' },
        { id: 'articles', label: 'Articles' },
        { id: 'media', label: 'Media' },
        ...(mine ? [{ id: 'likes' as const, label: 'Likes' }] : [])
      ];
  return (
    <>
      {phone ? (
        <PhoneHeader account={account} view={view} />
      ) : (
        <PageHeader
          title={
            <>
              <span className='truncate'>{account.name}</span>
              <NameBadges account={account} size={20} />
            </>
          }
          subtitle={
            account.posts > 0 ? (
              <span title={count(account.posts)}>
                {compact(account.posts)} {account.posts === 1 ? 'post' : 'posts'}
              </span>
            ) : undefined
          }
        >
          <IconButton
            label={`Search @${account.handle}’s posts`}
            onClick={() => navigate(to.search(`from:${account.handle}`))}
          >
            <Icon name='search' />
          </IconButton>
        </PageHeader>
      )}
      <Banner key={account.bannerUrl} account={account} />
      <div className='px-4 pt-3'>
        <div className='flex justify-between'>
          <div className='relative -mt-[15%] w-[25%] max-w-[141px] min-w-12'>
            <div
              className={cn(
                'w-fit border-4 border-(--x-bg) bg-(--x-bg)',
                account.verified === 'gold' ? 'rounded-[14%]' : 'rounded-full'
              )}
            >
              <AvatarImage account={account} size={400} className='size-full! max-w-full' />
            </div>
          </div>
          <div className='flex h-9 flex-wrap items-center justify-end gap-2'>
            <Actions account={account} view={view} />
          </div>
        </div>
        <h2 className='mt-3 flex items-center gap-1 text-xl leading-6 font-extrabold'>
          <span className='min-w-0'>{account.name}</span>
          <NameBadges account={account} size={20} />
        </h2>
        <p className='flex items-center gap-1 text-(--x-dim)'>
          @{account.handle} {relation.followedBy && <FollowsYou />}
        </p>
        {account.bio && (
          <p className='mt-3 whitespace-pre-line'>
            <PostText text={account.bio} />
          </p>
        )}
        <Facts account={account} />
        <FollowStats account={account} className='mt-3' />
        {account.provenance === 'mirrored' && !account.unread && (
          <p className='mt-3 flex flex-wrap items-center gap-x-1 text-[13px] leading-4 text-(--x-dim)'>
            {account.changed ? (
              'A real profile that was changed in this world'
            ) : (
              <>
                Real profile, read from X
                {account.mirroredAt
                  ? ` ${timeAgo(Math.min(account.mirroredAt, clock.now()), { now: clock.now(), style: 'long' })}`
                  : ''}
              </>
            )}{' '}
            ·
            <button
              type='button'
              className='text-(--x-accent) hover:underline'
              onClick={() => viewOriginal(account.sourceUrl ?? `https://x.com/${account.handle}`)}
            >
              View original on X
            </button>
          </p>
        )}
        {relation.muted && !relation.blocked && (
          <p className='mt-3 text-(--x-dim)'>You have muted posts from this account.</p>
        )}
        {mine && !isSubscriber(account.id) && (
          <div className='mt-4 rounded-2xl bg-(--x-repost)/12 p-4'>
            <h3 className='text-xl leading-6 font-extrabold'>You aren’t verified yet</h3>
            <p className='mt-1'>Get verified for boosted replies, analytics, ad-free browsing, and more.</p>
            <XButton className='mt-3' onClick={() => navigate(to.premium)}>
              Get verified
            </XButton>
          </div>
        )}
      </div>
      {hidden ? (
        <div className='mt-3 border-t border-(--x-line)'>
          {relation.blockedMe ? (
            <Empty title={`@${account.handle} blocked you`}>
              You can view public posts from @{account.handle}, but you are blocked from engaging with them.
              You also cannot follow or message @{account.handle}.
            </Empty>
          ) : (
            <Empty
              title={`@${account.handle} is blocked`}
              action={{ label: 'View posts', run: () => setPeek(true) }}
            >
              Are you sure you want to view these posts? Viewing posts won’t unblock @{account.handle}.
            </Empty>
          )}
        </div>
      ) : (
        <>
          <div className='mt-1 border-b border-(--x-line)'>
            <XTabs
              label='Profile timelines'
              value={tab}
              tabs={tabs}
              onChange={(next) =>
                open(
                  phone && next === tab && next === front
                    ? front === 'posts'
                      ? 'highlights'
                      : 'posts'
                    : next
                )
              }
            />
          </div>
          <ProfilePosts key={account.id} account={account} tab={tab} view={view} />
        </>
      )}
    </>
  );
}
