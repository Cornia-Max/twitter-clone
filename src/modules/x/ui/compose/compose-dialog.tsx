import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { editPost, storedPost, useDrafts, usePost, usePostingBlock, useXAccount, XError } from '../../engine';
import { useActions } from '../core/act';
import { splitReplyNames } from '../core/entities';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { XAvatar, NameBadges } from '../parts/avatar';
import { XButton, IconButton } from '../parts/button';
import { ConfirmDialog, XDialog } from '../parts/dialog';
import { PostText } from '../parts/post-text';
import { Icon } from '../core/icons';
import { RelativeTime } from '@/ui/format';
import { ComposerForm } from './composer';
import { fromUrls } from './files';
import { useComposer } from './model';
import { useSend } from './sent';
import { TextField } from './text-field';
import type { Id } from '@/contracts/common';
import type { Route } from '../core/routes';
import type { Composer } from './model';

/** The post being answered, above the reply. */
function Parent({ id }: { id: Id }): React.JSX.Element | null {
  const post = usePost(id);
  const author = useXAccount(post?.authorId);
  if (!post || !author) return null;
  return (
    <div className='flex gap-2 px-4'>
      <div className='flex w-10 shrink-0 flex-col items-center'>
        <XAvatar account={author} />
        <span className='my-1 w-0.5 flex-1 bg-(--x-thread)' />
      </div>
      <div className='min-w-0 flex-1 pb-4'>
        <p className='flex items-center gap-1'>
          <span className='truncate font-bold'>{author.name}</span>
          <NameBadges account={author} provenance={post.provenance} />
          <span className='truncate text-(--x-dim)'>@{author.handle}</span>
          <span className='shrink-0 text-(--x-dim)'>
            · <RelativeTime at={post.createdAt} />
          </span>
        </p>
        <p className='line-clamp-8 whitespace-pre-wrap'>
          <PostText text={splitReplyNames(post.text).rest} />
        </p>
        {post.media.length > 0 && <p className='mt-1 text-(--x-dim)'>{post.media.length} attached</p>}
        <p className='mt-3 text-(--x-dim)'>
          Replying to <span className='text-(--x-accent)'>@{author.handle}</span>
        </p>
      </div>
    </div>
  );
}

function Shell({
  label,
  onClose,
  actions,
  children
}: {
  label: string;
  onClose: () => void;
  actions: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <XDialog
      open
      onClose={onClose}
      label={label}
      className='flex max-h-[90cqh] flex-col'
      backdropClassName='@max-[640px]:p-0'
    >
      <header className='flex h-[53px] shrink-0 items-center justify-between px-2'>
        <IconButton label='Close' onClick={onClose} className='ml-1'>
          <Icon name='close' />
        </IconButton>
        <div className='flex items-center gap-2 pr-2'>{actions}</div>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>{children}</div>
    </XDialog>
  );
}

function EditDialog({ id }: { id: Id }): React.JSX.Element {
  const { close } = useNav();
  const { attempt, toast } = useActions();
  const post = storedPost(id);
  const author = useXAccount(post?.authorId);
  const [text, setText] = useState(post?.text ?? '');
  return (
    <Shell
      label='Edit post'
      onClose={close}
      actions={
        <XButton
          disabled={!text.trim() || text.trim() === post?.text}
          onClick={() => {
            const saved = attempt(() => {
              const result = editPost(id, text);
              if (!result.ok) throw new XError(result.message);
            });
            if (!saved) return;
            toast('Your post was updated.');
            close();
          }}
        >
          Update
        </XButton>
      }
    >
      <div className='flex gap-2 px-4 pb-6'>
        {author && <XAvatar account={author} />}
        <TextField
          value={text}
          onChange={setText}
          placeholder='What’s happening?'
          minRows={4}
          autoFocus
          className='min-w-0 flex-1 py-2 text-xl leading-6'
        />
      </div>
    </Shell>
  );
}

function NewDialog({
  route,
  composer
}: {
  route: Extract<Route, { screen: 'compose' }>;
  composer: Composer;
}): React.JSX.Element {
  const { close, layout, navigate } = useNav();
  const { toast } = useActions();
  const { drafts, scheduled } = useDrafts();
  const [asking, setAsking] = useState(false);
  const { label, send } = useSend(composer, close);
  const { addMedia } = composer;
  const wanted = useRef(route.media);

  useEffect(() => {
    const urls = wanted.current;
    wanted.current = [];
    if (urls.length)
      void fromUrls(urls).then(({ media, refused }) => {
        if (refused || media.length < urls.length)
          toast(refused ?? 'Some of your media could not be loaded.');
        addMedia(0, media);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leave = (): void => {
    if (composer.dirty) setAsking(true);
    else close();
  };
  return (
    <>
      <Shell
        label={route.replyTo ? 'Reply' : 'New post'}
        onClose={leave}
        actions={
          <>
            {!route.replyTo && !composer.dirty && drafts.length + scheduled.length > 0 && (
              <XButton
                look='text'
                size='sm'
                className='font-bold!'
                onClick={() => navigate(to.drafts, { replace: true })}
              >
                Drafts
              </XButton>
            )}
            {layout === 'narrow' && (
              <XButton look='accent' size='sm' disabled={!composer.ready} onClick={send} data-act='send'>
                {label}
              </XButton>
            )}
          </>
        }
      >
        <div className={cn('flex min-h-full flex-col justify-between', layout === 'narrow' ? 'h-full' : '')}>
          <div className='flex-1'>
            {composer.replyTo && <Parent id={composer.replyTo} />}
            <ComposerForm composer={composer} variant='full' onSent={close} />
          </div>
        </div>
      </Shell>
      <ConfirmDialog
        open={asking}
        title='Save post?'
        text='You can save this to send later from your drafts.'
        confirm='Save'
        cancel='Discard'
        onConfirm={() => {
          composer.keep();
          toast({ text: 'Your draft was saved', action: { label: 'View', run: () => navigate(to.drafts) } });
          setAsking(false);
          close();
        }}
        onCancel={() => {
          setAsking(false);
          close();
        }}
        onDismiss={() => setAsking(false)}
      />
    </>
  );
}

/** `/compose/post`: a new post, a reply, a quote, a draft or an edit. */
export function ComposeDialog({
  route
}: {
  route: Extract<Route, { screen: 'compose' }>;
}): React.JSX.Element {
  const { close } = useNav();
  const block = usePostingBlock();
  const { drafts, scheduled } = useDrafts();
  const draft = [...drafts, ...scheduled].find(({ id }) => id === route.draft);
  const text = [route.text, route.url].filter(Boolean).join(route.text?.includes('\n') ? '\n' : ' ');
  const composer = useComposer({ replyTo: route.replyTo, quote: route.quote, draft, text });
  if (route.edit) return <EditDialog id={route.edit} />;
  if (block)
    return (
      <ConfirmDialog
        open
        title={block.permanent ? 'Your account is suspended' : 'Your account is locked'}
        text={block.message}
        confirm='OK'
        cancel={false}
        onConfirm={close}
        onCancel={close}
      />
    );
  return <NewDialog route={route} composer={composer} />;
}
