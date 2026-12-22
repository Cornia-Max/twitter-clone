import { useEffect, useState } from 'react';
import { pickFile } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media';
import { plural } from '@/ui/format';
import {
  accountById,
  findAccount,
  findOnX,
  useMe,
  useProfile,
  useSuggestions,
  viewAccount,
  isMine
} from '../../../engine';
import {
  AvatarImage,
  DialogHeader,
  Empty,
  Field,
  Icon,
  IconButton,
  Loading,
  PageHeader,
  PostList,
  useActions,
  useNav,
  UserCell,
  XButton,
  XDialog,
  XMenu
} from '../../../ui';
import { posts } from '../../../engine/state';
import {
  deleteList,
  listPosts,
  lists,
  pinList,
  refreshList,
  saveList,
  toggleMember,
  useLists
} from '../../engine/lists';
import { CheckRow, useTime } from '../parts';
import type { MoreScreenProps } from '../../../ui';
import type { XList } from '../../engine/lists';
import type { Id } from '@/contracts/common';

const hueOf = (id: Id): number => [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 360, 7);
function Cover({ list, className }: { list: XList; className: string }): React.JSX.Element {
  const url = useMediaUrl(list.bannerUrl);
  const hue = hueOf(list.id);
  return url ? (
    <img src={url} alt='' className={`${className} object-cover`} />
  ) : (
    <span
      aria-hidden
      className={`${className} grid place-items-center text-white`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 50) % 360} 65% 42%))` }}
    >
      <Icon name='list' size={24} />
    </span>
  );
}

/** /<handle>/lists */
export default function Lists({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const handle = path.split('/')[1];
  const owner = handle && handle !== 'i' ? findAccount(handle) : me;
  const all = useLists(owner?.id);
  const [creating, setCreating] = useState(false);
  const own = !!owner && isMine(owner.id);
  const pinned = all.filter((l) => l.pinned);
  const row = (list: XList): React.JSX.Element => (
    <div key={list.id} className='flex items-center gap-3 px-4 py-3 transition-colors hover:bg-(--x-hover)'>
      <button
        type='button'
        className='flex min-w-0 flex-1 items-center gap-3 text-left'
        onClick={() => navigate(`/i/lists/${list.id}`)}
      >
        <Cover list={list} className='size-12 shrink-0 rounded-xl' />
        <span className='min-w-0'>
          <span className='flex items-center gap-1 font-bold'>
            <span className='truncate'>{list.name}</span>
            {list.private && <Icon name='lock' size={14} aria-label='Private' />}
          </span>
          <span className='text-[13px] text-(--x-dim)'>
            {plural(list.memberIds.length, 'member')} · {owner?.name}
          </span>
        </span>
      </button>
      {own && (
        <IconButton label={list.pinned ? 'Unpin' : 'Pin'} onClick={() => pinList(list.id, !list.pinned)}>
          <Icon name={list.pinned ? 'pinFill' : 'pin'} className='text-(--x-accent)' />
        </IconButton>
      )}
    </div>
  );
  return (
    <>
      <PageHeader title='Lists' subtitle={owner && `@${owner.handle}`}>
        {own && (
          <IconButton label='Create a new List' onClick={() => setCreating(true)}>
            <Icon name='plus' />
          </IconButton>
        )}
      </PageHeader>
      {own && (
        <section className='border-b border-(--x-line) pb-3'>
          <h2 className='px-4 py-3 text-xl font-extrabold'>Pinned Lists</h2>
          {pinned.length ? (
            pinned.map(row)
          ) : (
            <p className='px-4 py-3 text-(--x-dim)'>
              Nothing to see here yet — pin your favorite Lists to access them quickly from Home.
            </p>
          )}
        </section>
      )}
      <section>
        <h2 className='px-4 py-3 text-xl font-extrabold'>{own ? 'Your Lists' : 'Lists'}</h2>
        {all.map(row)}
        {!all.length &&
          (own ? (
            <Empty title='Create a List' action={{ label: 'New List', run: () => setCreating(true) }}>
              Lists are timelines of the accounts you choose.
            </Empty>
          ) : (
            <Empty title='Only your own Lists live here'>
              Lists of other people aren’t copied from the real X.
            </Empty>
          ))}
      </section>
      <ListEditor
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => navigate(`/i/lists/${id}`)}
      />
    </>
  );
}

/** One List: its banner, members and timeline. */
export function ListPage({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate, close } = useNav();
  const { confirm } = useActions();
  const id = path.split('/')[3]?.split('?')[0] ?? '';
  const list = lists.use((s) => ({ l: s.items[id] })).l;
  const now = useTime(20_000);
  posts.use((s) => s.byId);
  const [editing, setEditing] = useState(false);
  const [people, setPeople] = useState(false);
  const [fetched, setFetched] = useState('');
  const members = list?.memberIds.join() ?? '';
  const busy = members !== fetched;

  useEffect(() => {
    if (!members) return;
    let gone = false;
    void refreshList(members.split(',')).finally(() => !gone && setFetched(members));
    return () => void (gone = true);
  }, [members]);

  if (!list)
    return (
      <>
        <PageHeader title='List' />
        <Empty title='This List doesn’t exist'>It may have been deleted.</Empty>
      </>
    );
  const owner = accountById(list.ownerId);
  const own = isMine(list.ownerId);
  const ids = listPosts(list.memberIds, now);
  return (
    <>
      <PageHeader title={list.name} subtitle={owner && `@${owner.handle}`}>
        {own && (
          <XMenu
            label='List options'
            align='end'
            trigger={
              <IconButton label='More'>
                <Icon name='more' />
              </IconButton>
            }
            items={[
              { label: 'Edit List', icon: <Icon name='edit' size={18} />, onSelect: () => setEditing(true) },
              {
                label: list.pinned ? 'Unpin from Home' : 'Pin to Home',
                icon: <Icon name='pin' size={18} />,
                onSelect: () => pinList(id, !list.pinned)
              },
              {
                label: 'Delete List',
                icon: <Icon name='trash' size={18} />,
                danger: true,
                onSelect: () =>
                  confirm({
                    title: 'Delete List?',
                    text: 'This can’t be undone and you’ll lose your List.',
                    confirm: 'Delete',
                    danger: true,
                    run: () => {
                      deleteList(id);
                      close();
                    }
                  })
              }
            ]}
          />
        )}
      </PageHeader>
      <Cover list={list} className='h-[180px] w-full' />
      <div className='flex flex-col items-center gap-2 border-b border-(--x-line) px-4 py-4 text-center'>
        <h2 className='flex items-center gap-1 text-xl font-extrabold'>
          {list.name} {list.private && <Icon name='lock' size={18} aria-label='Private' />}
        </h2>
        {list.description && <p>{list.description}</p>}
        {owner && (
          <p className='flex items-center gap-1.5'>
            <AvatarImage account={owner} size={20} /> <b>{owner.name}</b>
            <span className='text-(--x-dim)'>@{owner.handle}</span>
          </p>
        )}
        <button type='button' className='text-(--x-dim) hover:underline' onClick={() => setPeople(true)}>
          <b className='text-(--x-text)'>{list.memberIds.length}</b>{' '}
          {list.memberIds.length === 1 ? 'Member' : 'Members'}
        </button>
        {own && (
          <XButton look='outline' onClick={() => setPeople(true)}>
            {list.memberIds.length ? 'Manage members' : 'Add members'}
          </XButton>
        )}
      </div>
      {busy && !ids.length && <Loading />}
      <PostList ids={ids} />
      {!busy && !ids.length && (
        <Empty
          title={list.memberIds.length ? 'Nothing yet' : 'Waiting for posts'}
          action={
            own && !list.memberIds.length ? { label: 'Add members', run: () => setPeople(true) } : undefined
          }
        >
          Posts from people in this List will show up here.
        </Empty>
      )}
      <ListEditor open={editing} onClose={() => setEditing(false)} list={list} />
      <Members
        open={people}
        onClose={() => setPeople(false)}
        list={list}
        own={own}
        onOpen={(handle) => navigate(`/${handle}`)}
      />
    </>
  );
}

function Members({
  open,
  onClose,
  list,
  own,
  onOpen
}: {
  open: boolean;
  onClose: () => void;
  list: XList;
  own: boolean;
  onOpen: (handle: string) => void;
}): React.JSX.Element {
  const { toast } = useActions();
  const [query, setQuery] = useState('');
  const { accounts } = useSuggestions(query);
  const shown = query.trim()
    ? accounts
    : list.memberIds.flatMap((id) => {
        const account = accountById(id);
        return account ? [viewAccount(account)] : [];
      });
  const handle = /^@?(\w{2,15})$/.exec(query.trim())?.[1];
  return (
    <XDialog
      open={open}
      onClose={onClose}
      label='List members'
      className='flex h-[650px] max-h-[90cqh] flex-col'
    >
      <DialogHeader title='List members' onClose={onClose} />
      {own && (
        <form
          className='mx-4 mb-2 flex h-10 shrink-0 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'
          onSubmit={(event) => {
            event.preventDefault();
            if (handle)
              void findOnX(handle).then(({ account, why }) =>
                account ? setQuery(account.handle) : toast(why)
              );
          }}
        >
          <Icon name='search' size={17} className='text-(--x-dim)' />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder='Search people'
            aria-label='Search people'
            className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
          />
        </form>
      )}
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {shown.map((account) => {
          const on = list.memberIds.includes(account.id);
          return (
            <UserCell
              key={account.id}
              account={account}
              bio
              onOpen={() => {
                onClose();
                onOpen(account.handle);
              }}
              action={
                own ? (
                  <XButton
                    size='sm'
                    look={on ? 'outline' : 'solid'}
                    onClick={() => toggleMember(list.id, account.id)}
                  >
                    {on ? 'Remove' : 'Add'}
                  </XButton>
                ) : undefined
              }
            />
          );
        })}
        {!shown.length && (
          <p className='px-8 py-10 text-center text-(--x-dim)'>
            {query.trim()
              ? 'No people found. Press Enter to ask X for this username.'
              : 'Nobody is in this List yet.'}
          </p>
        )}
      </div>
    </XDialog>
  );
}

function ListEditor({
  open,
  onClose,
  list,
  onSaved
}: {
  open: boolean;
  onClose: () => void;
  list?: XList;
  onSaved?: (id: Id) => void;
}): React.JSX.Element {
  return (
    <XDialog open={open} onClose={onClose} label={list ? 'Edit List' : 'Create a new List'}>
      {open && <ListForm onClose={onClose} list={list} onSaved={onSaved} />}
    </XDialog>
  );
}
function ListForm({
  onClose,
  list,
  onSaved
}: {
  onClose: () => void;
  list?: XList;
  onSaved?: (id: Id) => void;
}): React.JSX.Element {
  const [name, setName] = useState(list?.name ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [hidden, setHidden] = useState(list?.private ?? false);
  const [bannerUrl, setBanner] = useState(list?.bannerUrl);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const id = saveList({ name, description, private: hidden, bannerUrl }, list?.id);
        if (!id) return;
        onClose();
        onSaved?.(id);
      }}
    >
      <DialogHeader title={list ? 'Edit List' : 'Create a new List'} onClose={onClose}>
        <XButton size='sm' type='submit' disabled={!name.trim()}>
          {list ? 'Done' : 'Next'}
        </XButton>
      </DialogHeader>
      <div className='flex flex-col gap-5 p-4'>
        <Field label='Name' value={name} onText={setName} counter={25} data-autofocus />
        <Field label='Description' value={description} onText={setDescription} counter={100} rows={3} />
        <XButton
          look='outline'
          className='w-fit'
          onClick={() =>
            void pickFile({ accept: 'image/*', title: 'Choose a cover' }).then(
              (file) => file && setBanner(file.url)
            )
          }
        >
          {bannerUrl ? 'Change the cover' : 'Add a cover'}
        </XButton>
      </div>
      <CheckRow
        title='Make private'
        text='When you make a List private, only you can see it.'
        checked={hidden}
        onChange={setHidden}
      />
    </form>
  );
}

/** "Add/remove from Lists", over a profile. */
export function AddToLists({ path }: MoreScreenProps): React.JSX.Element {
  const { close } = useNav();
  const handle = new URLSearchParams(path.split('?')[1]).get('handle') ?? '';
  const { account, missing, trouble } = useProfile(handle);
  const all = useLists();
  const [creating, setCreating] = useState(false);
  return (
    <XDialog open onClose={close} label='Pick a List' className='flex max-h-[90cqh] flex-col'>
      <DialogHeader title='Pick a List' onClose={close}>
        <XButton size='sm' onClick={close}>
          Done
        </XButton>
      </DialogHeader>
      <div className='min-h-0 flex-1 overflow-y-auto pb-4'>
        <button
          type='button'
          className='w-full px-4 py-3 text-left text-(--x-accent) hover:bg-(--x-hover)'
          onClick={() => setCreating(true)}
        >
          Create a new List
        </button>
        {account &&
          all.map((list) => (
            <CheckRow
              key={list.id}
              title={<b>{list.name}</b>}
              text={plural(list.memberIds.length, 'member')}
              checked={list.memberIds.includes(account.id)}
              onChange={() => toggleMember(list.id, account.id)}
            />
          ))}
        {!all.length && <p className='px-4 py-3 text-(--x-dim)'>You have no Lists yet.</p>}
        {!account && (
          <p className='px-4 py-3 text-(--x-dim)'>
            {missing ? 'This account doesn’t exist.' : (trouble ?? `Looking for @${handle}`)}
          </p>
        )}
      </div>
      <ListEditor
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => account && toggleMember(id, account.id)}
      />
    </XDialog>
  );
}
