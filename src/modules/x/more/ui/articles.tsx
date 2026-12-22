import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { fullDate, RelativeTime } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { Markdown } from '@/ui/markdown';
import { useMediaUrl } from '@/ui/media';
import { useArticle, useMe, useXAccount } from '../../engine';
import {
  ActionBar,
  Empty,
  FollowButton,
  Icon,
  IconButton,
  Loading,
  NameBadges,
  PageHeader,
  to,
  useActions,
  useNav,
  XAvatar,
  Trouble,
  XButton
} from '../../ui';
import {
  articleDrafts,
  discardArticle,
  newArticle,
  publishArticle,
  readingMinutes,
  useArticleDrafts,
  wordsIn,
  writeArticle
} from '../engine/articles';
import { isCreatorPlan, useMembership } from '../engine/premium';
import type { MoreScreenProps } from '../../ui';

/** /compose/articles: drafts, and the button to start one. */
export default function Articles(): React.JSX.Element {
  const { navigate } = useNav();
  const { confirm } = useActions();
  const drafts = useArticleDrafts();
  const membership = useMembership();
  const me = useMe();
  const start = (): void => {
    const id = newArticle();
    if (id) navigate(`/compose/articles/${id}`);
  };
  if (!isCreatorPlan(membership?.plan))
    return (
      <>
        <PageHeader title='Articles' subtitle={me && `@${me.handle}`} />
        <Empty
          title='Write longer, richer stories'
          action={{ label: 'Upgrade to Premium', run: () => navigate(to.premium) }}
        >
          Articles have a title, a cover, headings, lists and links. They are part of Premium and Premium+.
        </Empty>
      </>
    );
  return (
    <>
      <PageHeader title='Articles' subtitle={me && `@${me.handle}`}>
        <XButton size='sm' onClick={start}>
          Write
        </XButton>
      </PageHeader>
      {drafts.map((draft) => (
        <div key={draft.id} className='flex items-center border-b border-(--x-line) hover:bg-(--x-hover)'>
          <button
            type='button'
            className='min-w-0 flex-1 px-4 py-3 text-left'
            onClick={() => navigate(`/compose/articles/${draft.id}`)}
          >
            <b className='block truncate text-[17px]'>{draft.title || 'Untitled'}</b>
            <span className='line-clamp-2 text-(--x-dim)'>
              {draft.body.replace(/[#*_>`]/g, '') || 'No text yet'}
            </span>
            <span className='text-[13px] text-(--x-dim)'>
              Draft · saved <RelativeTime at={draft.savedAt} />
            </span>
          </button>
          <IconButton
            label='Delete draft'
            className='mr-3'
            onClick={() =>
              confirm({
                title: 'Delete this draft?',
                text: 'This can’t be undone.',
                confirm: 'Delete',
                danger: true,
                run: () => discardArticle(draft.id)
              })
            }
          >
            <Icon name='trash' size={18} />
          </IconButton>
        </div>
      ))}
      {!drafts.length && (
        <Empty title='No drafts' action={{ label: 'Write an article', run: start }}>
          Published articles are on your profile, like any other post.
        </Empty>
      )}
    </>
  );
}

const TOOLS: [label: string, text: string, before: string, after: string][] = [
  ['Heading', 'H', '\n## ', '\n'],
  ['Bold', 'B', '**', '**'],
  ['Italic', 'I', '_', '_'],
  ['Quote', '”', '\n> ', '\n'],
  ['List', '•', '\n- ', '\n']
];

/** The editor: cover, title and text, saved while typing. */
export function ArticleEditor({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate, close } = useNav();
  const { attempt, toast } = useActions();
  const id = path.split('/')[3]?.split('?')[0] ?? '';
  const draft = articleDrafts.use((s) => ({ d: s.items[id] })).d;
  const cover = useMediaUrl(draft?.coverUrl);
  const me = useMe();
  const [preview, setPreview] = useState(false);
  if (!draft)
    return (
      <>
        <PageHeader title='Articles' />
        <Empty
          title='This draft doesn’t exist any more'
          action={{ label: 'Your drafts', run: () => navigate('/compose/articles', { replace: true }) }}
        />
      </>
    );
  const wrap = (before: string, after: string): void => {
    const field = document.getElementById(`article-${id}`) as HTMLTextAreaElement | null;
    if (!field) return;
    const { selectionStart: from, selectionEnd: to_, value } = field;
    writeArticle(id, {
      body: value.slice(0, from) + before + value.slice(from, to_) + after + value.slice(to_)
    });
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(from + before.length, to_ + before.length);
    });
  };
  const publish = (): void => {
    attempt(() => {
      const post = publishArticle(id);
      toast('Your article is live.');
      navigate(`/${me?.handle}/article/${post.id}`, { replace: true });
    });
  };
  return (
    <div className='flex min-h-full flex-col'>
      <header className='sticky top-0 z-20 flex h-[53px] items-center gap-2 border-b border-(--x-line) bg-(--x-glass) px-2 backdrop-blur-md'>
        <IconButton label='Back' onClick={close}>
          <Icon name='back' />
        </IconButton>
        <span className='flex-1 text-[13px] text-(--x-dim)'>
          Saved · {wordsIn(draft.body).toLocaleString('en-US')} words
        </span>
        <XButton size='sm' look='outline' onClick={() => setPreview(!preview)}>
          {preview ? 'Edit' : 'Preview'}
        </XButton>
        <XButton
          size='sm'
          look='accent'
          disabled={!draft.title.trim() || !draft.body.trim()}
          onClick={publish}
        >
          Publish
        </XButton>
      </header>
      {!preview && (
        <div className='sticky top-[53px] z-10 flex items-center gap-1 border-b border-(--x-line) bg-(--x-bg) px-3 py-1'>
          {TOOLS.map(([label, text, before, after]) => (
            <button
              key={label}
              type='button'
              aria-label={label}
              title={label}
              onClick={() => wrap(before, after)}
              className={cn(
                'grid size-9 place-items-center rounded-full font-bold hover:bg-(--x-press)',
                label === 'Italic' && 'italic',
                label === 'Quote' && 'text-xl'
              )}
            >
              {text}
            </button>
          ))}
          <IconButton
            label='Add a picture'
            onClick={() =>
              void pickFile({ accept: 'image/*', title: 'Choose a picture' }).then(
                (file) => file && wrap(`\n![${file.name}](${file.url})\n`, '')
              )
            }
          >
            <Icon name='image' />
          </IconButton>
        </div>
      )}
      {cover ? (
        <div className='relative'>
          <img src={cover} alt='' className='aspect-[5/2] w-full object-cover' />
          {!preview && (
            <IconButton
              label='Remove cover'
              tone='dark'
              className='absolute top-2 right-2'
              onClick={() => writeArticle(id, { coverUrl: undefined })}
            >
              <Icon name='close' size={18} />
            </IconButton>
          )}
        </div>
      ) : (
        !preview && (
          <button
            type='button'
            className='grid aspect-[5/2] w-full place-items-center bg-(--x-card) text-(--x-dim) hover:bg-(--x-field)'
            onClick={() =>
              void pickFile({ accept: 'image/*', title: 'Choose a cover' }).then(
                (file) => file && writeArticle(id, { coverUrl: file.url })
              )
            }
          >
            <span className='flex flex-col items-center gap-2'>
              <Icon name='image' size={28} /> Add a cover (5:2 works best)
            </span>
          </button>
        )
      )}
      {preview ? (
        <div className='px-5 py-6'>
          <h1 className='text-[31px] leading-9 font-extrabold'>{draft.title || 'Untitled'}</h1>
          <Markdown text={draft.body} className='mt-5 text-[17px] leading-7' />
        </div>
      ) : (
        <div className='flex flex-1 flex-col px-5 py-5'>
          <textarea
            rows={1}
            value={draft.title}
            onChange={(event) =>
              writeArticle(id, { title: event.target.value.replace(/\n/g, ' ').slice(0, 100) })
            }
            placeholder='Add a title'
            aria-label='Title'
            className='field-sizing-content w-full shrink-0 resize-none bg-transparent text-[31px] leading-10 font-extrabold outline-none placeholder:text-(--x-dim)'
          />
          <textarea
            id={`article-${id}`}
            value={draft.body}
            onChange={(event) => writeArticle(id, { body: event.target.value.slice(0, 100_000) })}
            placeholder='Start writing'
            aria-label='Text'
            className='field-sizing-content mt-4 min-h-[320px] w-full shrink-0 resize-none bg-transparent text-[17px] leading-7 outline-none placeholder:text-(--x-dim)'
          />
        </div>
      )}
    </div>
  );
}

/** An article opened to read. */
export function ArticlePage({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate } = useNav();
  const [, handle, , id] = path.split('?')[0].split('/');
  const { post, trouble, more } = useArticle(id);
  const author = useXAccount(post?.authorId);
  const cover = useMediaUrl(post?.article?.coverUrl);
  useNow(60_000);
  if (!post?.article || !author || post.status === 'deleted' || post.status === 'removed')
    return (
      <>
        <PageHeader title='Article' />
        <Empty
          title='This article isn’t available'
          action={{ label: `See @${handle}`, run: () => navigate(to.profile(handle)) }}
        >
          It may have been deleted by its author or removed by X.
        </Empty>
      </>
    );
  const { article } = post;
  return (
    <article>
      <PageHeader title='Article' />
      {cover && (
        <img src={cover} alt='' className='aspect-[5/2] w-full object-cover' referrerPolicy='no-referrer' />
      )}
      <div className='px-5 py-5'>
        <h1 className='text-[31px] leading-9 font-extrabold text-balance'>{article.title}</h1>
        <div className='mt-4 flex items-center gap-3'>
          <XAvatar account={author} />
          <button
            type='button'
            className='min-w-0 flex-1 text-left'
            onClick={() => navigate(to.profile(author.handle))}
          >
            <span className='flex items-center gap-0.5 font-bold'>
              <span className='truncate'>{author.name}</span>{' '}
              <NameBadges account={author} provenance={post.provenance} />
            </span>
            <span className='block text-[13px] text-(--x-dim)'>
              {fullDate(post.createdAt)}
              {!article.partial && ` · ${readingMinutes(article.body)} min read`}
            </span>
          </button>
          {!author.isPlayer && <FollowButton account={author} />}
        </div>
        <Markdown text={article.body} className='mt-6 text-[17px] leading-7' />
        {article.partial && (trouble ? <Trouble text={trouble} retry={more} /> : <Loading />)}
      </div>
      <div className='border-y border-(--x-line) px-4 py-2'>
        <ActionBar post={post} author={author} large />
      </div>
      <button
        type='button'
        className='w-full py-4 text-center text-(--x-accent) hover:bg-(--x-hover)'
        onClick={() => navigate(to.post(author.handle, id))}
      >
        See the post and its replies
      </button>
    </article>
  );
}
