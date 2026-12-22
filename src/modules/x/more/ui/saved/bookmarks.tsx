import { useState } from 'react';
import { bookmark, storedPost, useBookmarks, useMe, accountById, isSubscriber } from '../../../engine';
import {
  DialogHeader,
  Empty,
  Field,
  Icon,
  IconButton,
  PageHeader,
  PostList,
  to,
  useActions,
  useNav,
  XButton,
  XDialog,
  XMenu
} from '../../../ui';
import {
  createFolder,
  deleteFolder,
  folders,
  moveToFolder,
  renameFolder,
  useFolders
} from '../../engine/lists';
import { LinkRow } from '../parts';
import type { MoreScreenProps } from '../../../ui';
import type { Folder } from '../../engine/lists';
import type { Id } from '@/contracts/common';

/** Bookmarks, and the folders Premium adds. */
export default function Bookmarks({ path }: MoreScreenProps): React.JSX.Element | null {
  const { navigate, close } = useNav();
  const { confirm, toast } = useActions();
  const me = useMe();
  const folderId = path.split('/')[3]?.split('?')[0];
  const all = useBookmarks();
  const list = useFolders();
  const folder = list.find(({ id }) => id === folderId);
  const [query, setQuery] = useState('');
  const [naming, setNaming] = useState<Folder | 'new'>();
  if (!me) return null;
  const paid = isSubscriber(me.id);
  const wanted = query.trim().toLowerCase();
  const ids = all.filter((id) => {
    if (folder && !folder.postIds.includes(id)) return false;
    if (!wanted) return true;
    const post = storedPost(id);
    const author = accountById(post?.authorId);
    return [post?.text, author?.name, author?.handle].some((text) => text?.toLowerCase().includes(wanted));
  });
  return (
    <>
      <PageHeader title={folder?.name ?? 'Bookmarks'} subtitle={`@${me.handle}`}>
        {paid && !folder && (
          <IconButton label='New folder' onClick={() => setNaming('new')}>
            <Icon name='plus' />
          </IconButton>
        )}
        {(folder || all.length > 0) && (
          <XMenu
            label='Bookmark options'
            align='end'
            trigger={
              <IconButton label='More'>
                <Icon name='more' />
              </IconButton>
            }
            items={
              folder
                ? [
                    {
                      label: 'Rename folder',
                      icon: <Icon name='edit' size={18} />,
                      onSelect: () => setNaming(folder)
                    },
                    {
                      label: 'Delete folder',
                      icon: <Icon name='trash' size={18} />,
                      danger: true,
                      onSelect: () =>
                        confirm({
                          title: `Delete “${folder.name}”?`,
                          text: 'The posts in it stay in your bookmarks.',
                          confirm: 'Delete',
                          danger: true,
                          run: () => {
                            deleteFolder(folder.id);
                            close();
                          }
                        })
                    }
                  ]
                : [
                    {
                      label: 'Clear all Bookmarks',
                      icon: <Icon name='trash' size={18} />,
                      danger: true,
                      onSelect: () =>
                        confirm({
                          title: 'Clear all Bookmarks?',
                          text: 'This can’t be undone and you’ll remove all posts you’ve added to your Bookmarks.',
                          confirm: 'Clear',
                          danger: true,
                          run: () => {
                            for (const id of all) bookmark(id);
                            toast('Your Bookmarks are empty.');
                          }
                        })
                    }
                  ]
            }
          />
        )}
      </PageHeader>
      {all.length > 0 && (
        <label className='mx-4 mb-2 flex h-10 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'>
          <Icon name='search' size={17} className='text-(--x-dim)' />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder='Search Bookmarks'
            aria-label='Search Bookmarks'
            className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
          />
        </label>
      )}
      {!folder &&
        !wanted &&
        list.map((f) => (
          <LinkRow
            key={f.id}
            icon='bookmark'
            title={<b>{f.name}</b>}
            text={`${f.postIds.filter((id) => all.includes(id)).length} posts`}
            path={`${to.bookmarks}/${f.id}`}
          />
        ))}
      {ids.length > 0 && <div className='border-t border-(--x-line)' />}
      {paid ? ids.map((id) => <Filed key={id} id={id} />) : <PostList ids={ids} />}
      {!paid && all.length > 0 && (
        <p className='p-5 text-center text-(--x-dim)'>
          Sort your Bookmarks into folders with{' '}
          <button
            type='button'
            className='text-(--x-accent) hover:underline'
            onClick={() => navigate(to.premium)}
          >
            Premium
          </button>
          .
        </p>
      )}
      {!ids.length &&
        (wanted ? (
          <p className='px-8 py-10 text-center text-(--x-dim)'>No Bookmarks match “{query.trim()}”.</p>
        ) : folder ? (
          <Empty title='Nothing in here yet'>Open your Bookmarks and choose this folder under a post.</Empty>
        ) : (
          <Empty title='Save posts for later'>Bookmark posts to easily find them again in the future.</Empty>
        ))}
      <NameFolder value={naming} onClose={() => setNaming(undefined)} />
    </>
  );
}

/** A bookmarked post with the folder it is in. */
function Filed({ id }: { id: Id }): React.JSX.Element {
  const list = useFolders();
  const current = folders.use((s) => ({ f: Object.values(s.items).find((f) => f.postIds.includes(id)) })).f;
  return (
    <div>
      <PostList ids={[id]} />
      {list.length > 0 && (
        <div className='relative -mt-px border-b border-(--x-line) bg-(--x-bg) pb-2.5 pl-16'>
          <XMenu
            label='Move to folder'
            align='start'
            trigger={
              <button
                type='button'
                className='flex items-center gap-1 text-[13px] text-(--x-accent) hover:underline'
              >
                <Icon name='bookmark' size={14} /> {current?.name ?? 'Add to folder'}
              </button>
            }
            items={[
              ...list.map((f) => ({
                label: f.name,
                icon: <Icon name='check' size={18} className={f.id === current?.id ? '' : 'opacity-0'} />,
                onSelect: () => moveToFolder(id, f.id === current?.id ? null : f.id)
              })),
              !!current && {
                label: `Remove from ${current.name}`,
                icon: <Icon name='close' size={18} />,
                onSelect: () => moveToFolder(id, null)
              }
            ]}
          />
        </div>
      )}
    </div>
  );
}

function NameFolder({ value, onClose }: { value?: Folder | 'new'; onClose: () => void }): React.JSX.Element {
  return (
    <XDialog open={!!value} onClose={onClose} label='Folder'>
      {value && <NameForm key={value === 'new' ? 'new' : value.id} value={value} onClose={onClose} />}
    </XDialog>
  );
}
function NameForm({ value, onClose }: { value: Folder | 'new'; onClose: () => void }): React.JSX.Element {
  const { attempt } = useActions();
  const [name, setName] = useState(value === 'new' ? '' : value.name);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== 'new') renameFolder(value.id, name);
        else if (!attempt(() => createFolder(name))) return;
        onClose();
      }}
    >
      <DialogHeader title={value === 'new' ? 'Create folder' : 'Rename folder'} onClose={onClose}>
        <XButton size='sm' type='submit' disabled={!name.trim()}>
          Save
        </XButton>
      </DialogHeader>
      <Field label='Name' value={name} onText={setName} counter={25} className='p-4' data-autofocus />
    </form>
  );
}
