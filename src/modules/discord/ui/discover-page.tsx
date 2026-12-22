import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Search, X } from 'lucide-react';
import { openApp } from '@/os/api';
import { useNow, MINUTE } from '@/kernel/clock';
import { count } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { CATEGORIES, found, membersNow, onlineNow, serverArt, serverIcon } from '../engine/catalogue';
import { discover, searchPublic } from '../engine/discover';
import { findReal, knownReal } from '../engine/find';
import { LISTED } from '../engine/listed';
import { codeOf, realServers, wantCards } from '../engine/real';
import { useMyServers } from '../engine/state';
import { acceptInvite, enterEntry, goInside, REFUSALS } from './invites';
import { CompassIcon } from './icons';
import { Button, Empty, IconButton, SCROLL, useShell } from './kit';
import { troubleText } from './trouble';
import { ServerBadge, ServerIcon } from './user-bits';
import type { Category, PublicServer } from '../engine/catalogue';
import type { Step } from '../engine/find';
import type { RealServer } from '../engine/real';

/** One card: a server of the real Discord, by its code, or an invented community. Both look and work the same. */
interface Shown {
  key: string;
  name: string;
  code?: string;
  entry?: PublicServer;
}
const PAGE = 24;

/** The first of every category, then the second of every category …, so that the front page has something of everything. */
const FRONT = (() => {
  const shelves = CATEGORIES.map((name) => LISTED.filter(({ category }) => category === name));
  const longest = Math.max(...shelves.map(({ length }) => length));
  return Array.from({ length: longest }, (_, i) => shelves.flatMap((shelf) => shelf[i] ?? [])).flat();
})();

export function Discover({ onBack }: { onBack?: () => void }): React.JSX.Element {
  const shell = useShell();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>();
  const now = useNow(MINUTE);
  const joined = useMyServers();
  const [shownCount, setShownCount] = useState(PAGE);
  const [joining, setJoining] = useState<string | null>(null);
  const { servers } = found.use((s) => ({ servers: s.servers }));
  const { byCode } = realServers.use((s) => ({ byCode: s.byCode }));
  const words = query.trim();
  const search = useSearch(words);

  const list = useMemo((): Shown[] => {
    const invented = searchPublic(words, category)
      .filter(({ real }) => !real)
      .sort((a, b) => membersNow(b) - membersNow(a))
      .map((entry) => ({ key: entry.id, name: entry.name, entry }));
    if (words) {
      const known = knownReal(words)
        .filter(
          ({ code }) => !category || !LISTED.some((one) => one.code === code && one.category !== category)
        )
        .map(({ code, server }) => {
          const listed = LISTED.find((one) => one.code === code);
          return {
            key: server?.id ?? listed?.guildId ?? code,
            name: server?.name ?? listed?.name ?? code,
            code
          };
        });
      // What the search came up with may be called differently from what was typed: 'Zed Industries' for 'zed editor'.
      const extra = search.found
        .filter(({ id }) => !known.some(({ key }) => key === id))
        .map(({ id, name, code }) => ({ key: id, name, code }));
      return [...extra, ...known, ...invented];
    }
    const listed = (category ? LISTED.filter((one) => one.category === category) : FRONT).map(
      ({ guildId, name, code }) => ({ key: guildId, name, code })
    );
    const known = new Set(LISTED.map(({ guildId }) => guildId));
    // What the player found or entered before is in the list from then on.
    const own = servers
      .filter(({ real, category: its }) => real && !known.has(real.id) && (!category || its === category))
      .map(({ real, name }) => ({ key: real!.id, name, code: real!.code }));
    const all: Shown[] = [...listed, ...own];
    // Invented communities stand between the others.
    invented.forEach((entry, i) => all.splice(Math.min(all.length, 7 + i * 5), 0, entry));
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `byCode` and `servers` are read through the engine
  }, [words, category, servers, byCode, search.found]);

  const enter = async (item: Shown): Promise<void> => {
    if (joining) return;
    setJoining(item.key);
    const result = item.entry ? enterEntry(item.entry) : await acceptInvite(item.code ?? '');
    setJoining(null);
    if (result.ok) goInside(shell, result.path);
    else shell.toast(REFUSALS[result.why]);
  };
  const isIn = (item: Shown): boolean =>
    joined.some(({ catalogueId }) => catalogueId === (item.entry?.id ?? `real-${item.key}`));
  const visible = list.slice(0, shownCount);
  const invite = /discord(?:app)?\.(?:gg|com)\//i.test(words) ? codeOf(words) : null;
  const trouble = search.trouble ? troubleText(search.trouble) : null;
  return (
    <section aria-label='Discover' className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-1 border-b border-(--d-line-muted) px-2',
          shell.narrow ? 'h-14' : 'h-12'
        )}
      >
        {onBack && (
          <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        )}
        <CompassIcon className='mx-1 shrink-0 text-(--d-muted)' />
        <div className='flex gap-1 overflow-x-auto [scrollbar-width:none]'>
          {[undefined, ...CATEGORIES].map((name) => (
            <button
              key={name ?? 'all'}
              type='button'
              aria-pressed={category === name}
              className={cn(
                'h-8 shrink-0 rounded-lg px-3 text-[14px] font-medium',
                category === name
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-subtle) hover:bg-(--d-hover)'
              )}
              onClick={() => (setCategory(name), setQuery(''), setShownCount(PAGE))}
            >
              {name ?? 'Home'}
            </button>
          ))}
        </div>
      </header>
      <div className={cn('flex-1 p-5 pb-24 @max-[44rem]:p-3', SCROLL)}>
        <div className='relative overflow-hidden rounded-lg bg-[linear-gradient(120deg,#1b2b9b,#5865f2_55%,#a35bd9)] px-8 py-12 text-white @max-[44rem]:px-5 @max-[44rem]:py-8'>
          <h1 className='max-w-[560px] text-[40px] leading-[1.02] font-black tracking-[-.02em] uppercase @max-[44rem]:text-[28px]'>
            Find your community on Discord
          </h1>
          <p className='mt-3 text-[16px]'>
            From gaming, to music, to learning, there&apos;s a place for you.
          </p>
          <form
            className='mt-5 flex h-11 max-w-[540px] items-center rounded-lg bg-white pr-1 pl-3 text-[#28282d]'
            onSubmit={(event) => {
              event.preventDefault();
              if (invite) shell.go(`/invite/${encodeURIComponent(invite)}`);
              else search.start(list.some(({ code }) => code));
            }}
          >
            <Search size={18} className='text-[#6f707a]' />
            <input
              aria-label='Explore communities'
              placeholder='Any name, or an invite link'
              enterKeyHint='search'
              value={query}
              maxLength={120}
              onChange={(event) => (setQuery(event.target.value), setShownCount(PAGE))}
              className='h-full min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none'
            />
            {query && (
              <button
                type='button'
                aria-label='Clear search'
                className='grid size-9 place-items-center text-[#6f707a]'
                onClick={() => setQuery('')}
              >
                <X size={18} />
              </button>
            )}
          </form>
        </div>
        {invite ? (
          <div className='mt-8 flex justify-center'>
            <Button size='lg' onClick={() => shell.go(`/invite/${encodeURIComponent(invite)}`)}>
              Open Invite
            </Button>
          </div>
        ) : (
          <>
            <h2 className='mt-6 mb-4 text-[20px] font-bold text-(--d-strong)'>
              {words
                ? `${list.length} ${list.length === 1 ? 'community' : 'communities'} for "${words}"`
                : category
                  ? `Popular in ${category}`
                  : 'Featured Servers'}
            </h2>
            {search.none && (
              <p role='status' className='mb-4 text-[14px] text-(--d-subtle)'>
                {search.none}
              </p>
            )}
            {search.step && (
              <p role='status' className='mb-4 flex items-center gap-2.5 text-[14px] text-(--d-subtle)'>
                <Spinner size={18} /> {search.step}
              </p>
            )}
            <div className='grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-4'>
              {visible.map((item) => (
                <Card
                  key={item.key}
                  item={item}
                  real={item.code ? byCode[item.code.toLowerCase()] : undefined}
                  now={now}
                  inside={isIn(item)}
                  busy={joining === item.key}
                  onClick={() => void enter(item)}
                />
              ))}
            </div>
            {list.length > visible.length && (
              <More key={visible.length} onSeen={() => setShownCount(shownCount + PAGE)} />
            )}
            {words && !search.step && (
              <div className='mt-8 flex flex-col items-center gap-3 text-center'>
                {!list.length && !search.none && !trouble && (
                  <Empty title='No results yet' text='Not on this page. Search all of Discord for it.' />
                )}
                {trouble && (
                  <p role='alert' className='max-w-[420px] text-[14px] text-(--d-critical)'>
                    {trouble.text}
                  </p>
                )}
                <div className='flex flex-wrap justify-center gap-2'>
                  {trouble?.settings && (
                    <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
                  )}
                  {!search.searched && (
                    <Button onClick={() => search.start(false)}>Search all of Discord</Button>
                  )}
                  <Button look='plain' busy={search.inventing} onClick={() => void search.invent()}>
                    {trouble ? 'Try Again' : 'Look for smaller communities'}
                  </Button>
                </div>
              </div>
            )}
            <p className='mt-10 text-center text-[12px] text-(--d-muted)'>
              <SimMark provenance='simulated' className='mr-1.5' />
              Names, pictures and numbers are Discord&apos;s. Everybody you meet inside is played by AI.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

const NOTHING: RealServer[] = [];
const SAYS: Record<Step, (detail?: string) => string> = {
  codes: () => 'Asking Discord for a server of that name …',
  site: (detail) => `Looking for an invite on ${detail ?? 'their website'} …`,
  web: () => 'Searching the web for an invite …',
  claude: () => 'Asking around for an invite …'
};

/** A search beyond the list. Typing on ends it. */
function useSearch(words: string): {
  step: string | null;
  none: string | null;
  /** Real servers the search led to. */
  found: RealServer[];
  searched: boolean;
  inventing: boolean;
  trouble: string | null;
  start: (enough: boolean) => void;
  invent: () => Promise<void>;
} {
  const [state, setState] = useState<{
    words: string;
    step?: string;
    none?: string;
    found?: RealServer[];
    searched?: boolean;
    inventing?: boolean;
    trouble?: string;
  }>({ words: '' });
  const latest = useRef(words);
  useEffect(() => {
    latest.current = words;
  }, [words]);
  useEffect(
    () => () => {
      latest.current = '';
    },
    []
  );
  const mine = state.words === words ? state : { words };
  const put = (patch: Omit<typeof state, 'words'>): void =>
    setState((old) =>
      latest.current === words ? { ...(old.words === words ? old : {}), words, ...patch } : old
    );
  const invent = async (): Promise<void> => {
    put({ inventing: true, trouble: undefined });
    const result = await discover(words);
    put({ inventing: false, trouble: result.ok ? undefined : result.problem });
  };
  const start = (enough: boolean): void => {
    if (!words || mine.step || enough || mine.searched) return;
    put({ step: SAYS.codes(), none: undefined });
    void findReal(words, {
      onStep: (step, detail) => put({ step: SAYS[step](detail) }),
      alive: () => latest.current === words
    })
      .then((result) => {
        const none =
          'why' in result
            ? result.why === 'offline'
              ? REFUSALS.offline
              : `${result.org ?? `"${words}"`} has no public Discord server that anybody links to.`
            : undefined;
        put({
          step: undefined,
          none,
          found: result.found,
          searched: !('why' in result) || result.why === 'none'
        });
        // Without a server of its own there are still people who talk about it.
        if (
          'why' in result &&
          result.why === 'none' &&
          latest.current === words &&
          !searchPublic(words).length
        )
          void invent();
      })
      .catch(() => put({ step: undefined, none: REFUSALS.offline }));
  };
  return {
    step: mine.step ?? (mine.inventing ? 'Looking for communities about it …' : null),
    none: mine.none ?? null,
    found: mine.found ?? NOTHING,
    searched: !!mine.searched,
    inventing: !!mine.inventing,
    trouble: mine.trouble ?? null,
    start,
    invent
  };
}

/** Comes into view: the next cards are drawn. */
function More({ onSeen }: { onSeen: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  useEffect(() => {
    seen.current = onSeen;
  });
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && seen.current(), {
      rootMargin: '400px'
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className='h-10' />;
}

function Card({
  item,
  real,
  now,
  inside,
  busy,
  onClick
}: {
  item: Shown;
  real?: RealServer;
  now: number;
  inside: boolean;
  busy: boolean;
  onClick: () => void;
}): React.JSX.Element {
  const { entry, code } = item;
  const ref = useRef<HTMLButtonElement>(null);
  // Cards ask for their numbers when somebody sees them.
  useEffect(() => {
    if (!code || !ref.current) return;
    const observer = new IntersectionObserver(([seen]) => {
      if (seen.isIntersecting) wantCards([code.toLowerCase()]);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [code]);
  const name = real?.name ?? item.name;
  const description = real?.description ?? entry?.description;
  const picture = real?.splash ?? real?.banner;
  return (
    <button
      ref={ref}
      type='button'
      aria-busy={busy}
      className='relative flex flex-col overflow-hidden rounded-lg border border-(--d-line-muted) bg-(--d-high) text-left transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-[0_8px_16px_rgb(0_0_0/.24)]'
      onClick={onClick}
    >
      <span
        className={cn(
          'relative block h-[143px] w-full overflow-hidden bg-(--d-selected)',
          code && !real && 'animate-pulse'
        )}
        style={
          entry && {
            background: `linear-gradient(135deg, ${entry.icon[0]}, color-mix(in oklab, ${entry.icon[0]} 45%, #000))`
          }
        }
      >
        {entry ? (
          <img
            src={serverArt(entry)}
            alt=''
            className='absolute -right-6 -bottom-10 size-[190px] rotate-[-8deg] opacity-25'
          />
        ) : picture ? (
          <img
            src={picture}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            className='size-full object-cover'
            onError={(event) => (event.currentTarget.style.display = 'none')}
          />
        ) : (
          // Without a picture of its own Discord shows the icon, large and out of focus.
          real?.icon && (
            <img
              src={real.icon}
              alt=''
              loading='lazy'
              referrerPolicy='no-referrer'
              className='size-full scale-150 object-cover blur-xl'
            />
          )
        )}
        {busy && (
          <span className='absolute inset-0 grid place-items-center bg-black/50 text-white'>
            <Spinner size={28} />
          </span>
        )}
      </span>
      <span className='relative flex w-full flex-1 flex-col px-4 pt-8 pb-4'>
        <ServerIcon
          server={{ name, iconUrl: real?.icon ?? (entry && serverIcon(entry)) }}
          size={48}
          className='absolute -top-6 left-3 rounded-[14px] border-4 border-(--d-high) bg-(--d-high)'
        />
        <span className='flex w-full items-center gap-1 text-[16px] font-semibold text-(--d-strong)'>
          <ServerBadge of={real ?? (entry && { community: true })} />
          <span className='truncate'>{name}</span>
        </span>
        <span className='mt-1 line-clamp-4 min-h-9 flex-1 text-[14px] leading-[18px] text-(--d-subtle)'>
          {description}
        </span>
        <span className='mt-4 flex h-4 items-center gap-3 text-[12px] text-(--d-muted)'>
          {(real || entry) && (
            <>
              <span className='flex items-center gap-1'>
                <span className='size-2 rounded-full bg-(--d-online)' />
                {count(real?.online ?? (entry ? onlineNow(entry, now) : 0))} Online
              </span>
              <span className='flex items-center gap-1'>
                <span className='size-2 rounded-full bg-(--d-muted)' />
                {count(real?.members ?? (entry ? membersNow(entry, now) : 0))} Members
              </span>
            </>
          )}
          {inside && <span className='ml-auto font-semibold text-(--d-positive)'>Joined</span>}
        </span>
      </span>
    </button>
  );
}
