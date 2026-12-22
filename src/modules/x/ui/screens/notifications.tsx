import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import {
  appealCase,
  markNotificationsRead,
  RULES,
  useMe,
  useMyCases,
  usePost,
  useXAccount,
  useXNotifications,
  XError
} from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { AvatarImage, NameBadges } from '../parts/avatar';
import { IconButton, XButton } from '../parts/button';
import { DialogHeader, XDialog } from '../parts/dialog';
import { XLink } from '../parts/link';
import { Empty, PageHeader, XTabs } from '../parts/page';
import { PostCard } from '../post/post-card';
import { sendTime } from '../compose/send-time';
import { Drawer } from '../shell/drawer';
import { AccountNotice } from '../shell/notices';
import { fullDate, RelativeTime } from '@/ui/format';
import type { IconName } from '../core/icons';
import type { Id } from '@/contracts/common';
import type { ModerationCase, XNotification, XNotificationTab } from '../../engine';

type Kind = XNotification['kind'];
const LOOK: Partial<Record<Kind, [IconName, string]>> = {
  like: ['heartFill', 'text-(--x-like)'],
  repost: ['repostBold', 'text-(--x-repost)'],
  follow: ['userFill', 'text-(--x-accent)'],
  milestone: ['premium', 'text-[#7856ff]'],
  moderation: ['flag', 'text-(--x-danger)'],
  community_note: ['people', 'text-(--x-accent)'],
  dm_request: ['mailFill', 'text-(--x-accent)'],
  payout: ['money', 'text-(--x-repost)'],
  system: ['x', 'text-(--x-text)']
};
const VERB: Partial<Record<Kind, string>> = {
  like: 'liked your post',
  repost: 'reposted your post',
  follow: 'followed you'
};

function Face({ id }: { id: Id }): React.JSX.Element | null {
  const account = useXAccount(id);
  return account ? (
    <XLink path={to.profile(account.handle)} aria-label={account.name}>
      <AvatarImage account={account} size={32} />
    </XLink>
  ) : null;
}

function Name({ id }: { id: Id }): React.JSX.Element | null {
  const account = useXAccount(id);
  return account ? (
    <XLink
      path={to.profile(account.handle)}
      className='inline-flex max-w-full items-center gap-0.5 align-bottom font-bold hover:underline'
    >
      <span className='truncate'>{account.name}</span>
      <NameBadges account={account} size={16} />
    </XLink>
  ) : null;
}

const SANCTIONS: Record<string, string> = {
  none: 'No violation found',
  limited: 'Visibility limited',
  removed: 'Post removed',
  lock_12h: 'Account locked for 12 hours',
  lock_7d: 'Account locked for 7 days',
  suspended: 'Account suspended'
};

/** One decision of X's reviewers, with the appeal. */
function CaseDialog({ item, onClose }: { item: ModerationCase; onClose: () => void }): React.JSX.Element {
  const { attempt, toast } = useActions();
  const post = usePost(item.postId);
  const [text, setText] = useState('');
  const { decision, appeal } = item;
  return (
    <XDialog open onClose={onClose} label='Decision' className='flex max-h-[90cqh] flex-col overflow-y-auto'>
      <DialogHeader title='X Safety' onClose={onClose} />
      <div className='flex flex-col gap-4 px-6 pt-2 pb-6'>
        <h3 className='text-[23px] leading-7 font-extrabold'>
          {decision ? SANCTIONS[decision.sanction] : 'Under review'}
        </h3>
        {decision && decision.rule !== 'none' && (
          <p>
            We found that {item.postId ? 'your post' : 'your account'} broke the X Rules against{' '}
            <b>{RULES[decision.rule]}</b>.
          </p>
        )}
        {decision?.explanation && <p className='text-(--x-dim)'>{decision.explanation}</p>}
        {post && (
          <blockquote className='rounded-2xl border border-(--x-line) p-3 whitespace-pre-wrap'>
            {post.text}
            <footer className='mt-1 text-(--x-dim)'>{fullDate(post.createdAt)}</footer>
          </blockquote>
        )}
        {appeal ? (
          <div className='rounded-2xl bg-(--x-card) p-4'>
            <p className='font-bold'>
              {appeal.outcome === 'granted'
                ? 'Appeal granted'
                : appeal.outcome === 'denied'
                  ? 'Appeal denied'
                  : 'Your appeal is being reviewed'}
            </p>
            <p className='mt-1 text-(--x-dim)'>
              {appeal.outcome === 'granted'
                ? 'We looked again and reversed our decision. We’re sorry for the mistake.'
                : appeal.outcome === 'denied'
                  ? 'We looked again and our decision stands. It can’t be appealed a second time.'
                  : `Sent ${fullDate(appeal.at)}. You’ll get a notification with the answer.`}
            </p>
            <p className='mt-2 whitespace-pre-wrap'>“{appeal.text}”</p>
          </div>
        ) : (
          item.status === 'decided' &&
          decision?.sanction !== 'none' && (
            <>
              <label className='block rounded-[4px] border border-(--x-line-strong) p-2 focus-within:border-(--x-accent)'>
                <span className='text-[13px] text-(--x-dim)'>Tell us why you think this was a mistake</span>
                <textarea
                  rows={4}
                  value={text}
                  maxLength={2000}
                  className='mt-1 block w-full resize-none bg-transparent text-[17px] leading-6 outline-none'
                  onChange={(event) => setText(event.target.value)}
                />
              </label>
              <XButton
                size='lg'
                disabled={text.trim().length < 10}
                onClick={() => {
                  const sent = attempt(() => {
                    const result = appealCase(item.id, text.trim());
                    if (!result.ok) throw new XError(result.message);
                  });
                  if (sent) toast('Your appeal was sent.');
                }}
              >
                Submit appeal
              </XButton>
            </>
          )
        )}
      </div>
    </XDialog>
  );
}

function Row({
  item,
  unread,
  onCase
}: {
  item: XNotification;
  unread: boolean;
  onCase: (item: XNotification) => void;
}): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const post = usePost(item.postId);
  const first = useXAccount(item.actorIds[0]);
  if (item.kind === 'reply' || item.kind === 'mention' || item.kind === 'quote')
    return item.postId ? (
      <div className={cn(unread && 'bg-(--x-accent-soft)')}>
        <PostCard id={item.postId} />
      </div>
    ) : null;

  const [icon, tone] = LOOK[item.kind] ?? ['bell', 'text-(--x-accent)'];
  const rest = item.actorIds.length + (item.others ?? 0) - 1;
  const open = (): void => {
    if (item.kind === 'moderation') onCase(item);
    else if (item.kind === 'dm_request') navigate(to.messages);
    else if (item.kind === 'payout') navigate(to.monetization);
    else if (item.kind === 'follow')
      navigate(
        rest > 0 && me
          ? to.profile(me.handle, 'followers')
          : first
            ? to.profile(first.handle)
            : to.notifications
      );
    else if (item.postId && me) navigate(to.post(me.handle, item.postId));
    else if (first) navigate(to.profile(first.handle));
  };
  return (
    <article
      tabIndex={0}
      className={cn(
        'flex cursor-pointer gap-3 border-b border-(--x-line) px-4 py-3 transition-colors duration-200 hover:bg-(--x-hover)',
        unread && 'bg-(--x-accent-soft)'
      )}
      onClick={open}
      onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && open()}
      data-notification={item.kind}
    >
      <span className={cn('flex w-10 shrink-0 justify-end', tone)}>
        <Icon name={icon} size={28} />
      </span>
      <div className='min-w-0 flex-1'>
        {item.actorIds.length > 0 && VERB[item.kind] && (
          <div className='mb-2 flex gap-1.5 overflow-hidden'>
            {item.actorIds.slice(0, 8).map((id) => (
              <Face key={id} id={id} />
            ))}
          </div>
        )}
        {VERB[item.kind] ? (
          <p>
            <Name id={item.actorIds[0]} />
            {rest > 0 && (
              <>
                {' '}
                and{' '}
                {item.actorIds.length === 2 && !item.others ? (
                  <Name id={item.actorIds[1]} />
                ) : (
                  `${rest.toLocaleString('en-US')} others`
                )}
              </>
            )}{' '}
            {VERB[item.kind]}{' '}
            <span className='text-(--x-dim)'>
              · <RelativeTime at={item.at} />
            </span>
          </p>
        ) : (
          <p className='whitespace-pre-line'>
            {item.text}{' '}
            <span className='text-(--x-dim)'>
              · <RelativeTime at={item.at} />
            </span>
          </p>
        )}
        {post && item.kind !== 'follow' && (post.text || post.media.length > 0) && (
          <p className='mt-2 line-clamp-3 whitespace-pre-wrap text-(--x-dim)'>
            {post.text || (post.media.length === 1 ? 'Your photo' : `${post.media.length} photos`)}
          </p>
        )}
        {item.kind === 'moderation' && <p className='mt-1 text-(--x-accent)'>See the decision</p>}
      </div>
    </article>
  );
}

const NOTHING: Record<XNotificationTab, [string, string]> = {
  all: [
    'Nothing to see here — yet',
    'From likes to reposts and a whole lot more, this is where all the action happens.'
  ],
  verified: [
    'Nothing to see here — yet',
    'Likes, mentions, reposts, and a whole lot more — when it comes from a verified account, you’ll find it here.'
  ],
  mentions: ['Nothing to see here — yet', 'When someone mentions you, you’ll find it here.']
};

export function Notifications({ tab }: { tab: XNotificationTab }): React.JSX.Element {
  const { navigate, layout } = useNav();
  const me = useMe();
  const { items, unread } = useXNotifications(tab);
  const cases = useMyCases();
  const [chosen, setChosen] = useState<Id>();
  const [drawer, setDrawer] = useState(false);
  const narrow = layout === 'narrow';
  // What was new when the screen opened stays marked while it is being read.
  const [fresh, setFresh] = useState<Id[]>([]);
  const news = useMemo(() => items.filter(({ read }) => !read).map(({ id }) => id), [items]);
  if (news.some((id) => !fresh.includes(id))) setFresh([...fresh, ...news]);
  useEffect(() => {
    if (unread) markNotificationsRead();
  }, [unread]);
  const current = cases.find(({ id }) => id === chosen);
  const latest = cases.find(({ decision }) => decision && decision.sanction !== 'none');

  return (
    <>
      <PageHeader
        back={false}
        title={
          <>
            {narrow && me && (
              <button
                type='button'
                aria-label='Open account menu'
                className='mr-5'
                onClick={() => setDrawer(true)}
              >
                <AvatarImage account={me} size={32} />
              </button>
            )}
            Notifications
          </>
        }
        below={
          <XTabs
            label='Notifications'
            value={tab}
            tabs={[
              { id: 'all', label: 'All' },
              { id: 'verified', label: 'Verified' },
              { id: 'mentions', label: 'Mentions' }
            ]}
            onChange={(next) =>
              navigate(next === 'all' ? to.notifications : `${to.notifications}/${next}`, { replace: true })
            }
          />
        }
      >
        <IconButton label='Notification settings' onClick={() => navigate(to.notificationSettings)}>
          <Icon name='gear' />
        </IconButton>
      </PageHeader>
      <AccountNotice />
      {tab === 'all' && me && (me.locked || me.suspended) && latest && (
        <button
          type='button'
          className='flex w-full items-center justify-between gap-4 border-b border-(--x-line) px-4 py-3 text-left transition-colors hover:bg-(--x-hover)'
          onClick={() => setChosen(latest.id)}
        >
          <span>
            <b className='block'>{latest.decision && SANCTIONS[latest.decision.sanction]}</b>
            <span className='text-(--x-dim)'>
              {latest.appeal ? 'Follow your appeal' : 'Read why, and appeal if you think it was a mistake'}
              {me.locked ? ` · until ${sendTime(me.locked.until)}` : ''}
            </span>
          </span>
          <Icon name='chevron' className='shrink-0 text-(--x-dim)' />
        </button>
      )}
      {items.length ? (
        items.map((item) => (
          <Row
            key={item.id}
            item={item}
            unread={fresh.includes(item.id)}
            onCase={(note) =>
              setChosen(
                (cases.find(({ postId }) => postId && postId === note.postId) ?? latest ?? cases[0])?.id
              )
            }
          />
        ))
      ) : (
        <Empty title={NOTHING[tab][0]}>{NOTHING[tab][1]}</Empty>
      )}
      <div className='h-28' />
      {current && <CaseDialog item={current} onClose={() => setChosen(undefined)} />}
      {narrow && <Drawer open={drawer} onClose={() => setDrawer(false)} />}
    </>
  );
}
