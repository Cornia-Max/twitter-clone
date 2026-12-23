import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { useHub } from '../data/client';
import { apiOf } from '../data/api';
import { changed } from '../engine/changes';
import { asPerson, owns, useMe } from '../engine/me';
import { usernameProblem } from '../engine/names';
import { changeOrg, realName } from '../engine/real';
import { pathOf, repos, typeOf } from '../engine/state';
import { AvatarPicker } from './account/auth';
import { NotFound } from './frame';
import {
  A,
  btn,
  btnBlack,
  card,
  Empty,
  Face,
  Field,
  Icon,
  input,
  line,
  Modal,
  TextInput,
  Time,
  useFollow,
  useNav,
  wrap
} from './kit';
import prose from './prose.module.css';
import type { RepoType } from '@/contracts/hub';
import type { Article } from '../engine/changes';
import type { Collection, Overview, RepoInfo } from '../data/api';
import type { OrgRole, RepoKey } from '../engine/types';

/* What whoever runs a real organisation can do with its page here. */

const h3 = 'mb-4 flex items-center text-lg font-semibold';
const area = cn(input, 'h-auto min-h-24 py-2');
const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'untitled';

export function OrgTools({ name, overview }: { name: string; overview: Overview }): React.JSX.Element {
  const [open, setOpen] = useState<'profile' | 'collection' | 'article' | null>(null);
  const close = (): void => setOpen(null);
  return (
    <>
      <button type='button' className={cn(btn, 'text-sm')} onClick={() => setOpen('profile')}>
        <Icon name='settings' className='mr-1.5 text-xs' />
        Edit page
      </button>
      <button type='button' className={cn(btn, 'text-sm')} onClick={() => setOpen('collection')}>
        <Icon name='collections' className='mr-1.5 text-xs' />
        Collection
      </button>
      <button type='button' className={cn(btn, 'text-sm')} onClick={() => setOpen('article')}>
        <Icon name='papers' className='mr-1.5 text-xs' />
        Article
      </button>
      <Modal open={open === 'profile'} onClose={close} title={`Page of ${name}`}>
        <PageForm name={name} overview={overview} onDone={close} />
      </Modal>
      <Modal open={open === 'collection'} onClose={close} title='New collection' wide>
        <CollectionForm owner={name} onDone={close} />
      </Modal>
      <Modal open={open === 'article'} onClose={close} title='New article' wide>
        <ArticleForm owner={name} onDone={close} />
      </Modal>
    </>
  );
}

function PageForm({
  name,
  overview,
  onDone
}: {
  name: string;
  overview: Overview;
  onDone: () => void;
}): React.JSX.Element {
  const socials = useHub<{
    socialHandles?: { twitter?: string; github?: string; linkedin?: string; website?: string };
  }>(`/api/organizations/${name}/socials`).data?.socialHandles;
  const now = changed.get().orgs[name.toLowerCase()];
  const [fullName, setFullName] = useState(overview.fullname ?? name);
  const [bio, setBio] = useState(overview.details ?? '');
  const [avatarUrl, setAvatar] = useState(overview.avatarUrl);
  // Only what was typed counts: the rest arrives while the form is already open.
  const [links, setLinks] = useState<Partial<Record<'website' | 'x' | 'github' | 'linkedin', string>>>({});
  const start = {
    website: now?.website ?? socials?.website,
    x: now?.x ?? socials?.twitter,
    github: now?.github ?? socials?.github,
    linkedin: now?.linkedin ?? socials?.linkedin
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        changeOrg(name, {
          ...(fullName.trim() !== overview.fullname && { fullName: fullName.trim() || name }),
          ...(bio.trim() !== (overview.details ?? '') && { bio: bio.trim() }),
          ...(avatarUrl !== overview.avatarUrl && { avatarUrl }),
          ...links
        });
        toast('Page updated');
        onDone();
      }}
    >
      <AvatarPicker org name={name} value={avatarUrl} onChange={setAvatar} />
      <Field label='Full name'>
        <TextInput value={fullName} maxLength={80} onChange={(event) => setFullName(event.target.value)} />
      </Field>
      <Field label='AI & ML interests'>
        <textarea
          rows={3}
          className={area}
          maxLength={1000}
          value={bio}
          onChange={(event) => setBio(event.target.value)}
        />
      </Field>
      {(
        [
          ['website', 'Homepage'],
          ['x', 'X username'],
          ['github', 'GitHub username'],
          ['linkedin', 'LinkedIn']
        ] as const
      ).map(([field, label]) => (
        <Field key={field} label={label}>
          <TextInput
            value={links[field] ?? start[field] ?? ''}
            onChange={(event) => setLinks({ ...links, [field]: event.target.value.trim() })}
          />
        </Field>
      ))}
      <button type='submit' className={btnBlack}>
        Save
      </button>
    </form>
  );
}

/** Every repository of the organisation, to tick. */
function RepoList({
  owner,
  value,
  onChange
}: {
  owner: string;
  value: NonNullable<Collection['items']>;
  onChange: (value: NonNullable<Collection['items']>) => void;
}): React.JSX.Element {
  const [words, setWords] = useState('');
  const ask = `author=${owner}&limit=100&sort=lastModified`;
  const lists: Record<RepoType, { id: string }[]> = {
    model: useHub<RepoInfo[]>(`/api/models?${ask}`).data ?? [],
    dataset: useHub<RepoInfo[]>(`/api/datasets?${ask}`).data ?? [],
    space: useHub<RepoInfo[]>(`/api/spaces?${ask}`).data ?? []
  };
  const all = [
    ...Object.values(repos.get().byKey)
      .filter((repo) => repo.owner.toLowerCase() === owner.toLowerCase() && !repo.deletedAt)
      .map(({ id, type }) => ({ id, type })),
    ...(['model', 'dataset', 'space'] as const).flatMap((type) =>
      lists[type].map((item) => ({ ...item, type }))
    )
  ];
  const same = (a: { id: string; type: string }, b: { id: string; type: string }): boolean =>
    a.id === b.id && a.type === b.type;
  return (
    <div className='mb-5'>
      <TextInput
        placeholder='Search repositories'
        aria-label='Search repositories'
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <ul className={cn('mt-2 max-h-60 overflow-y-auto rounded-lg border', line)}>
        {all
          .filter(({ id }) => id.toLowerCase().includes(words.toLowerCase()))
          .slice(0, 80)
          .map((item) => (
            <li key={item.type + item.id} className={cn('border-t first:border-t-0', line)}>
              <label className='flex cursor-pointer items-center gap-2 px-3 py-2'>
                <input
                  type='checkbox'
                  checked={value.some((other) => same(other, item))}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...value, item as (typeof value)[number]]
                        : value.filter((other) => !same(other, item))
                    )
                  }
                />
                <span className='min-w-0 flex-1 truncate'>{item.id}</span>
                <span className='text-sm text-gray-400'>{item.type}</span>
              </label>
            </li>
          ))}
      </ul>
    </div>
  );
}

function CollectionForm({
  owner,
  item,
  onDone
}: {
  owner: string;
  item?: Collection;
  onDone: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [title, setTitle] = useState(item?.title ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [items, setItems] = useState(item?.items ?? []);
  const face = useHub<Overview>(`/api/organizations/${owner}/overview`).data;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const slug = item?.slug ?? `${owner}/${slugOf(title)}-${clock.now().toString(16)}`;
        changed.set(
          (s) =>
            void (s.collections[slug] = {
              ...item,
              slug,
              title: title.trim(),
              description: description.trim(),
              items,
              lastUpdated: new Date(clock.now()).toISOString(),
              owner: item?.owner ?? { name: owner, avatarUrl: face?.avatarUrl, fullname: face?.fullname }
            })
        );
        onDone();
        navigate(`/collections/${slug}`);
      }}
    >
      <Field label='Title'>
        <TextInput value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label='Description'>
        <TextInput
          value={description}
          maxLength={150}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <RepoList owner={owner} value={items} onChange={setItems} />
      <button type='submit' className={btnBlack} disabled={!title.trim()}>
        {item ? 'Save' : 'Create collection'}
      </button>
    </form>
  );
}

export function CollectionTools({
  item,
  owner
}: {
  item: Collection;
  owner: string;
}): React.JSX.Element | null {
  const { navigate } = useNav();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  useMe();
  if (!owns(owner)) return null;
  return (
    <>
      <button type='button' className={cn(btn, 'text-sm font-normal')} onClick={() => setOpen(true)}>
        Edit
      </button>
      <button
        type='button'
        className={cn(btn, 'text-sm font-normal')}
        onClick={() => {
          if (!sure) return setSure(true);
          changed.set((s) => void (s.collections[item.slug] = null));
          navigate(`/${owner}`, { replace: true });
        }}
      >
        {sure ? 'Really delete it?' : 'Delete'}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title='Edit collection' wide>
        <CollectionForm owner={owner} item={item} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function PinnedRepo({ repoKey }: { repoKey: RepoKey }): React.JSX.Element | null {
  const type = typeOf(repoKey);
  const own = repos.use().byKey[repoKey];
  const id = own?.id ?? realName(repoKey);
  const real = useHub<RepoInfo>(own ? null : apiOf(type, id)).data;
  if (own ? own.deletedAt || own.private : !real) return null;
  return (
    <A to={pathOf(type, id)} className={cn(card, 'flex items-center gap-2 p-3')}>
      <Icon name={`${type}s` as const} className='shrink-0 text-gray-400' />
      <span className='min-w-0 flex-1 truncate font-plex-mono text-sm font-semibold'>{real?.id ?? id}</span>
      {real?.likes !== undefined && (
        <span className='flex items-center gap-1 text-sm text-gray-400'>
          <Icon name='heart' className='text-xs' />
          {real.likes.toLocaleString('en-US')}
        </span>
      )}
    </A>
  );
}

export function Pinned({ keys }: { keys: RepoKey[] }): React.JSX.Element | null {
  if (!keys.length) return null;
  return (
    <section className='mb-12'>
      <h3 className={h3}>Pinned</h3>
      <div className='grid gap-3 @5xl:grid-cols-2'>
        {keys.map((key) => (
          <PinnedRepo key={key} repoKey={key} />
        ))}
      </div>
    </section>
  );
}
export const isPinned = (owner: string, key: RepoKey): boolean =>
  !!changed.get().orgs[owner.toLowerCase()]?.pinned?.includes(key);
export const togglePin = (owner: string, key: RepoKey): void => {
  const pinned = changed.get().orgs[owner.toLowerCase()]?.pinned ?? [];
  changeOrg(owner, {
    pinned: pinned.includes(key) ? pinned.filter((other) => other !== key) : [key, ...pinned].slice(0, 6)
  });
};

/* ------------------------------------------------------ articles ---------------------------------------------------- */

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const articleAt = (owner: string, slug: string): Article | undefined =>
  changed.get().articles.find((entry) => entry.slug === slug && same(entry.owner, owner));
export const hasArticle = (owner: string, slug: string): boolean => !!articleAt(owner, slug);

export function Articles({ owner }: { owner: string }): React.JSX.Element | null {
  const list = changed.use().articles.filter((entry) => same(entry.owner, owner));
  if (!list.length) return null;
  return (
    <section className='mb-12'>
      <h3 className={h3}>
        <Icon name='papers' className='mr-2 text-gray-400' />
        Articles
      </h3>
      <div className='grid gap-3 @5xl:grid-cols-2'>
        {list.slice(0, 6).map((entry) => (
          <A key={entry.slug} to={`/blog/${entry.owner}/${entry.slug}`} className={cn(card, 'block p-3')}>
            <span className='block font-semibold'>{entry.title}</span>
            <Time at={entry.at} className='text-sm text-gray-400' />
          </A>
        ))}
      </div>
    </section>
  );
}

function ArticleForm({
  owner,
  entry,
  onDone
}: {
  owner: string;
  entry?: Article;
  onDone: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [title, setTitle] = useState(entry?.title ?? '');
  const [text, setText] = useState(entry?.text ?? '');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const now = clock.now();
        const slug = entry?.slug ?? slugOf(title);
        changed.set((s) => {
          s.articles = [
            {
              slug,
              owner,
              title: title.trim(),
              text: text.trim(),
              at: entry?.at ?? now,
              ...(entry && { updatedAt: now })
            },
            ...s.articles.filter((other) => other.slug !== slug || !same(other.owner, owner))
          ];
        });
        onDone();
        navigate(`/blog/${owner}/${slug}`);
      }}
    >
      <Field label='Title'>
        <TextInput value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label='Text' hint='Markdown is supported'>
        <textarea rows={12} className={area} value={text} onChange={(event) => setText(event.target.value)} />
      </Field>
      <button type='submit' className={btnBlack} disabled={!title.trim() || !text.trim()}>
        {entry ? 'Save' : 'Publish'}
      </button>
    </form>
  );
}

export function ArticlePage({ owner, slug }: { owner: string; slug: string }): React.JSX.Element {
  const { navigate } = useNav();
  const follow = useFollow();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  changed.use();
  useMe();
  const face = useHub<Overview>(`/api/organizations/${owner}/overview`).data;
  const entry = articleAt(owner, slug);
  if (!entry) return <NotFound />;
  return (
    <main className={cn(wrap, 'max-w-3xl! flex-1 pt-8 pb-16')}>
      <h1 className='text-3xl font-bold break-words'>{entry.title}</h1>
      <p className='mt-3 mb-8 flex flex-wrap items-center gap-2 text-gray-500'>
        <Face src={face?.avatarUrl} name={owner} org />
        <A to={`/${owner}`} className='font-semibold hover:underline'>
          {face?.fullname ?? owner}
        </A>
        published <Time at={entry.at} style='list' />
        {entry.updatedAt && <span>· edited</span>}
        {owns(owner) && (
          <span className='ml-auto flex gap-2'>
            <button type='button' className={cn(btn, 'text-sm')} onClick={() => setOpen(true)}>
              Edit
            </button>
            <button
              type='button'
              className={cn(btn, 'text-sm')}
              onClick={() => {
                if (!sure) return setSure(true);
                changed.set((s) => void (s.articles = s.articles.filter((other) => other.slug !== slug)));
                navigate(`/${owner}`, { replace: true });
              }}
            >
              {sure ? 'Really delete it?' : 'Delete'}
            </button>
          </span>
        )}
      </p>
      <Markdown
        text={entry.text}
        onLink={(url) => (follow(url), true)}
        className={cn(prose.code, prose.prose)}
      />
      <Modal open={open} onClose={() => setOpen(false)} title='Edit article' wide>
        <ArticleForm owner={entry.owner} entry={entry} onDone={() => setOpen(false)} />
      </Modal>
    </main>
  );
}

/* ------------------------------------------------------- members ---------------------------------------------------- */

const ROLES: OrgRole[] = ['read', 'write', 'admin'];

/** The members of a real organisation. Who joins or leaves here does so in this world only. */
export function RealMembers({ name }: { name: string }): React.JSX.Element {
  const me = useMe();
  const { data } = useHub<{ user: string; fullname?: string; avatarUrl?: string }[]>(
    `/api/organizations/${name}/members?limit=100`
  );
  const org = changed.use().orgs[name.toLowerCase()] ?? {};
  const [who, setWho] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!me || !owns(name)) return <NotFound />;
  const joined = org.joined ?? [];
  const role = (user: string): OrgRole => org.roles?.[user.toLowerCase()] ?? 'write';
  return (
    <main className={cn(wrap, 'max-w-3xl! flex-1 pt-8 pb-16')}>
      <p className='mb-2 text-sm'>
        <A to={`/${name}`} className='text-gray-500 hover:underline'>
          {name}
        </A>
      </p>
      <h1 className='mb-2 text-2xl font-semibold'>Members</h1>
      <p className='mb-6 text-sm text-gray-500'>
        Who joins, leaves or gets another role here does so in this world. You are in it as {asPerson().name}.
      </p>
      <form
        className='mb-6 flex items-start gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          const user = who.trim();
          const problem =
            usernameProblem(user) ??
            (data?.some((member) => same(member.user, user)) ? 'They are a member already' : null);
          setError(problem);
          if (problem) return;
          changeOrg(name, {
            joined: [...joined.filter((member) => !same(member.name, user)), { name: user, role: 'write' }],
            left: org.left?.filter((other) => !same(other, user))
          });
          setWho('');
        }}
      >
        <span className='min-w-0 flex-1'>
          <TextInput
            aria-label='Username'
            placeholder='Username'
            autoComplete='off'
            value={who}
            onChange={(event) => (setWho(event.target.value), setError(null))}
          />
          {error && (
            <span role='alert' className='mt-1 block text-sm text-red-600'>
              {error}
            </span>
          )}
        </span>
        <button type='submit' className={btnBlack} disabled={!who.trim()}>
          Add
        </button>
      </form>
      {data?.length ? (
        <ul className={cn('rounded-lg border', line)}>
          {data.map(({ user, avatarUrl, fullname }) => (
            <li
              key={user}
              className={cn('flex items-center gap-3 border-t px-3 py-2 first:border-t-0', line)}
            >
              <Face src={avatarUrl} name={user} size={32} />
              <A to={`/${user}`} className='min-w-0 flex-1 truncate font-semibold hover:underline'>
                {fullname && fullname !== user ? `${fullname} (${user})` : user}
              </A>
              <select
                aria-label={`Role of ${user}`}
                className={cn(input, 'w-auto')}
                value={role(user)}
                onChange={(event) =>
                  changeOrg(name, {
                    roles: { ...org.roles, [user.toLowerCase()]: event.target.value as OrgRole }
                  })
                }
              >
                {ROLES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <button
                type='button'
                aria-label={`Remove ${user}`}
                className='cursor-pointer p-2 text-gray-400 hover:text-red-600'
                onClick={() =>
                  changeOrg(
                    name,
                    joined.some((member) => same(member.name, user))
                      ? { joined: joined.filter((member) => !same(member.name, user)) }
                      : { left: [...(org.left ?? []), user] }
                  )
                }
              >
                <Icon name='close' />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No public members.</Empty>
      )}
    </main>
  );
}
