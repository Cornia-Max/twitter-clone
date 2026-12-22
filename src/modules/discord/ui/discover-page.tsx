import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Search } from 'lucide-react';
import { openApp } from '@/os/api';
import { useNow, MINUTE } from '@/kernel/clock';
import { count } from '@/ui/format';
import { found, joinPublic, membersNow, onlineNow, serverIcon } from '../engine/catalogue';
import { discover, searchPublic } from '../engine/discover';
import { readServers, realServers, searchReal } from '../engine/real';
import { firstChannel } from '../engine/servers';
import { useMyServers } from '../engine/state';
import { CheckBadgeIcon, CompassIcon } from './icons';
import { Button, Empty, IconButton, SCROLL, useShell } from './kit';
import { troubleText } from './trouble';
import type { PublicServer } from '../engine/catalogue';
import type { RealServer } from '../engine/real';

const CATEGORIES = ['Science & Tech', 'Education', 'Entertainment', 'Gaming', 'Local'] as const;

export function Discover({ onBack }: { onBack?: () => void }): React.JSX.Element {
  const shell = useShell();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>();
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  const now = useNow(MINUTE);
  const joined = useMyServers();
  found.use((s) => s);
  useEffect(() => void readServers(), []);
  const real = searchReal(
    realServers.use((s) => s.byCode),
    query,
    category
  );
  const list = searchPublic(query, category).sort((a, b) => membersNow(b, now) - membersNow(a, now));
  const look = async (): Promise<void> => {
    if (!query.trim() || state === 'busy') return;
    setState('busy');
    const result = await discover(query.trim());
    setState(result.ok ? 'idle' : result.problem);
  };
  const trouble = state !== 'idle' && state !== 'busy' ? troubleText(state) : null;
  const enter = (entry: PublicServer): void => {
    const server = joinPublic(entry.id);
    if (server) shell.go(`/channels/${server.id}/${firstChannel(server)?.id ?? ''}`);
  };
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
        <CompassIcon className='mx-1 text-(--d-muted)' />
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
              onClick={() => setCategory(name)}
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
              if (!list.length) void look();
            }}
          >
            <Search size={18} className='text-[#6f707a]' />
            <input
              aria-label='Explore communities'
              placeholder='Explore communities'
              value={query}
              maxLength={80}
              onChange={(event) => (setQuery(event.target.value), setState('idle'))}
              className='h-full min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none'
            />
          </form>
        </div>
        {real.length > 0 && (
          <section aria-label='Servers of the real Discord'>
            <h2 className='mt-6 text-[20px] font-bold text-(--d-strong)'>On the real Discord</h2>
            <p className='mt-1 mb-4 text-[14px] text-(--d-subtle)'>
              Real servers and how many are in them now. Nobody can enter them from inside this world.
            </p>
            <div className='-mx-5 flex gap-4 overflow-x-auto px-5 pb-1 [scrollbar-width:none] @max-[44rem]:-mx-3 @max-[44rem]:px-3'>
              {real.map((server) => (
                <RealCard
                  key={server.code}
                  server={server}
                  onClick={() => shell.go(`/invite/${server.code}`)}
                />
              ))}
            </div>
          </section>
        )}
        <h2 className='mt-6 mb-4 text-[20px] font-bold text-(--d-strong)'>
          {query
            ? `${list.length} ${list.length === 1 ? 'community' : 'communities'} for "${query}"`
            : 'Featured Communities'}
        </h2>
        <div className='grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-4'>
          {list.map((entry) => (
            <Card
              key={entry.id}
              entry={entry}
              now={now}
              inside={joined.some(({ catalogueId }) => catalogueId === entry.id)}
              onClick={() => enter(entry)}
            />
          ))}
        </div>
        {query.trim() && (
          <div className='mt-8 flex flex-col items-center gap-3 text-center'>
            {!list.length && !trouble && (
              <Empty
                title='No results'
                text='No listed community matches. More of them exist than are featured here.'
              />
            )}
            {trouble && (
              <p role='alert' className='max-w-[420px] text-[14px] text-(--d-critical)'>
                {trouble.text}
              </p>
            )}
            <div className='flex gap-2'>
              {trouble?.settings && (
                <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
              )}
              <Button look='plain' busy={state === 'busy'} onClick={() => void look()}>
                {trouble ? 'Try Again' : 'Look for more communities'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function RealCard({ server, onClick }: { server: RealServer; onClick: () => void }): React.JSX.Element {
  return (
    <button
      type='button'
      className='flex w-[248px] shrink-0 flex-col overflow-hidden rounded-lg border border-(--d-line-muted) bg-(--d-high) text-left hover:shadow-[0_8px_16px_rgb(0_0_0/.24)]'
      onClick={onClick}
    >
      <span className='block h-[110px] w-full overflow-hidden bg-(--d-selected)'>
        {server.splash && (
          <img
            src={server.splash}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            className='size-full object-cover'
            onError={(event) => (event.currentTarget.style.display = 'none')}
          />
        )}
      </span>
      <span className='relative flex w-full flex-1 flex-col px-4 pt-8 pb-4'>
        {server.icon && (
          <img
            src={server.icon}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            className='absolute -top-6 left-3 size-12 rounded-[14px] border-4 border-(--d-high) bg-(--d-high)'
          />
        )}
        <span className='truncate text-[16px] font-semibold text-(--d-strong)'>{server.name}</span>
        <span className='mt-1 line-clamp-2 flex-1 text-[14px] leading-[18px] text-(--d-subtle)'>
          {server.description}
        </span>
        <Counts online={server.online} members={server.members} className='mt-3' />
      </span>
    </button>
  );
}

function Counts({
  online,
  members,
  className,
  children
}: {
  online: number;
  members: number;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className={cn('flex items-center gap-3 text-[12px] text-(--d-muted)', className)}>
      <span className='flex items-center gap-1'>
        <span className='size-2 rounded-full bg-(--d-online)' /> {count(online)} Online
      </span>
      <span className='flex items-center gap-1'>
        <span className='size-2 rounded-full bg-(--d-muted)' /> {count(members)} Members
      </span>
      {children}
    </span>
  );
}

function Card({
  entry,
  now,
  inside,
  onClick
}: {
  entry: PublicServer;
  now: number;
  inside: boolean;
  onClick: () => void;
}): React.JSX.Element {
  const icon = serverIcon(entry.icon);
  const art = serverIcon(['none', entry.icon[1]]);
  return (
    <button
      type='button'
      className='flex flex-col overflow-hidden rounded-lg border border-(--d-line-muted) bg-(--d-high) text-left transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-[0_8px_16px_rgb(0_0_0/.24)]'
      onClick={onClick}
    >
      <span
        className='relative block h-[143px] w-full overflow-hidden'
        style={{
          background: `linear-gradient(135deg, ${entry.icon[0]}, color-mix(in oklab, ${entry.icon[0]} 45%, #000))`
        }}
      >
        <img
          src={art}
          alt=''
          className='absolute -right-6 -bottom-10 size-[190px] rotate-[-8deg] opacity-25'
        />
      </span>
      <span className='relative flex flex-1 flex-col px-4 pt-8 pb-4'>
        <img
          src={icon}
          alt=''
          className='absolute -top-6 left-3 size-12 rounded-[14px] border-4 border-(--d-high)'
        />
        <span className='flex items-center gap-1 text-[16px] font-semibold text-(--d-strong)'>
          <CheckBadgeIcon size={16} className='shrink-0 text-(--d-positive)' />
          <span className='truncate'>{entry.name}</span>
        </span>
        <span className='mt-1 line-clamp-4 flex-1 text-[14px] leading-[18px] text-(--d-subtle)'>
          {entry.description}
        </span>
        <Counts online={onlineNow(entry, now)} members={membersNow(entry, now)} className='mt-4'>
          {inside && <span className='ml-auto font-semibold text-(--d-positive)'>Joined</span>}
        </Counts>
      </span>
    </button>
  );
}
