import { memo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Bookmark,
  Copy,
  EyeOff,
  Flag,
  Pencil,
  Pin,
  PinOff,
  Smile,
  Trash2,
  UserMinus,
  UserPlus,
  X
} from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { share, toast } from '@/os/api';
import { EmojiPicker } from '@/ui/emoji-picker';
import { count, plural } from '@/ui/format';
import { Media } from '@/ui/media';
import { Menu } from '@/ui/menu';
import { getActor } from '@/world/actors';
import {
  addComment,
  deletePost,
  editPost,
  hidePost,
  kindsOf,
  postById,
  publish,
  react,
  reactionsAt,
  reactTo,
  removeComment,
  repostsAt,
  savePost
} from '../../engine/feed';
import { isConnected, toggleFollow } from '../../engine/network';
import { leadsPage, pages, pinPost } from '../../engine/pages';
import { jobOf, linkedin, ME, PAGE } from '../../engine/state';
import { REACTIONS } from '../../engine/types';
import { Composer, SendTo } from './composer';
import { Icon, REACTION, ReactionIcon } from './icons';
import {
  Area,
  Button,
  Card,
  Face,
  Go,
  NameLine,
  Rich,
  RoundButton,
  Sheet,
  Small,
  useNav,
  useWho
} from './kit';
import type { Id } from '@/contracts/common';
import type { Comment, Post, Reaction } from '../../engine/types';

/** '5m', '3h', '2d', '4w', '3mo', '1yr': LinkedIn never shows dates. */
export function age(at: number, now: number): string {
  const minutes = Math.max(0, (now - at) / MINUTE);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${Math.floor(minutes)}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  const days = Math.floor(minutes / 1440);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}yr`;
}
export const since = (at: number, now: number): string =>
  now - at < MINUTE ? 'just now' : `${age(at, now)} ago`;

/** Everything about a post that its card shows. `full` on its own page. */
export const PostCard = memo(function PostCard({
  post,
  full
}: {
  post: Post;
  full?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(!!full);
  if (post.hidden)
    return (
      <Card className='flex items-center justify-between gap-3 px-4 py-3 text-[14px]'>
        <span className='text-(--li-soft)'>Post removed from your feed</span>
        <Button look='link' onClick={() => hidePost(post.id, false)}>
          Undo
        </Button>
      </Card>
    );
  return (
    <Card aria-label='Feed post'>
      <Head post={post} />
      <Body post={post} full={full} />
      <Attachments post={post} />
      <Social post={post} onComments={() => setOpen(true)} full={full} />
      {open && <Comments post={post} full={full} />}
    </Card>
  );
});

function Head({ post }: { post: Post }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const who = useWho(post.authorId);
  const { following, connected } = linkedin.use((s) => ({
    following: !!s.following[post.authorId],
    connected: !!s.connections[post.authorId]
  }));
  const [editing, setEditing] = useState<string>();
  const mine = post.authorId === ME || leadsPage(post.authorId);
  const pinned = pages.use((s) => s.byId[post.authorId]?.pinnedId === post.id);
  const url = `https://www.linkedin.com/feed/update/${post.id}`;
  const org = getActor(post.authorId)?.kind === 'org';
  return (
    <header className='flex items-start gap-2 px-4 pt-3'>
      <Go to={who.path} label={who.name}>
        <Face id={post.authorId} size={48} />
      </Go>
      <div className='min-w-0 flex-1'>
        <NameLine id={post.authorId} sim={post.provenance === 'simulated'} />
        <Small className='truncate'>{who.headline}</Small>
        <Small className='flex items-center gap-1'>
          {age(post.at, now)} · <Icon name='globe' size={16} />
          {pinned && (
            <span className='flex items-center gap-1'>
              · <Pin size={13} /> Pinned
            </span>
          )}
        </Small>
      </div>
      {!mine && !connected && (
        <button
          type='button'
          className='flex h-8 shrink-0 items-center gap-1 rounded px-2 text-[14px] font-semibold text-(--li-blue) hover:bg-(--li-blue-wash)'
          onClick={() => toggleFollow(post.authorId)}
        >
          {following ? 'Following' : '+ Follow'}
        </button>
      )}
      <Menu
        align='end'
        trigger={
          <RoundButton aria-label={`More options for the post by ${who.name}`} className='-mr-2 size-8'>
            <Dots />
          </RoundButton>
        }
        items={[
          {
            label: post.saved ? 'Unsave' : 'Save',
            icon: <Bookmark size={18} />,
            onSelect: () => savePost(post.id)
          },
          {
            label: 'Copy link to post',
            icon: <Copy size={18} />,
            onSelect: () =>
              void navigator.clipboard?.writeText(url).then(
                () => toast('Link copied to clipboard.'),
                () => toast('The link could not be copied.')
              )
          },
          {
            label: 'Share via…',
            icon: <Icon name='send' size={18} />,
            onSelect: () => void share({ title: who.name, url })
          },
          ...(mine
            ? ([
                ...(post.authorId === ME
                  ? []
                  : [
                      {
                        label: pinned ? 'Unpin from page' : 'Pin to top of page',
                        icon: pinned ? <PinOff size={18} /> : <Pin size={18} />,
                        onSelect: () => pinPost(post.authorId, pinned ? undefined : post.id)
                      }
                    ]),
                { label: 'Edit post', icon: <Pencil size={18} />, onSelect: () => setEditing(post.text) },
                {
                  label: 'Delete post',
                  icon: <Trash2 size={18} />,
                  danger: true,
                  onSelect: () => {
                    deletePost(post.id);
                    toast('Post deleted.');
                    navigate('/feed');
                  }
                }
              ] as const)
            : [
                { label: 'Not interested', icon: <EyeOff size={18} />, onSelect: () => hidePost(post.id) },
                {
                  label: following ? `Unfollow ${who.name}` : `Follow ${who.name}`,
                  icon: following ? <UserMinus size={18} /> : <UserPlus size={18} />,
                  onSelect: () => toggleFollow(post.authorId),
                  disabled: isConnected(post.authorId) && !org
                },
                {
                  label: 'Report post',
                  icon: <Flag size={18} />,
                  onSelect: () => {
                    hidePost(post.id);
                    toast('Thanks for reporting this post. You won’t see it again.');
                  }
                }
              ])
        ]}
      />
      <Sheet
        open={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title='Edit post'
        width='w-[552px]'
        footer={
          <Button
            disabled={!editing?.trim()}
            onClick={() => {
              editPost(post.id, editing ?? '');
              setEditing(undefined);
            }}
          >
            Save
          </Button>
        }
      >
        <Area
          label='Text'
          rows={9}
          max={3000}
          value={editing ?? ''}
          onChange={({ target }) => setEditing(target.value)}
        />
      </Sheet>
    </header>
  );
}
export const Dots = ({ size = 24 }: { size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} fill='currentColor' aria-hidden>
    <path d='M14 12a2 2 0 1 1-2-2 2 2 0 0 1 2 2ZM4 10a2 2 0 1 0 2 2 2 2 0 0 0-2-2Zm16 0a2 2 0 1 0 2 2 2 2 0 0 0-2-2Z' />
  </svg>
);

function Body({ post, full }: { post: Post; full?: boolean }): React.JSX.Element | null {
  const [all, setAll] = useState(!!full);
  if (!post.text) return null;
  // Three lines or about 210 signs, then "…more".
  const lines = post.text.split('\n');
  const long = post.text.length > 230 || lines.length > 4;
  const short = lines.slice(0, 4).join('\n').slice(0, 210).trimEnd();
  return (
    <p className='mt-2 px-4 text-[14px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap'>
      <Rich text={all || !long ? post.text : short} />
      {long && !all && (
        <button
          type='button'
          className='text-(--li-soft) hover:text-(--li-blue) hover:underline'
          onClick={() => setAll(true)}
        >
          {' '}
          …more
        </button>
      )}
    </p>
  );
}

function Attachments({ post, inside }: { post: Post; inside?: boolean }): React.JSX.Element | null {
  const { navigate } = useNav();
  const original = post.repostOfId ? postById(post.repostOfId) : undefined;
  const job = post.jobId ? jobOf(post.jobId) : undefined;
  const media = post.media ?? [];
  const pictures = media.filter(({ kind }) => kind !== 'file');
  return (
    <div className='mt-2'>
      {pictures.length > 0 && (
        <div className={cn('grid gap-0.5', pictures.length > 1 && 'grid-cols-2')}>
          {pictures.slice(0, 4).map((item, i) => (
            <Media
              key={item.id}
              item={item}
              controls
              className={cn(
                'w-full object-cover',
                pictures.length === 1 ? 'max-h-[560px]' : 'aspect-square',
                pictures.length === 3 && i === 0 && 'col-span-2 aspect-[2/1]'
              )}
            />
          ))}
        </div>
      )}
      {media
        .filter(({ kind }) => kind === 'file')
        .map((item) => (
          <div key={item.id} className='px-4 pb-1'>
            <Media item={item} className='w-full' />
          </div>
        ))}
      {post.article && (
        <Go to={post.article.url} className={cn('block bg-(--li-field)', inside && 'text-left')}>
          {post.article.imageUrl && (
            <img
              src={post.article.imageUrl}
              alt=''
              loading='lazy'
              className='aspect-[1.91] w-full object-cover'
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          )}
          <span className='block px-3 py-2'>
            <b className='line-clamp-2 text-[14px] leading-5 font-semibold'>{post.article.title}</b>
            <span className='text-[12px] text-(--li-soft)'>{post.article.site}</span>
          </span>
        </Go>
      )}
      {job && (
        <div className='mx-4 mb-1 flex items-center gap-3 rounded-lg border border-(--li-line) p-3'>
          <Face id={PAGE} size={48} />
          <div className='min-w-0 flex-1 text-[14px]'>
            <b className='block truncate font-semibold'>{job.title}</b>
            <span className='block truncate text-(--li-soft)'>
              {job.location || job.workplace} ({job.workplace})
            </span>
          </div>
          <Button look='line' onClick={() => navigate(`/jobs/view/${job.id}`)}>
            View job
          </Button>
        </div>
      )}
      {original && !original.deleted && (
        <div
          role='link'
          tabIndex={0}
          className='mx-4 mb-1 cursor-pointer overflow-hidden rounded-lg border border-(--li-line) pb-2 text-left'
          onClick={() => navigate(`/feed/update/${original.id}`)}
          onKeyDown={({ key }) => key === 'Enter' && navigate(`/feed/update/${original.id}`)}
        >
          <Mini post={original} />
          <Attachments post={original} inside />
        </div>
      )}
    </div>
  );
}
export function Mini({ post }: { post: Post }): React.JSX.Element {
  const now = useNow(MINUTE);
  const who = useWho(post.authorId);
  return (
    <>
      <div className='flex items-center gap-2 px-3 pt-3'>
        <Face id={post.authorId} size={32} />
        <div className='min-w-0'>
          <NameLine id={post.authorId} sim={post.provenance === 'simulated'} />
          <Small className='truncate'>
            {who.headline} · {age(post.at, now)}
          </Small>
        </div>
      </div>
      <p className='mt-2 line-clamp-4 px-3 text-[14px] leading-5 whitespace-pre-wrap'>{post.text}</p>
    </>
  );
}

function Social({
  post,
  onComments,
  full
}: {
  post: Post;
  onComments: () => void;
  full?: boolean;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const [reposting, setReposting] = useState(false);
  const [sending, setSending] = useState(false);
  const [people, setPeople] = useState(false);
  const base = reactionsAt(post, now);
  const total = base + (post.mine ? 1 : 0);
  const reposts = repostsAt(post, now);
  const known = post.reactedBy.map(({ actorId }) => getActor(actorId)?.name).find(Boolean);
  const label =
    known && total > 1
      ? `${known} and ${plural(total - 1, 'other')}`
      : post.mine && total === 1
        ? 'You'
        : known && total === 1
          ? known
          : count(total);
  const action =
    'flex h-11 flex-1 items-center justify-center gap-1 rounded text-[14px] font-semibold text-(--li-button) hover:bg-(--li-hover) @max-3xl:flex-col @max-3xl:gap-0 @max-3xl:text-[12px]';
  return (
    <>
      {(total > 0 || post.comments.length > 0 || reposts > 0) && (
        <div className='mx-4 flex min-h-8 items-center justify-between gap-2 border-b border-(--li-line) py-2 text-[12px] leading-4 text-(--li-soft)'>
          {total > 0 ? (
            <button
              type='button'
              className='flex min-w-0 items-center gap-1 hover:text-(--li-blue) hover:underline'
              onClick={() => setPeople(true)}
            >
              <span className='flex shrink-0'>
                {kindsOf(post, total).map((kind, i) => (
                  <span
                    key={kind}
                    className={cn('rounded-full ring-1 ring-(--li-card)', i > 0 && '-ml-1')}
                    style={{ zIndex: 3 - i }}
                  >
                    <ReactionIcon kind={kind} />
                  </span>
                ))}
              </span>
              <span className='truncate'>{label}</span>
            </button>
          ) : (
            <span />
          )}
          <span className='shrink-0'>
            {post.comments.length > 0 && (
              <button type='button' className='hover:text-(--li-blue) hover:underline' onClick={onComments}>
                {plural(post.comments.length, 'comment')}
              </button>
            )}
            {post.comments.length > 0 && reposts > 0 && ' · '}
            {reposts > 0 && plural(reposts, 'repost')}
          </span>
        </div>
      )}
      <div className='flex px-2 py-1'>
        <LikeButton mine={post.mine} className={action} onReact={(kind) => react(post.id, kind)} />
        <button
          type='button'
          className={action}
          onClick={() => {
            onComments();
            if (!full)
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>(`[data-comment="${post.id}"]`)?.focus()
              );
          }}
        >
          <Icon name='comment' size={20} /> Comment
        </button>
        <Menu
          align='center'
          trigger={
            <button type='button' className={action}>
              <Icon name='repost' size={20} /> Repost
            </button>
          }
          items={[
            {
              label: 'Repost with your thoughts',
              description: 'Create a new post with this one attached',
              icon: <Pencil size={18} />,
              onSelect: () => setReposting(true)
            },
            {
              label: 'Repost',
              description: 'Instantly bring this post to others’ feeds',
              icon: <Icon name='repost' size={18} />,
              onSelect: () => {
                publish({ text: '', repostOfId: post.repostOfId && !post.text ? post.repostOfId : post.id });
                toast('Repost successful.', { label: 'View feed', run: () => navigate('/feed') });
              }
            }
          ]}
        />
        <button type='button' className={action} onClick={() => setSending(true)}>
          <Icon name='send' size={20} /> Send
        </button>
      </div>
      <Composer
        open={reposting}
        onClose={() => setReposting(false)}
        repostOfId={post.repostOfId && !post.text ? post.repostOfId : post.id}
      />
      <SendTo
        open={sending}
        onClose={() => setSending(false)}
        text={`https://www.linkedin.com/feed/update/${post.id}`}
      />
      <Sheet open={people} onClose={() => setPeople(false)} title='Reactions' width='w-[552px]' small>
        <ul className='min-h-40'>
          {post.mine && <Reactor id={ME} kind={post.mine} />}
          {post.reactedBy.map(({ actorId, kind }) => (
            <Reactor key={actorId} id={actorId} kind={kind} />
          ))}
        </ul>
        {base > post.reactedBy.length && (
          <Small className='py-2'>
            and {plural(base - post.reactedBy.length, 'member')} outside your network
          </Small>
        )}
      </Sheet>
    </>
  );
}
function Reactor({ id, kind }: { id: Id; kind: Reaction }): React.JSX.Element {
  const { headline } = useWho(id);
  return (
    <li className='flex items-center gap-3 border-b border-(--li-line) py-3'>
      <span className='relative'>
        <Face id={id} size={48} />
        <span className='absolute -right-1 -bottom-1'>
          <ReactionIcon kind={kind} size={20} />
        </span>
      </span>
      <div className='min-w-0'>
        <NameLine id={id} />
        <Small className='truncate'>{headline}</Small>
      </div>
    </li>
  );
}

/** A tap likes; resting on it (or holding it down) offers all six. */
function LikeButton({
  mine,
  onReact,
  className
}: {
  mine?: Reaction;
  onReact: (kind: Reaction | undefined) => void;
  className: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const later = (value: boolean, ms: number): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      held.current = value;
      setOpen(value);
    }, ms);
  };
  return (
    <span
      className='relative flex flex-1'
      onPointerEnter={(e) => e.pointerType === 'mouse' && later(true, 500)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && later(false, 300)}
      onKeyDown={({ key }) => key === 'Escape' && setOpen(false)}
    >
      {open && (
        <span
          role='menu'
          aria-label='Reactions'
          className='absolute bottom-11 left-0 z-10 flex gap-1 rounded-full border border-(--li-line) bg-(--li-card) p-1.5 shadow-[0_4px_16px_rgb(0_0_0/.25)]'
        >
          {REACTIONS.map((kind) => (
            <button
              key={kind}
              type='button'
              role='menuitem'
              title={REACTION[kind].label}
              aria-label={REACTION[kind].label}
              className='origin-bottom transition-transform hover:scale-125 focus-visible:scale-125'
              onClick={() => {
                onReact(kind);
                setOpen(false);
              }}
            >
              <ReactionIcon kind={kind} size={36} />
            </button>
          ))}
        </span>
      )}
      <button
        type='button'
        aria-pressed={!!mine}
        className={className}
        style={
          mine
            ? { color: `color-mix(in srgb, ${REACTION[mine].ring} 60%, ${REACTION[mine].color})` }
            : undefined
        }
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType !== 'mouse') later(true, 450);
        }}
        onPointerUp={(e) => e.pointerType !== 'mouse' && !held.current && clearTimeout(timer.current)}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (held.current && open) return;
          clearTimeout(timer.current);
          onReact(mine ? undefined : 'like');
        }}
      >
        {mine && mine !== 'like' ? <ReactionIcon kind={mine} size={20} /> : <Icon name='like' size={20} />}
        {mine ? REACTION[mine].label : 'Like'}
      </button>
    </span>
  );
}

/* ------------------------------------------------------- comments ------------------------------------------------ */

function Comments({ post, full }: { post: Post; full?: boolean }): React.JSX.Element {
  const [replyTo, setReplyTo] = useState<Comment>();
  const [shown, setShown] = useState(full ? 100 : 2);
  const top = post.comments.filter((c) => !c.replyToId);
  return (
    <div className='space-y-3 px-4 pb-4'>
      <CommentBox post={post} />
      {top.slice(0, shown).map((c) => (
        <div key={c.id} className='space-y-2'>
          <CommentRow post={post} comment={c} onReply={() => setReplyTo(c)} />
          <div className='space-y-2 pl-10'>
            {post.comments
              .filter((r) => r.replyToId === c.id)
              .map((r) => (
                <CommentRow key={r.id} post={post} comment={r} small onReply={() => setReplyTo(c)} />
              ))}
            {replyTo?.id === c.id && (
              <CommentBox post={post} replyTo={c} onDone={() => setReplyTo(undefined)} />
            )}
          </div>
        </div>
      ))}
      {top.length > shown && (
        <button
          type='button'
          className='text-[14px] font-semibold text-(--li-button) hover:underline'
          onClick={() => setShown(shown + 10)}
        >
          Load more comments
        </button>
      )}
    </div>
  );
}

function CommentBox({
  post,
  replyTo,
  onDone
}: {
  post: Post;
  replyTo?: Comment;
  onDone?: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const to = useWho(replyTo?.authorId ?? ME).name;
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className='flex items-start gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        addComment(post.id, text, replyTo?.id);
        setText('');
        onDone?.();
      }}
    >
      <Face id={ME} size={replyTo ? 24 : 32} className='mt-1' />
      <div className='min-w-0 flex-1 rounded-[20px] px-4 py-1.5 shadow-[inset_0_0_0_1px_var(--li-rule)] focus-within:shadow-[inset_0_0_0_1px_var(--li-text)]'>
        <div className='flex items-end gap-1'>
          <textarea
            ref={box}
            data-comment={replyTo ? undefined : post.id}
            autoFocus={!!replyTo}
            rows={1}
            maxLength={1250}
            value={text}
            aria-label={replyTo ? `Reply to ${to}` : 'Add a comment'}
            placeholder={replyTo ? `Reply to ${to}` : 'Add a comment…'}
            className='field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-1 text-[14px] leading-5 outline-none placeholder:text-(--li-soft)'
            onChange={({ target }) => setText(target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey))
                event.currentTarget.form?.requestSubmit();
            }}
          />
          <EmojiPicker
            keepOpen
            trigger={
              <button
                type='button'
                aria-label='Emoji'
                className='grid size-7 place-items-center rounded-full text-(--li-soft) hover:bg-(--li-hover)'
              >
                <Smile size={20} />
              </button>
            }
            onPick={(emoji) => setText((t) => t + emoji)}
          />
          {onDone && (
            <button
              type='button'
              aria-label='Cancel reply'
              className='grid size-7 place-items-center rounded-full text-(--li-soft) hover:bg-(--li-hover)'
              onClick={onDone}
            >
              <X size={18} />
            </button>
          )}
        </div>
        {text.trim() && (
          <div className='flex justify-end pb-0.5'>
            <Button type='submit' className='h-6 px-3 text-[12px]'>
              {replyTo ? 'Reply' : 'Comment'}
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}

function CommentRow({
  post,
  comment,
  small,
  onReply
}: {
  post: Post;
  comment: Comment;
  small?: boolean;
  onReply: () => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const who = useWho(comment.authorId);
  const mine = comment.authorId === ME;
  return (
    <div className='flex gap-2'>
      <Go to={who.path} label={who.name}>
        <Face id={comment.authorId} size={small ? 24 : 32} />
      </Go>
      <div className='min-w-0 flex-1'>
        <div className='flex items-start gap-1'>
          <div className='min-w-0 flex-1'>
            <NameLine id={comment.authorId} sim={comment.provenance === 'simulated'} />
            <Small className='truncate'>
              {comment.authorId === post.authorId && (
                <b className='mr-1 rounded-[2px] bg-(--li-button) px-1 font-semibold text-(--li-card)'>
                  Author
                </b>
              )}
              {who.headline}
            </Small>
          </div>
          <Small>{age(comment.at, now)}</Small>
          {(mine || post.authorId === ME || leadsPage(post.authorId)) && (
            <Menu
              align='end'
              trigger={
                <button
                  type='button'
                  aria-label='Comment options'
                  className='grid size-5 place-items-center rounded-full text-(--li-soft) hover:bg-(--li-hover)'
                >
                  <Dots size={16} />
                </button>
              }
              items={[
                {
                  label: 'Delete',
                  icon: <Trash2 size={18} />,
                  danger: true,
                  onSelect: () => removeComment(post.id, comment.id)
                }
              ]}
            />
          )}
        </div>
        <p className='mt-1 text-[14px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap'>
          <Rich text={comment.text} />
        </p>
        <p className='mt-0.5 flex items-center gap-2 text-[12px] font-semibold text-(--li-soft)'>
          <button
            type='button'
            aria-pressed={!!comment.mine}
            className={cn('hover:underline', comment.mine && 'text-(--li-blue)')}
            onClick={() => reactTo(post.id, comment.id)}
          >
            Like
          </button>
          {comment.mine && (
            <span className='flex items-center gap-1 font-normal'>
              · <ReactionIcon kind='like' size={14} /> 1
            </span>
          )}
          <span className='font-normal'>|</span>
          <button type='button' className='hover:underline' onClick={onReply}>
            Reply
          </button>
        </p>
      </div>
    </div>
  );
}
