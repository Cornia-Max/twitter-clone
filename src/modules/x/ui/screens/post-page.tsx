import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { plural } from '@/ui/format';
import { Spinner } from '@/ui/spinner';
import { brainAvailable } from '@/brain';
import { secrets } from '@/world/settings';
import {
  isMine,
  storedPost,
  useMe,
  usePostingBlock,
  useRelation,
  useThread,
  useTimeline,
  useXAccount
} from '../../engine';
import { ComposerForm } from '../compose/composer';
import { useComposer } from '../compose/model';
import { useNav } from '../core/nav';
import { viewOriginal } from '../core/original';
import { Icon } from '../core/icons';
import { to } from '../core/routes';
import { XMenu } from '../parts/menu';
import { Empty, Loading, PageHeader, Trouble } from '../parts/page';
import { FocusedPost, PostCard } from '../post/post-card';
import { PostList } from '../post/post-list';
import { PostMenu } from '../post/post-menu';
import type { Id } from '@/contracts/common';
import type { ReplyOrder, ThreadState, XAccount, XPost } from '../../engine';

const ORDERS: Record<ReplyOrder, string> = { relevant: 'Relevant', recent: 'Recent', likes: 'Likes' };

/** Whether the author lets this visitor answer, in X's words. */
function useReplyLimit(post: XPost, author: XAccount | undefined): string | null {
  const me = useMe();
  const { followedBy } = useRelation(author?.id);
  if (!author || author.id === me?.id || post.whoCanReply === 'everyone') return null;
  const mentioned = !!me && post.text.toLowerCase().includes(`@${me.handle.toLowerCase()}`);
  if (mentioned) return null;
  if (post.whoCanReply === 'mentioned') return `Only accounts @${author.handle} mentioned can reply`;
  if (post.whoCanReply === 'following')
    return followedBy ? null : `Accounts @${author.handle} follows or mentioned can reply`;
  return me && me.verified !== 'none' ? null : 'Only some accounts can reply: Verified accounts';
}

function ReplyBox({ post }: { post: XPost }): React.JSX.Element | null {
  const me = useMe();
  const author = useXAccount(post.authorId);
  const composer = useComposer({ replyTo: post.id });
  const limited = useReplyLimit(post, author);
  const block = usePostingBlock();
  if (!me || block || (post.status !== 'live' && post.status !== 'limited')) return null;
  if (limited)
    return (
      <div className='flex items-center gap-3 border-b border-(--x-line) px-4 py-3'>
        <span className='grid size-9 shrink-0 place-items-center rounded-full bg-(--x-accent) text-(--x-on-accent)'>
          <Icon name={post.whoCanReply === 'mentioned' ? 'at' : 'userPlus'} />
        </span>
        <p>
          <b className='block'>Who can reply?</b>
          <span className='text-(--x-dim)'>{limited}</span>
        </p>
      </div>
    );
  return (
    <div className='border-b border-(--x-line)'>
      <ComposerForm composer={composer} variant='reply' />
    </div>
  );
}

/** More of what the post is about, below the replies, as X does. */
function Related({ post }: { post: XPost }): React.JSX.Element | null {
  const { ids } = useTimeline('foryou');
  const topic = storedPost(post.id)?.topic;
  const related = useMemo(() => {
    // From across X: what the reader or the author of this one wrote is on their profile.
    const others = ids.filter((id) => {
      const other = storedPost(id);
      return (
        other &&
        !other.repostOfId &&
        other.rootId !== post.rootId &&
        other.authorId !== post.authorId &&
        !isMine(other.authorId)
      );
    });
    const alike = others.filter((id) => storedPost(id)?.topic === topic);
    // Little is written about a puppy; then it is what else goes around.
    return [...new Set([...(topic ? alike : []), ...others])].slice(0, 8);
  }, [ids, post.authorId, post.rootId, topic]);
  if (!related.length) return null;
  return (
    <section>
      <div className='border-b border-(--x-line) px-4 py-3'>
        <h2 className='text-xl leading-6 font-extrabold'>Discover more</h2>
        <p className='text-[13px] text-(--x-dim)'>Sourced from across X</p>
      </div>
      {related.map((id) => (
        <PostCard key={id} id={id} />
      ))}
    </section>
  );
}

export function PostPage({ id }: { id: Id }): React.JSX.Element {
  const [order, setOrder] = useState<ReplyOrder>('relevant');
  const {
    ancestors,
    groups,
    hidden,
    concealed,
    waiting,
    more,
    showNew,
    post,
    writing,
    trouble,
    absence,
    missing,
    retry
  } = useThread(id, order);
  const { scroller, memory, layout, navigate } = useNav();
  const [spam, setSpam] = useState(false);
  const focused = useRef<HTMLDivElement>(null);
  const noKey = !secrets.use((s) => s.anthropicKey);
  const now = useNow(30 * SECOND);
  const young = !!post && now - post.createdAt < 5 * MINUTE;

  // Opens on the post itself, with what it answers a scroll above it.
  const above = ancestors.length;
  const placed = useRef(!!memory.read()?.top);
  const open = useCallback(() => {
    if (placed.current || !scroller || !focused.current || !above) return;
    if (scroller.scrollTop < 5) scroller.scrollTo({ top: focused.current.offsetTop - 53 });
  }, [above, scroller]);
  useLayoutEffect(open, [open]);
  // The frame around the page puts a new page to its top after this page has placed itself.
  useEffect(open, [open]);

  // Nobody stands here and nobody can come: the page says why, and offers nothing that would not work.
  const silent = !groups.length && (noKey || !!trouble || !brainAvailable('live'));
  const phone = layout === 'narrow';
  const sorting = (
    <XMenu
      label='Sort replies by'
      align={phone ? 'start' : 'end'}
      trigger={
        <button
          type='button'
          aria-label='Sort replies'
          className={cn(
            'flex items-center gap-1 text-[14px]',
            phone ? 'font-medium text-(--x-dim)' : 'h-8 rounded-full px-3 font-bold hover:bg-(--x-press)'
          )}
        >
          {!phone && <Icon name='sliders' size={18} />} {ORDERS[order]}
          {phone && <Icon name='chevronDown' size={13} />}
        </button>
      }
      items={(Object.keys(ORDERS) as ReplyOrder[]).map((value) => ({
        label: ORDERS[value],
        checked: value === order,
        onSelect: () => setOrder(value)
      }))}
    />
  );
  const author = useXAccount(post?.authorId);
  const header = (
    <PageHeader title='Post' centered={phone}>
      {phone ? post && author && <PostMenu post={post} author={author} /> : groups.length > 1 && sorting}
    </PageHeader>
  );
  if (!post)
    return (
      <>
        {header}
        {missing ? (
          <Empty title='Hmm...this post can’t be shown.'>{absence}</Empty>
        ) : absence ? (
          <Trouble text={absence} retry={retry} />
        ) : (
          <Loading />
        )}
      </>
    );

  return (
    <>
      {header}
      {ancestors.map((parent, i) => (
        <PostCard key={parent} id={parent} lineUp={i > 0} lineDown open showReplyingTo={i === 0} />
      ))}
      <div
        ref={focused}
        className='relative'
        style={{ minHeight: above && scroller ? scroller.clientHeight - 53 : undefined }}
      >
        <FocusedPost id={id} lineUp={above > 0} />
        {concealed.length > 0 && author && (
          <button
            type='button'
            className='flex w-full items-center gap-2 border-b border-(--x-line) px-4 py-3 text-[14px] text-(--x-dim) transition-colors hover:bg-(--x-hover)'
            onClick={() => navigate(to.hiddenReplies(author.handle, id))}
          >
            <Icon name='noViews' size={18} /> View hidden replies
          </button>
        )}
        {phone && (groups.length > 1 || post.metrics.quotes > 0) && (
          <div className='flex h-10 items-center justify-between border-b border-(--x-line) px-4'>
            {groups.length > 1 ? sorting : <span />}
            {post.metrics.quotes > 0 && author && (
              <button
                type='button'
                className='flex items-center gap-1 text-[14px] font-medium text-(--x-dim)'
                onClick={() => navigate(to.engagements(author.handle, id))}
              >
                View quotes <Icon name='chevron' size={13} />
              </button>
            )}
          </div>
        )}
        <ReplyBox key={id} post={post} />
        {waiting > 0 && (
          <button
            type='button'
            className='h-12 w-full border-b border-(--x-line) text-(--x-accent) transition-colors hover:bg-(--x-hover)'
            onClick={showNew}
          >
            Show {plural(waiting, 'new reply', 'new replies')}
          </button>
        )}
        {groups.length > 0 && <PostList groups={groups} />}
        {writing && !groups.length && (
          <p className='flex items-center justify-center gap-3 py-8 text-(--x-dim)' role='status'>
            <Spinner size={18} strokeWidth={4} variant='ring' color='var(--x-accent)' label='Loading' />{' '}
            Loading replies
          </p>
        )}
        {(more.left || more.busy || more.trouble) && !silent && !(writing && !groups.length) && (
          <MoreReplies {...more} what='replies' />
        )}
        {hidden.length > 0 &&
          (spam ? (
            hidden.map((reply) => <PostCard key={reply} id={reply} showReplyingTo={false} />)
          ) : (
            <button
              type='button'
              className='w-full border-b border-(--x-line) px-4 py-4 text-left text-(--x-accent) transition-colors hover:bg-(--x-hover)'
              onClick={() => setSpam(true)}
            >
              Show probable spam
            </button>
          ))}
        {!groups.length && !writing && (silent || !(more.left || more.busy)) && (
          <Quiet
            trouble={trouble}
            noKey={noKey}
            waiting={young}
            real={post.provenance === 'mirrored'}
            url={post.sourceUrl}
          />
        )}
        <Related post={post} />
        <div className={layout === 'narrow' ? 'h-24' : 'h-40'} />
      </div>
    </>
  );
}

/** The number under the post counts more people than stand here: the next of them, when somebody wants to read on. */
export function MoreReplies({
  busy,
  trouble,
  show,
  what
}: Omit<ThreadState['more'], 'left'> & { what: 'replies' | 'quotes' }): React.JSX.Element {
  if (busy)
    return (
      <p className='flex h-14 items-center justify-center border-b border-(--x-line)' role='status'>
        <Spinner size={20} strokeWidth={4} variant='ring' color='var(--x-accent)' label={`Loading ${what}`} />
      </p>
    );
  return (
    <div className='border-b border-(--x-line)'>
      {trouble && <p className='px-4 pt-4 text-(--x-dim)'>{trouble}</p>}
      <button
        type='button'
        className='w-full px-4 py-4 text-left text-(--x-accent) transition-colors hover:bg-(--x-hover)'
        onClick={show}
      >
        Show more {what}
      </button>
    </div>
  );
}

/** Why there are no replies here, said honestly. */
function Quiet({
  trouble,
  noKey,
  waiting,
  real,
  url
}: {
  trouble?: string;
  noKey: boolean;
  waiting: boolean;
  real: boolean;
  url?: string;
}): React.JSX.Element | null {
  if (noKey || trouble || !brainAvailable('react'))
    return (
      <div className='border-b border-(--x-line) px-4 py-6 text-center text-(--x-dim)'>
        <p>
          {noKey
            ? 'Replies are written by Claude. Connect it to bring this conversation to life.'
            : (trouble ?? 'Nobody can answer right now: today’s Claude budget is used up.')}
        </p>
        {(noKey || !brainAvailable('react')) && (
          <button
            type='button'
            className='mt-1 font-bold text-(--x-accent) hover:underline'
            onClick={() => openApp('settings', '/claude')}
          >
            Open settings
          </button>
        )}
      </div>
    );
  if (waiting || !real) return null;
  return url ? (
    <p className='border-b border-(--x-line) px-4 py-6 text-center text-(--x-dim)'>
      X shows the real replies only to people who are logged in there.{' '}
      <button type='button' className='text-(--x-accent) hover:underline' onClick={() => viewOriginal(url)}>
        View original on X
      </button>
    </p>
  ) : null;
}
