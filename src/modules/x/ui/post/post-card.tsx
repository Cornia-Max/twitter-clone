import { memo, useState } from 'react';
import cn from 'clsx';
import { fullDate, plural, RelativeTime, shortDate, timeOfDay } from '@/ui/format';
import {
  accountById,
  ancestorsOf,
  circleOf,
  mentionsIn,
  storedPost,
  useMyId,
  usePost,
  useXAccount
} from '../../engine';
import { cutText, dropLastLink, splitReplyNames } from '../core/entities';
import { GrokIcon, Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { internalPath, to } from '../core/routes';
import { NameBadges, XAvatar } from '../parts/avatar';
import { IconButton } from '../parts/button';
import { hasPayCards, PayCards } from '@/ui/pay';
import { HoverCard } from '../parts/hover-card';
import { XLink } from '../parts/link';
import { PostText } from '../parts/post-text';
import { ActionBar } from './action-bar';
import { ArticleCard, CommunityNote, LinkCard, Poll, PostNotice } from './attachments';
import { RollingCount } from './count';
import { MediaGrid } from './media-grid';
import { PostMenu } from './post-menu';
import { QuoteCard } from './quote-card';
import { useBusyPost } from './use-busy-post';
import type { Id } from '@/contracts/common';
import type { XAccount, XPost } from '../../engine';

export interface PostCardProps {
  id: Id;
  /** The thread line goes on to the post above / below. */
  lineUp?: boolean;
  lineDown?: boolean;
  pinned?: boolean;
  /** Names the person answered above the text; off where the parent is right there. */
  showReplyingTo?: boolean;
  /** Without the hairline below (inside a chain). */
  open?: boolean;
}

/** True when a click landed on something of its own or ended a text selection. */
function isOwnClick(event: React.MouseEvent): boolean {
  if ((event.target as Element).closest('a, button, input, textarea, video, [role=button], [role=menu]'))
    return true;
  return !!window.getSelection()?.toString();
}

/** Who is in the conversation above a reply. Of a real one that is not known: X itself puts all their names in front. */
const inTalk = (post: XPost): Set<string> | undefined =>
  post.provenance === 'mirrored'
    ? undefined
    : new Set(
        ancestorsOf(post).flatMap((above) =>
          [accountById(above.authorId)?.handle ?? '', ...mentionsIn(above.text)].map((name) =>
            name.toLowerCase()
          )
        )
      );

/** Words, pictures, cards, polls and quotes: everything between the name and the buttons. */
export function PostContent({
  post,
  author,
  full
}: {
  post: XPost;
  author: XAccount;
  full?: boolean;
}): React.JSX.Element {
  const me = useMyId();
  const [expanded, setExpanded] = useState(false);
  const card = post.card?.title && !post.media.length && !post.quoteId ? post.card : undefined;
  const body = post.replyToId ? splitReplyNames(post.text, inTalk(post)).rest : post.text;
  const writer = author.isPlayer ? undefined : (author.actorId ?? author.id);
  const payable = hasPayCards(body, writer);
  const text = dropLastLink(body, (url) =>
    post.quoteId ? !!internalPath(url) : !!card || payable
  ).trimEnd();
  const cut = full || expanded ? null : cutText(text);
  return (
    <>
      {text && (
        <div
          className={cn('whitespace-pre-wrap', full && 'text-[17px] leading-6')}
          lang='und'
          dir='auto'
          data-post-text
        >
          <PostText text={cut ?? text} />
          {cut !== null && (
            <>
              {/https?:\/\/\S+$/.test(cut) ? ' ' : '… '}
              <button
                type='button'
                className='text-(--x-accent) hover:underline'
                onClick={(event) => {
                  event.stopPropagation();
                  setExpanded(true);
                }}
              >
                Show more
              </button>
            </>
          )}
        </div>
      )}
      {post.media.length > 0 && (
        <MediaGrid media={post.media} link={{ handle: author.handle, id: post.id }} className='mt-3' />
      )}
      {post.poll && (
        <div className='mt-3'>
          <Poll post={post} mine={author.id === me} />
        </div>
      )}
      {post.article && (
        <div className='mt-3'>
          <ArticleCard article={post.article} path={`/${author.handle}/article/${post.id}`} />
        </div>
      )}
      {card && (
        <div className='mt-3'>
          <LinkCard card={card} />
        </div>
      )}
      {payable && <PayCards text={body} authorId={writer} at={post.createdAt} look='x' className='mt-3' />}
      {post.quoteId && (
        <div className='mt-3'>
          <QuoteCard id={post.quoteId} />
        </div>
      )}
      <PostNotice post={post} />
      {storedPost(post.id)?.paidBy && (
        <p className='mt-2 text-[13px] leading-4 text-(--x-dim)'>
          Paid partnership with {storedPost(post.id)?.paidBy}
        </p>
      )}
      {post.communityNote && (
        <div className='mt-3 empty:hidden'>
          <CommunityNote post={post} />
        </div>
      )}
    </>
  );
}

function ReplyingTo({ post }: { post: XPost }): React.JSX.Element | null {
  const parent = usePost(post.replyToId);
  const author = useXAccount(parent?.authorId);
  const { names } = splitReplyNames(post.text, inTalk(post));
  const all = [...new Set([author?.handle, ...names].filter((name): name is string => !!name))];
  const unique = all.filter((name, i) => all.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i);
  if (!unique.length) return null;
  const shown = unique.slice(0, 2);
  const rest = unique.length - shown.length;
  return (
    <p className='text-(--x-dim)'>
      Replying to{' '}
      {shown.map((name, i) => (
        <span key={name}>
          {i > 0 && (rest ? ' ' : ' and ')}
          <XLink path={to.profile(name)} className='text-(--x-accent) hover:underline'>
            @{name}
          </XLink>
        </span>
      ))}
      {rest > 0 && ` and ${plural(rest, 'other')}`}
    </p>
  );
}

export function ExplainButton({ post }: { post: XPost }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <IconButton
      label='Explain this post'
      tone='accent'
      className='-m-2 text-(--x-dim)! hover:text-(--x-accent)!'
      onClick={(event) => {
        event.stopPropagation();
        navigate(to.askGrok(post.id));
      }}
    >
      <GrokIcon size={17} />
    </IconButton>
  );
}

const Line = ({ className }: { className: string }): React.JSX.Element => (
  <span aria-hidden className={cn('w-0.5 bg-(--x-thread)', className)} />
);

function Absent({ id, lineUp, lineDown, open }: PostCardProps): React.JSX.Element {
  const unreachable = useBusyPost(id, false);
  return (
    <div className={cn('px-4', !open && 'border-b border-(--x-line)')}>
      {lineUp && <Line className='mx-[19px] block h-2' />}
      <div className='my-1.5 rounded-2xl border border-(--x-line) bg-(--x-card) px-3 py-3 text-(--x-dim)'>
        {unreachable ? (
          'This post is unavailable.'
        ) : (
          <span className='block h-4 w-2/5 animate-pulse rounded bg-(--x-field)' />
        )}
      </div>
      {lineDown && <Line className='mx-[19px] block h-2' />}
    </div>
  );
}

/** The community a post was written in, except on that community's own page. */
function useCommunityName(post: XPost | undefined): string | undefined {
  const { memory } = useNav();
  const id = post?.communityId;
  return id && !post.replyToId && !memory.key.includes(id) ? circleOf(id)?.name : undefined;
}
const CommunityName = ({ id, name }: { id?: Id; name: string }): React.JSX.Element => (
  <XLink
    path={`/i/communities/${id}`}
    className='mb-1 block h-4 truncate text-[13px] leading-4 font-bold text-(--x-dim) hover:underline'
  >
    {name}
  </XLink>
);

/** A post in a timeline, a thread or search results. */
export const PostCard = memo(function PostCard(props: PostCardProps): React.JSX.Element {
  const entry = usePost(props.id);
  const reposter = useXAccount(entry?.repostOfId ? entry.authorId : undefined);
  const original = usePost(entry?.repostOfId);
  const post = entry?.repostOfId ? original : entry;
  const author = useXAccount(post?.authorId);
  const me = useMyId();
  const { navigate } = useNav();
  const community = useCommunityName(post);
  const { lineUp, lineDown, pinned, showReplyingTo = true, open } = props;

  if (!post || !author) return <Absent {...props} id={entry?.repostOfId ?? props.id} />;
  if (post.status === 'deleted' || post.status === 'removed')
    return (
      <div className={cn('px-4 py-1.5', !open && 'border-b border-(--x-line)')}>
        <PostNotice post={post} handle={author.handle} />
        {lineDown && <Line className='mx-[19px] mt-1.5 block h-2' />}
      </div>
    );

  const go = (): void => navigate(to.post(author.handle, post.id));
  return (
    <article
      tabIndex={0}
      data-post={post.id}
      aria-label={`${author.name}: ${post.text.slice(0, 80)}`}
      className={cn(
        'relative cursor-pointer px-4 transition-colors duration-200 outline-none hover:bg-(--x-hover)',
        !open && 'border-b border-(--x-line)'
      )}
      onClick={(event) => !isOwnClick(event) && go()}
      onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && go()}
    >
      <div className='flex gap-2 pt-3'>
        <div className='flex w-10 shrink-0 flex-col items-center'>
          {lineUp && <Line className='-mt-3 mb-1 h-2 shrink-0' />}
          {(reposter || pinned || community) && (
            <span className='mb-1 flex h-4 w-full justify-end text-(--x-dim)'>
              <Icon name={reposter ? 'repostBold' : pinned ? 'pinFill' : 'people'} size={16} />
            </span>
          )}
          <HoverCard account={author}>
            <XAvatar account={author} />
          </HoverCard>
          {lineDown && <Line className='mt-1 min-h-3 flex-1' />}
        </div>
        <div className='min-w-0 flex-1 pb-3'>
          {reposter ? (
            <XLink
              path={to.profile(reposter.handle)}
              className='mb-1 flex h-4 items-center truncate text-[13px] leading-4 font-bold text-(--x-dim) hover:underline'
            >
              {reposter.id === me ? 'You' : reposter.name} reposted
            </XLink>
          ) : pinned ? (
            <p className='mb-1 h-4 text-[13px] leading-4 font-bold text-(--x-dim)'>Pinned</p>
          ) : (
            community && <CommunityName id={post.communityId} name={community} />
          )}
          <div className='flex items-start justify-between gap-3'>
            <div className='flex min-w-0 items-center gap-1'>
              <HoverCard account={author}>
                <XLink path={to.profile(author.handle)} className='truncate font-bold hover:underline'>
                  {author.name}
                </XLink>
              </HoverCard>
              <NameBadges account={author} provenance={post.provenance} />
              <XLink
                path={to.profile(author.handle)}
                tabIndex={-1}
                className='min-w-7 shrink-[9999] truncate text-(--x-dim)'
              >
                @{author.handle}
              </XLink>
              <span className='text-(--x-dim)'>·</span>
              <XLink
                path={to.post(author.handle, post.id)}
                className='shrink-0 text-(--x-dim) hover:underline'
              >
                <RelativeTime at={post.createdAt} />
              </XLink>
              {post.editedAt && (
                <span className='shrink-0 text-(--x-dim)' title={`Last edited ${fullDate(post.editedAt)}`}>
                  <Icon name='edit' size={14} />
                </span>
              )}
            </div>
            <div className='flex h-5 shrink-0 items-center gap-4'>
              <ExplainButton post={post} />
              <PostMenu post={post} author={author} />
            </div>
          </div>
          {post.replyToId && showReplyingTo && <ReplyingTo post={post} />}
          <PostContent post={post} author={author} />
          <ActionBar post={post} author={author} className='mt-3' />
        </div>
      </div>
    </article>
  );
});

/** The post a thread page is about: larger, with its exact time and every number spelled out. */
export function FocusedPost({ id, lineUp }: { id: Id; lineUp?: boolean }): React.JSX.Element | null {
  const post = usePost(id);
  const author = useXAccount(post?.authorId);
  const { navigate, layout } = useNav();
  const phone = layout === 'narrow';
  const community = useCommunityName(post);
  if (!post || !author) return null;
  if (post.status === 'deleted' || post.status === 'removed')
    return (
      <div className='border-b border-(--x-line) px-4 py-3'>
        <PostNotice post={post} handle={author.handle} />
      </div>
    );
  const { metrics } = post;
  return (
    <article
      className='px-4 outline-none'
      tabIndex={-1}
      data-post={id}
      data-focused
      aria-label={`${author.name}: ${post.text.slice(0, 80)}`}
    >
      {lineUp && <Line className='mx-[19px] block h-2' />}
      {community && (
        <div className='flex gap-2 pt-3 text-(--x-dim)'>
          <Icon name='people' size={16} className='ml-6 shrink-0' />
          <CommunityName id={post.communityId} name={community} />
        </div>
      )}
      <div className={cn('flex items-center gap-2', lineUp ? 'pt-1' : 'pt-3')}>
        <HoverCard account={author}>
          <XAvatar account={author} />
        </HoverCard>
        <div className='min-w-0 flex-1'>
          <XLink path={to.profile(author.handle)} className='flex min-w-0 items-center gap-0.5 font-bold'>
            <span className='truncate hover:underline'>{author.name}</span>
            <NameBadges account={author} provenance={post.provenance} />
          </XLink>
          <XLink path={to.profile(author.handle)} className='block truncate text-(--x-dim)'>
            @{author.handle}
            {phone && (
              <>
                {' '}
                · <RelativeTime at={post.createdAt} />
              </>
            )}
          </XLink>
        </div>
        <div className='flex shrink-0 items-center gap-4'>
          <ExplainButton post={post} />
          {!phone && <PostMenu post={post} author={author} />}
        </div>
      </div>
      <div className='pt-3'>
        {post.replyToId && !lineUp && <ReplyingTo post={post} />}
        <PostContent post={post} author={author} full />
      </div>
      <p className='my-4 flex flex-wrap items-center gap-1 text-(--x-dim)'>
        <span title={fullDate(post.createdAt)} className='whitespace-nowrap'>
          {timeOfDay(post.createdAt)} · {shortDate(post.createdAt, 0)}
        </span>
        {post.editedAt && <span>· Edited</span>}
        {metrics.views > 0 && (
          <span className='whitespace-nowrap'>
            · <RollingCount value={metrics.views} className='font-bold text-(--x-text)' />{' '}
            {metrics.views === 1 ? 'View' : 'Views'}
          </span>
        )}
      </p>
      {!phone && metrics.quotes > 0 && (
        <button
          type='button'
          className='-mt-2 mb-3 text-(--x-dim) hover:underline'
          onClick={() => navigate(to.engagements(author.handle, id))}
        >
          <b className='text-(--x-text)'>
            <RollingCount value={metrics.quotes} />
          </b>{' '}
          {metrics.quotes === 1 ? 'Quote' : 'Quotes'}
        </button>
      )}
      <ActionBar
        post={post}
        author={author}
        large
        className={phone ? 'h-9' : 'h-12 border-y border-(--x-line) px-1'}
      />
    </article>
  );
}
