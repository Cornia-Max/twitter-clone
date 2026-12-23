import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { compact, shortDate } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media';
import { accountById, session, storedPost, useMe, useMyId, viewAccount } from '../../../engine';
import {
  AvatarImage,
  ComposerForm,
  DialogHeader,
  Empty,
  Field,
  Icon,
  IconButton,
  Loading,
  PageHeader,
  PostList,
  Trouble,
  useActions,
  useComposer,
  useNav,
  UserCell,
  XButton,
  XDialog,
  XMenu,
  XTabs
} from '../../../ui';
import { posts } from '../../../engine/state';
import {
  answerMember,
  communities,
  communityPosts,
  createCommunity,
  deleteCommunity,
  discoverCommunities,
  enlivenCommunity,
  inCommunity,
  isMod,
  joinCommunity,
  leaveCommunity,
  membersIn,
  removeFromCommunity,
  removeMember,
  setMod,
  updateCommunity
} from '../../engine/communities';
import { Chip, Section, SimLine, useTime } from '../parts';
import type { MoreScreenProps } from '../../../ui';
import type { Community, CommunityForm } from '../../engine/communities';
import type { StoredAccount } from '../../../engine';
import type { Id } from '@/contracts/common';

export const communityPath = (id: Id): string => `/i/communities/${id}`;

/** The banner: the picture its founders chose, else a pattern in its own colour. */
export function CommunityBanner({
  community,
  className
}: {
  community: Community;
  className?: string;
}): React.JSX.Element {
  const url = useMediaUrl(community.bannerUrl);
  const { hue } = community;
  return url ? (
    <img src={url} alt='' className={cn('object-cover', className)} />
  ) : (
    <span
      aria-hidden
      className={cn('block overflow-hidden', className)}
      style={{
        background: `radial-gradient(120% 140% at ${hue % 100}% 0%, hsl(${hue} 72% 62%), transparent 60%), radial-gradient(90% 120% at ${(hue * 7) % 100}% 110%, hsl(${(hue + 70) % 360} 68% 45%), transparent 65%), hsl(${(hue + 30) % 360} 55% 38%)`
      }}
    />
  );
}

const peopleOf = (ids: Id[]): StoredAccount[] =>
  ids.flatMap((id) => {
    const account = accountById(id);
    return account ? [viewAccount(account)] : [];
  });

/** /i/communities and /<handle>/communities: yours, and what else there is. */
export default function Communities(): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const byId = communities.use((s) => s.byId);
  const state = session.use((s) => ({ busy: !!s.busy.communities, trouble: s.trouble.communities }));
  const [query, setQuery] = useState('');
  const now = useTime(60_000);
  const [creating, setCreating] = useState(false);
  const all = Object.values(byId);
  const mine = all.filter((c) => me && c.mine[me.id]);
  const others = all
    .filter((c) => !me || !c.mine[me.id])
    .sort((a, b) => membersIn(b, now) - membersIn(a, now));
  const wanted = query.trim().toLowerCase();
  const matches = (c: Community): boolean =>
    !wanted || c.name.toLowerCase().includes(wanted) || c.purpose.toLowerCase().includes(wanted);

  const look = (): void =>
    void discoverCommunities(me?.topic ? [me.topic, me.bio] : me ? [me.bio].filter(Boolean) : []);
  useEffect(look, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title='Communities' subtitle={me && `@${me.handle}`}>
        <IconButton label='Create a Community' onClick={() => setCreating(true)}>
          <Icon name='plus' />
        </IconButton>
      </PageHeader>
      <label className='mx-4 mb-2 flex h-10 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'>
        <Icon name='search' size={17} className='text-(--x-dim)' />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Search Communities'
          aria-label='Search Communities'
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
        />
      </label>
      {mine.length > 0 && (
        <Section title='Your Communities'>
          <div className='no-scrollbar flex gap-3 overflow-x-auto px-4 pt-2 pb-4'>
            {mine.filter(matches).map((c) => (
              <button
                key={c.id}
                type='button'
                onClick={() => navigate(communityPath(c.id))}
                className='w-[148px] shrink-0 text-left'
              >
                <CommunityBanner community={c} className='h-[148px] w-full rounded-2xl' />
                <b className='mt-2 line-clamp-2 leading-5'>{c.name}</b>
                <span className='text-[13px] text-(--x-dim)'>{compact(membersIn(c, now))} members</span>
              </button>
            ))}
          </div>
        </Section>
      )}
      <Section title='Discover new Communities'>
        {others.filter(matches).map((c) => (
          <button
            key={c.id}
            type='button'
            onClick={() => navigate(communityPath(c.id))}
            className='flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-(--x-hover)'
          >
            <CommunityBanner community={c} className='size-[76px] shrink-0 rounded-2xl' />
            <span className='min-w-0 flex-1'>
              <b className='block truncate'>{c.name}</b>
              <span className='line-clamp-1 text-(--x-dim)'>{c.purpose}</span>
              <span className='mt-1 flex items-center gap-2 text-[13px] text-(--x-dim)'>
                <Pile people={peopleOf(Object.keys(c.named).slice(0, 4))} />
                {compact(membersIn(c, now))} Members
              </span>
            </span>
          </button>
        ))}
        {state.busy && <Loading />}
        {!state.busy && !others.length && (
          <Trouble text={state.trouble ?? 'No Communities to show yet.'} retry={look} />
        )}
        {!state.busy && others.length > 0 && !others.some(matches) && !mine.some(matches) && (
          <p className='px-8 py-8 text-center text-(--x-dim)'>No Community matches “{query.trim()}”.</p>
        )}
      </Section>
      <Editor
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => navigate(communityPath(id))}
      />
    </>
  );
}

const Pile = ({ people }: { people: StoredAccount[] }): React.JSX.Element => (
  <span className='flex'>
    {people.map((p, i) => (
      <span key={p.id} className={cn('rounded-full ring-2 ring-(--x-bg)', i > 0 && '-ml-1.5')}>
        <AvatarImage account={p} size={20} />
      </span>
    ))}
  </span>
);

type Tab = 'posts' | 'media' | 'about';

/** One Community: its posts, its rules and the people in it. */
export function CommunityPage({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate, close } = useNav();
  const { attempt, toast, confirm } = useActions();
  const id = path.split('/')[3]?.split('?')[0] ?? '';
  const community = communities.use((s) => ({ c: s.byId[id] })).c;
  const me = useMyId();
  const now = useTime(20_000);
  posts.use((s) => s.byId);
  const busy = session.use((s) => !!s.busy[`community:${id}`]);
  const trouble = session.use((s) => s.trouble[`community:${id}`]);
  const [tab, setTab] = useState<Tab>('posts');
  const [editing, setEditing] = useState(false);
  const member = !!community && inCommunity(community, me);
  const mod = !!community && isMod(community, me);
  const composer = useComposer({ communityId: id });

  useEffect(() => {
    void enlivenCommunity(id);
  }, [id]);
  if (!community)
    return (
      <>
        <PageHeader title='Community' />
        <Empty
          title='This Community doesn’t exist'
          action={{ label: 'Discover others', run: () => navigate('/i/communities') }}
        >
          It may have been deleted by the people who ran it.
        </Empty>
      </>
    );
  const list = communityPosts(id, now);
  const waiting = me && community.requests[me];
  const join = (): void => {
    const result = joinCommunity(id);
    if (!result.ok) return toast(result.message);
    toast(result.waiting ? 'Your request was sent to the moderators.' : `You joined ${community.name}.`);
  };
  return (
    <>
      <PageHeader title={community.name}>
        <XMenu
          label='Community options'
          sheet={false}
          align='end'
          trigger={
            <IconButton label='More'>
              <Icon name='more' />
            </IconButton>
          }
          items={[
            mod && {
              label: 'Edit Community',
              icon: <Icon name='edit' size={18} />,
              onSelect: () => setEditing(true)
            },
            {
              label: 'See what’s new',
              icon: <Icon name='repost' size={18} />,
              onSelect: () => void enlivenCommunity(id).then(() => toast('Up to date.'))
            },
            community.mods[0] === me
              ? {
                  label: 'Delete Community',
                  icon: <Icon name='trash' size={18} />,
                  danger: true,
                  onSelect: () =>
                    confirm({
                      title: `Delete ${community.name}?`,
                      text: 'It disappears for all its members. This can’t be undone.',
                      confirm: 'Delete',
                      danger: true,
                      run: () => {
                        deleteCommunity(id);
                        close();
                      }
                    })
                }
              : member && {
                  label: 'Leave Community',
                  icon: <Icon name='close' size={18} />,
                  danger: true,
                  onSelect: () => void attempt(() => leaveCommunity(id))
                }
          ]}
        />
      </PageHeader>
      <CommunityBanner community={community} className='h-[200px] w-full' />
      <div className='px-4 pt-3 pb-2'>
        <div className='flex items-start justify-between gap-3'>
          <h2 className='text-xl leading-6 font-extrabold'>{community.name}</h2>
          {member ? (
            <XButton look='outline' className='shrink-0' onClick={() => setTab('about')}>
              {mod ? 'Moderating' : 'Joined'}
            </XButton>
          ) : (
            <XButton className='shrink-0' disabled={!!waiting} onClick={join}>
              {waiting ? 'Requested' : community.access === 'approval' ? 'Ask to join' : 'Join'}
            </XButton>
          )}
        </div>
        <p className='mt-1'>{community.purpose}</p>
        <button
          type='button'
          className='mt-3 flex items-center gap-2 text-(--x-dim) hover:underline'
          onClick={() => setTab('about')}
        >
          <Pile people={peopleOf(Object.keys({ ...community.mine, ...community.named }).slice(0, 5))} />
          <span>
            <b className='text-(--x-text)'>{compact(membersIn(community, now))}</b>{' '}
            {membersIn(community, now) === 1 ? 'Member' : 'Members'}
          </span>
        </button>
      </div>
      <XTabs
        label='Community'
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'posts', label: 'Latest' },
          { id: 'media', label: 'Media' },
          { id: 'about', label: 'About' }
        ]}
      />
      <div className='border-t border-(--x-line)'>
        {tab === 'about' ? (
          <About community={community} mod={mod} />
        ) : (
          <>
            {member && tab === 'posts' && (
              <div className='border-b border-(--x-line)'>
                <ComposerForm composer={composer} variant='home' />
              </div>
            )}
            {busy && <Loading />}
            <Posts
              ids={list.filter((p) => tab === 'posts' || p.media.length > 0).map((p) => p.id)}
              mod={mod}
            />
            {!busy && !list.length && (
              <Empty title={member ? 'Start the conversation' : 'It’s quiet in here'}>
                {trouble ??
                  (member
                    ? 'Be the first to post. Members see it before anybody else.'
                    : 'Nobody has posted yet.')}
              </Empty>
            )}
            <div className='p-5'>
              <SimLine>Members of this Community are played by Claude.</SimLine>
            </div>
          </>
        )}
      </div>
      <Editor open={editing} onClose={() => setEditing(false)} community={community} />
    </>
  );
}

/** Moderators can take a post off the Community. */
function Posts({ ids, mod }: { ids: Id[]; mod: boolean }): React.JSX.Element {
  const { confirm } = useActions();
  const me = useMyId();
  if (!mod) return <PostList ids={ids} />;
  return (
    <>
      {ids.map((id) => (
        <div key={id}>
          <PostList ids={[id]} />
          {storedPost(id)?.authorId !== me && (
            <div className='relative -mt-px border-b border-(--x-line) bg-(--x-bg) pb-2.5 pl-16'>
              <button
                type='button'
                className='text-[13px] text-(--x-dim) hover:text-(--x-danger) hover:underline'
                onClick={() =>
                  confirm({
                    title: 'Remove this post?',
                    text: 'It disappears from the Community. Its author will know that a moderator removed it.',
                    confirm: 'Remove',
                    danger: true,
                    run: () => removeFromCommunity(id)
                  })
                }
              >
                Remove from Community
              </button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function About({ community, mod }: { community: Community; mod: boolean }): React.JSX.Element {
  const me = useMyId();
  const { confirm } = useActions();
  const members = useMemo(
    () => Object.keys({ ...community.mine, ...community.named }).filter((id) => !community.mods.includes(id)),
    [community]
  );
  const waiting = Object.keys(community.requests).filter((id) => id !== me);
  return (
    <>
      <Section title='Community info'>
        <ul className='flex flex-col gap-3 px-4 py-2'>
          <li className='flex gap-3'>
            <Icon name={community.access === 'open' ? 'globe' : 'lock'} size={20} className='shrink-0' />
            {community.access === 'open'
              ? 'Anyone can join and read.'
              : 'Moderators approve every new member. Anyone can read.'}
          </li>
          <li className='flex gap-3'>
            <Icon name='calendar' size={20} className='shrink-0' /> Created {shortDate(community.createdAt)}
          </li>
          {community.credit && (
            <li className='flex gap-3'>
              <Icon name='image' size={20} className='shrink-0' /> Photo: {community.credit}
            </li>
          )}
        </ul>
      </Section>
      {community.rules.length > 0 && (
        <Section title='Rules'>
          <ol className='flex flex-col gap-3 px-4 py-2'>
            {community.rules.map((rule, i) => (
              <li key={rule} className='flex items-start gap-3'>
                <span className='grid size-7 shrink-0 place-items-center rounded-full bg-(--x-field) text-[14px] font-bold'>
                  {i + 1}
                </span>
                <span className='pt-1'>{rule}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}
      {mod && waiting.length > 0 && (
        <Section title={`Requests (${waiting.length})`}>
          {peopleOf(waiting).map((account) => (
            <UserCell
              key={account.id}
              account={account}
              bio
              action={
                <span className='flex gap-2'>
                  <XButton
                    size='sm'
                    look='outline'
                    onClick={() => answerMember(community.id, account.id, false)}
                  >
                    Decline
                  </XButton>
                  <XButton size='sm' onClick={() => answerMember(community.id, account.id, true)}>
                    Accept
                  </XButton>
                </span>
              }
            />
          ))}
        </Section>
      )}
      <Section title='Moderators'>
        {peopleOf(community.mods).map((account) => (
          <UserCell
            key={account.id}
            account={account}
            action={
              community.mods[0] === me && account.id !== me ? (
                <XButton size='sm' look='outline' onClick={() => setMod(community.id, account.id, false)}>
                  Remove role
                </XButton>
              ) : undefined
            }
          />
        ))}
      </Section>
      <Section title='Members'>
        {peopleOf(members.slice(0, 60)).map((account) => (
          <UserCell
            key={account.id}
            account={account}
            action={
              mod && account.id !== me ? (
                <XMenu
                  label={`Moderate @${account.handle}`}
                  align='end'
                  trigger={
                    <IconButton label={`Moderate @${account.handle}`}>
                      <Icon name='more' />
                    </IconButton>
                  }
                  items={[
                    {
                      label: 'Make moderator',
                      icon: <Icon name='userPlus' size={18} />,
                      onSelect: () => setMod(community.id, account.id, true)
                    },
                    {
                      label: 'Remove from Community',
                      icon: <Icon name='block' size={18} />,
                      danger: true,
                      onSelect: () =>
                        confirm({
                          title: `Remove @${account.handle}?`,
                          text: 'They can’t come back unless you change your mind.',
                          confirm: 'Remove',
                          danger: true,
                          run: () => removeMember(community.id, account.id)
                        })
                    }
                  ]}
                />
              ) : undefined
            }
          />
        ))}
        {!members.length && (
          <p className='px-4 py-3 text-(--x-dim)'>No members yet besides the moderators.</p>
        )}
      </Section>
    </>
  );
}

function Editor({
  open,
  onClose,
  community,
  onSaved
}: {
  open: boolean;
  onClose: () => void;
  community?: Community;
  onSaved?: (id: Id) => void;
}): React.JSX.Element {
  return (
    <XDialog open={open} onClose={onClose} label='Community' className='flex max-h-[90cqh] flex-col'>
      {open && <EditorForm onClose={onClose} community={community} onSaved={onSaved} />}
    </XDialog>
  );
}
function EditorForm({
  onClose,
  community,
  onSaved
}: {
  onClose: () => void;
  community?: Community;
  onSaved?: (id: Id) => void;
}): React.JSX.Element {
  const [form, setForm] = useState<CommunityForm>({
    name: community?.name ?? '',
    purpose: community?.purpose ?? '',
    rules: community?.rules ?? ['Be kind and respectful.', 'Keep posts on topic.'],
    access: community?.access ?? 'open',
    bannerUrl: community?.bannerUrl
  });
  const [error, setError] = useState<string>();
  const change = (patch: Partial<CommunityForm>): void => {
    setForm({ ...form, ...patch });
    setError(undefined);
  };
  const save = (): void => {
    if (community) {
      updateCommunity(community.id, { ...form, rules: form.rules.map((r) => r.trim()).filter(Boolean) });
      return onClose();
    }
    const made = createCommunity(form);
    if (typeof made === 'string') return setError(made);
    onClose();
    onSaved?.(made.id);
  };
  return (
    <>
      <DialogHeader title={community ? 'Edit Community' : 'Create a Community'} onClose={onClose}>
        <XButton size='sm' onClick={save} disabled={!form.name.trim() || !form.purpose.trim()}>
          {community ? 'Save' : 'Create'}
        </XButton>
      </DialogHeader>
      <div className='flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4'>
        <Field
          label='Community name'
          value={form.name}
          onText={(name) => change({ name })}
          counter={30}
          error={error}
        />
        <Field
          label='Community purpose'
          value={form.purpose}
          onText={(purpose) => change({ purpose })}
          counter={160}
          rows={2}
        />
        <div>
          <b>Who can join</b>
          <div className='mt-2 flex gap-2'>
            <Chip on={form.access === 'open'} onClick={() => change({ access: 'open' })}>
              Anyone
            </Chip>
            <Chip on={form.access === 'approval'} onClick={() => change({ access: 'approval' })}>
              Only people we approve
            </Chip>
          </div>
        </div>
        <div className='flex flex-col gap-3'>
          <b>Rules</b>
          {form.rules.map((rule, i) => (
            <span key={i} className='flex items-start gap-1'>
              <Field
                label={`Rule ${i + 1}`}
                value={rule}
                onText={(text) => change({ rules: form.rules.map((r, n) => (n === i ? text : r)) })}
                counter={100}
                className='flex-1'
              />
              <IconButton
                label={`Remove rule ${i + 1}`}
                className='mt-3'
                onClick={() => change({ rules: form.rules.filter((_, n) => n !== i) })}
              >
                <Icon name='close' size={18} />
              </IconButton>
            </span>
          ))}
          {form.rules.length < 8 && (
            <XButton
              look='text'
              className='w-fit px-0!'
              onClick={() => change({ rules: [...form.rules, ''] })}
            >
              Add a rule
            </XButton>
          )}
        </div>
        <XButton
          look='outline'
          className='w-fit'
          onClick={() =>
            void pickFile({ accept: 'image/*', title: 'Choose a banner' }).then(
              (file) => file && change({ bannerUrl: file.url })
            )
          }
        >
          {form.bannerUrl ? 'Change the banner' : 'Add a banner'}
        </XButton>
      </div>
    </>
  );
}
