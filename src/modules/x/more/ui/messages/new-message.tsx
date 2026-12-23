import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import {
  canMessage,
  conversationId,
  findOnX,
  listed,
  startConversation,
  startGroup,
  useConversations,
  useFollowList,
  useMyId,
  useSuggestions,
  useWhoToFollow,
  useXAccount
} from '../../../engine';
import { accountById, localAccount } from '../../../engine';
import {
  AvatarImage,
  Icon,
  IconButton,
  Loading,
  NameBadges,
  to,
  useActions,
  useNav,
  XButton
} from '../../../ui';
import type { StoredAccount } from '../../../engine';
import type { Id } from '@/contracts/common';

/** Picks who to write to. One person opens their chat, several make a group. */
export function NewMessage({
  toHandle,
  text,
  postId
}: {
  toHandle?: string;
  text?: string;
  postId?: Id;
}): React.JSX.Element | null {
  const { navigate, close } = useNav();
  const { toast } = useActions();
  const me = useMyId();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<StoredAccount[]>([]);
  const [looking, setLooking] = useState(!!toHandle);
  const { inbox } = useConversations();
  const following = useFollowList(me, 'following');
  const suggestions = useSuggestions(query);
  const wellKnown = useWhoToFollow(12);

  const open = (people: StoredAccount[]): void => {
    if (!me || !people.length) return;
    const params = new URLSearchParams();
    if (text) params.set('text', text);
    if (postId) params.set('post', postId);
    const extra = params.size ? `?${params}` : '';
    if (people.length === 1) {
      const [person] = people;
      const allowed = canMessage(me, person.id);
      if (!allowed.ok) return toast(allowed.message);
      startConversation(me, person.id);
      return navigate(to.conversation(conversationId(me, person.id)) + extra, { replace: true });
    }
    navigate(
      to.conversation(
        startGroup(
          me,
          people.map(({ id }) => id)
        ).id
      ) + extra,
      { replace: true }
    );
  };

  useEffect(() => {
    if (!toHandle) return;
    let gone = false;
    void (async () => {
      const known = localAccount(toHandle);
      const { account, why } = known ? { account: known, why: '' } : await findOnX(toHandle);
      if (gone) return;
      setLooking(false);
      const person = accountById(account?.id);
      if (!person) {
        // It stays in the search, where "Find on X" tries again.
        setQuery(toHandle);
        return toast(why);
      }
      if (me && canMessage(me, person.id).ok) open([person]);
      else setQuery(person.handle);
    })();
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toHandle]);

  const people = useMemo(() => {
    const known = query.trim()
      ? suggestions.accounts
      : [
          ...inbox.flatMap(({ others }) => (others.length === 1 ? others : [])),
          ...following,
          ...wellKnown.filter(({ id }) => me && canMessage(me, id).ok)
        ];
    const seen = new Set<Id>([me ?? '']);
    return known.filter(({ id }) => !seen.has(id) && !!seen.add(id)).slice(0, 40);
  }, [query, suggestions, inbox, following, wellKnown, me]);
  const handle = /^@?(\w{2,15})$/.exec(query.trim())?.[1];
  // Whoever is known by name but was never looked at: a president is found as "trump", not as whoever has that username.
  const byName = query.trim() ? suggestions.handles.slice(0, 5) : [];
  const unknown =
    handle &&
    ![...byName, ...people.map((p) => p.handle)].some((one) => one.toLowerCase() === handle.toLowerCase());

  const bring = (wanted: string, pick: boolean): void => {
    setLooking(true);
    void findOnX(wanted).then(({ account, why }) => {
      setLooking(false);
      if (!account) return toast(why);
      if (!pick || !me || !canMessage(me, account.id).ok) return setQuery(account.handle);
      setChosen((all) => [...all.filter(({ id }) => id !== account.id), account].slice(0, 20));
      setQuery('');
    });
  };

  if (looking) return <Loading className='h-full' />;
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='flex h-[53px] shrink-0 items-center gap-4 px-2'>
        <IconButton label='Close' onClick={close} className='ml-1'>
          <Icon name='close' />
        </IconButton>
        <h1 className='flex-1 text-xl font-bold'>{postId ? 'Send post' : 'New chat'}</h1>
        <XButton size='sm' disabled={!chosen.length} onClick={() => open(chosen)} className='mr-2'>
          {chosen.length > 1 ? 'Create a group' : 'Next'}
        </XButton>
      </header>
      <label className='mx-4 flex h-10 shrink-0 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'>
        <Icon name='search' size={17} className='text-(--x-dim)' />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Search people'
          aria-label='Search people'
          autoComplete='off'
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
        />
      </label>
      {chosen.length > 0 && (
        <div className='flex flex-wrap gap-2 px-4 pt-3'>
          {chosen.map((person) => (
            <button
              key={person.id}
              type='button'
              aria-label={`Remove ${person.name}`}
              onClick={() => setChosen((all) => all.filter(({ id }) => id !== person.id))}
              className='flex items-center gap-1.5 rounded-full border border-(--x-line-strong) py-0.5 pr-2 pl-0.5 text-[14px] font-bold hover:bg-(--x-press)'
            >
              <AvatarImage account={person} size={24} /> {person.name}
              <Icon name='close' size={14} className='text-(--x-accent)' />
            </button>
          ))}
        </div>
      )}
      <div className='mt-2 min-h-0 flex-1 overflow-y-auto border-t border-(--x-line)'>
        {people.map((person) => (
          <Person
            key={person.id}
            person={person}
            chosen={chosen.some(({ id }) => id === person.id)}
            onPick={() =>
              setChosen((all) =>
                all.some(({ id }) => id === person.id)
                  ? all.filter(({ id }) => id !== person.id)
                  : [...all, person].slice(0, 20)
              )
            }
          />
        ))}
        {byName.map((one) => (
          <button
            key={one}
            type='button'
            className='flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-(--x-hover)'
            onClick={() => bring(one, true)}
          >
            <span className='grid size-10 shrink-0 place-items-center rounded-full border border-(--x-line-strong)'>
              <Icon name='user' size={18} />
            </span>
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-bold'>{listed(one)?.name ?? `@${one}`}</span>
              <span className='block truncate text-(--x-dim)'>@{one}</span>
            </span>
          </button>
        ))}
        {unknown && (
          <button
            type='button'
            className='flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-(--x-hover)'
            onClick={() => bring(handle, false)}
          >
            <span className='grid size-10 place-items-center rounded-full border border-(--x-line-strong)'>
              <Icon name='search' size={18} />
            </span>
            Find @{handle} on X
          </button>
        )}
        {!people.length && !byName.length && !unknown && (
          <p className='px-8 py-10 text-center text-(--x-dim)'>
            {query.trim() ? 'No people found.' : 'Search for a name or a username to start a chat.'}
          </p>
        )}
      </div>
    </div>
  );
}

function Person({
  person,
  chosen,
  onPick
}: {
  person: StoredAccount;
  chosen: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const me = useMyId();
  const account = useXAccount(person.id) ?? person;
  const can = me ? canMessage(me, account.id) : { ok: false as const, message: '' };
  return (
    <button
      type='button'
      disabled={!can.ok}
      aria-pressed={chosen}
      onClick={onPick}
      className={cn(
        'flex w-full items-center gap-3 px-4 py-3 text-left',
        can.ok ? 'hover:bg-(--x-hover)' : 'cursor-default'
      )}
    >
      <span className={cn(!can.ok && 'opacity-50')}>
        <AvatarImage account={account} size={40} />
      </span>
      <span className='min-w-0 flex-1'>
        <span className={cn('flex items-center gap-0.5 font-bold', !can.ok && 'opacity-60')}>
          <span className='truncate'>{account.name}</span>
          <NameBadges account={account} />
        </span>
        <span className='block truncate text-(--x-dim)'>@{account.handle}</span>
        {!can.ok && <span className='block text-[13px] leading-4 text-(--x-dim)'>{can.message}</span>}
      </span>
      {chosen && <Icon name='check' size={20} className='text-(--x-accent)' />}
    </button>
  );
}
