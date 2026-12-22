import { useState } from 'react';
import cn from 'clsx';
import { openUrl, share } from '@/os/api';
import { getActor } from '@/world/actors';
import { personaAvatar } from '@/world/personas';
import { usePlayer } from '@/world/player';
import { Avatar } from '@/ui/avatar';
import { compact, fullDate, RelativeTime, shortDate } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { comment } from '../../press/comments';
import { changeArticle } from '../../press/state';
import { copyLink } from '../browser/actions';
import { StoryPicture } from '../browser/story-card';
import { Icon } from '../icon';
import type { Article, Comment } from '../../press/state';

export interface ArticleLook {
  colour: string;
  ink: string;
  soft: string;
  line: string;
  /** Tailwind classes. */
  title: string;
  dek: string;
  text: string;
  buttons: string;
}

function Remark({
  item,
  article,
  look,
  depth = 0
}: {
  item: Comment;
  article: Article;
  look: ArticleLook;
  depth?: number;
}): React.JSX.Element {
  const [answering, setAnswering] = useState(false);
  const [liked, setLiked] = useState(false);
  const player = usePlayer();
  const answers = article.comments.filter(({ replyTo }) => replyTo === item.id).sort((a, b) => a.at - b.at);
  return (
    <li className='py-4' style={{ borderTop: depth ? undefined : `1px solid ${look.line}` }}>
      <div className='flex items-center gap-2.5'>
        <Avatar
          src={item.seed ? personaAvatar(item.seed) : player?.avatarUrl}
          name={item.name}
          size={depth ? 24 : 30}
        />
        <span className='text-sm font-semibold'>{item.name}</span>
        <span className='text-[13px]' style={{ color: look.soft }}>
          <RelativeTime at={item.at} />
        </span>
      </div>
      <p className='mt-2 text-[15px] leading-[1.5] break-words whitespace-pre-wrap'>{item.text}</p>
      <div className='mt-1.5 flex gap-4 text-[13px] font-medium' style={{ color: look.soft }}>
        <button
          aria-pressed={liked}
          className='flex min-h-8 items-center gap-1.5'
          style={{ color: liked ? look.colour : undefined }}
          onClick={() => {
            changeArticle(article.id, (a) => {
              const one = a.comments.find(({ id }) => id === item.id);
              if (one) one.likes += liked ? -1 : 1;
            });
            setLiked(!liked);
          }}
        >
          <Icon name={liked ? 'thumb_up_fill' : 'thumb_up'} size={16} />
          {item.likes > 0 ? compact(item.likes) : 'Like'}
        </button>
        <button className='min-h-8' onClick={() => setAnswering(!answering)}>
          Reply
        </button>
      </div>
      {answering && (
        <Write article={article} look={look} replyTo={item.id} onDone={() => setAnswering(false)} />
      )}
      {answers.length > 0 && (
        <ul
          className={cn(depth < 3 && 'mt-1 ml-3.5 pl-4')}
          style={depth < 3 ? { borderLeft: `2px solid ${look.line}` } : undefined}
        >
          {answers.map((one) => (
            <Remark key={one.id} item={one} article={article} look={look} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Write({
  article,
  look,
  replyTo,
  onDone
}: {
  article: Article;
  look: ArticleLook;
  replyTo?: string;
  onDone?: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <form
      className='mt-3 mb-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        comment(article.id, text, replyTo);
        setText('');
        onDone?.();
      }}
    >
      <textarea
        aria-label={replyTo ? 'Your reply' : 'Your comment'}
        value={text}
        autoFocus={!!replyTo}
        maxLength={2000}
        rows={replyTo ? 2 : 3}
        onChange={(event) => setText(event.target.value)}
        placeholder={replyTo ? 'Write a reply' : 'Join the discussion'}
        className={cn(
          'block w-full resize-y border bg-transparent p-3 text-[15px] outline-none',
          look.buttons
        )}
        style={{ borderColor: look.line }}
      />
      <button
        disabled={!text.trim()}
        className={cn('mt-2 h-9 px-4 text-sm font-semibold text-white disabled:opacity-40', look.buttons)}
        style={{ background: look.colour }}
      >
        {replyTo ? 'Reply' : 'Post comment'}
      </button>
    </form>
  );
}

export function Comments({ article, look }: { article: Article; look: ArticleLook }): React.JSX.Element {
  const [newest, setNewest] = useState(false);
  const first = article.comments
    .filter(({ replyTo }) => !replyTo)
    .sort((a, b) => (newest ? b.at - a.at : b.likes - a.likes || a.at - b.at));
  return (
    <section aria-label='Comments' className='mt-12'>
      <div className='flex items-baseline justify-between'>
        <h2 className='text-xl font-bold'>
          {article.comments.length
            ? `${article.comments.length} ${article.comments.length === 1 ? 'comment' : 'comments'}`
            : 'Comments'}
        </h2>
        {first.length > 1 && (
          <button
            className='min-h-9 text-sm font-medium'
            style={{ color: look.colour }}
            onClick={() => setNewest(!newest)}
          >
            {newest ? 'Newest first' : 'Most liked first'}
          </button>
        )}
      </div>
      <Write article={article} look={look} />
      {first.length ? (
        <ul>
          {first.map((item) => (
            <Remark key={item.id} item={item} article={article} look={look} />
          ))}
        </ul>
      ) : (
        <p className='py-4 text-[15px]' style={{ color: look.soft }}>
          Nobody has said anything yet.
        </p>
      )}
    </section>
  );
}

/** Title, author, picture, text, corrections, comments: what every article has, in the look of the paper it is in. */
export function ArticleBody({
  article,
  look,
  kicker,
  onAuthor
}: {
  article: Article;
  look: ArticleLook;
  kicker?: React.ReactNode;
  onAuthor?: (id: string) => void;
}): React.JSX.Element {
  const author = article.authorId ? getActor(article.authorId) : undefined;
  return (
    <article
      data-page-title={`${article.title} | ${article.outlet}`}
      className='mx-auto w-full max-w-[680px] px-5 pt-8 pb-16'
    >
      {kicker}
      <h1 className={cn('text-balance', look.title)}>{article.title}</h1>
      {article.dek && (
        <p className={look.dek} style={{ color: look.soft }}>
          {article.dek}
        </p>
      )}
      <div className='mt-5 flex items-center gap-3 border-y py-3' style={{ borderColor: look.line }}>
        <Avatar
          src={author?.avatarUrl ?? getActor(article.outletId ?? '')?.avatarUrl}
          name={author?.name ?? article.outlet}
          size={38}
          square={!author}
        />
        <div className='min-w-0 flex-1 text-sm'>
          <p className='flex items-center gap-1.5 font-semibold'>
            {author && onAuthor ? (
              <button className='hover:underline' onClick={() => onAuthor(author.id)}>
                {author.name}
              </button>
            ) : (
              (author?.name ?? article.outlet)
            )}
            <SimMark provenance={article.provenance} />
          </p>
          <p style={{ color: look.soft }}>{fullDate(article.publishedAt)}</p>
        </div>
        <button
          aria-label='Copy link'
          className='grid size-10 place-items-center'
          onClick={() => void copyLink(article.url)}
        >
          <Icon name='link' size={20} />
        </button>
        <button
          aria-label='Share'
          className='grid size-10 place-items-center'
          onClick={() => void share({ url: article.url, title: article.title, text: article.title })}
        >
          <Icon name='share' size={20} />
        </button>
      </div>
      {article.corrections?.map(({ at, text }) => (
        <p
          key={at}
          className='mt-5 border-l-4 py-1 pl-4 text-[15px] leading-[1.5]'
          style={{ borderColor: look.colour }}
        >
          <strong>Correction, {shortDate(at)}:</strong> {text}
        </p>
      ))}
      <StoryPicture url={article.heroUrl} className='mt-6 max-h-[420px] w-full' />
      <Markdown text={article.body} className={cn('mt-6', look.text)} />
      {article.updates?.map(({ at, text }) => (
        <section key={at} className='mt-6 border-t pt-4' style={{ borderColor: look.line }}>
          <h2 className='text-sm font-bold uppercase' style={{ color: look.colour }}>
            Update, {fullDate(at)}
          </h2>
          <Markdown text={text} className={cn('mt-2', look.text)} />
        </section>
      ))}
      {article.tags.length > 0 && (
        <p className='mt-8 flex flex-wrap gap-2 text-[13px]'>
          {article.tags.map((tag) => (
            <span
              key={tag}
              className={cn('border px-2.5 py-1', look.buttons)}
              style={{ borderColor: look.line, color: look.soft }}
            >
              {tag}
            </span>
          ))}
        </p>
      )}
      {article.provenance === 'fictional' && author?.handles.email && (
        <p className='mt-6 text-sm' style={{ color: look.soft }}>
          Something wrong, or something to add? Write to{' '}
          <button
            className='underline'
            onClick={() => {
              openUrl(`mailto:${author.handles.email}`);
            }}
          >
            {author.handles.email}
          </button>
        </p>
      )}
      <Comments article={article} look={look} />
    </article>
  );
}
