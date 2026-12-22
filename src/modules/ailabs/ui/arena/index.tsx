import { useState } from 'react';
import cn from 'clsx';
import { History as HistoryIcon, Menu as MenuIcon, PanelLeft, Plus, Swords, Trophy } from 'lucide-react';
import { arena } from '../../engine/arena';
import { Button, RING, useSkin } from './kit';
import { ArenaLogo } from './logo';
import { Leaderboards } from './leaderboards';
import { MatchPage } from './match';
import { NewMatch } from './new-match';
import { VotesPage } from './votes';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';

function Side({ path, go }: { path: string; go: (to: string) => void }): React.JSX.Element {
  const { matches } = arena.use((s) => ({ matches: s.matches }));
  const list = Object.values(matches)
    .sort((a, b) => b.at - a.at)
    .slice(0, 60);
  const row = (to: string, name: string, icon: ReactNode, active: boolean): React.JSX.Element => (
    <button
      type='button'
      aria-current={active ? 'page' : undefined}
      onClick={() => go(to)}
      className={cn(
        'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] font-medium',
        RING,
        active ? 'bg-(--select)' : 'hover:bg-(--hover)'
      )}
    >
      {icon} {name}
    </button>
  );
  const icon = { size: 17, strokeWidth: 1.7 };
  return (
    <div className='flex h-full flex-col bg-(--side) p-2.5'>
      <button
        type='button'
        aria-label='Arena'
        onClick={() => go('/')}
        className={cn('mb-3 w-fit cursor-pointer rounded-md px-2 py-1.5', RING)}
      >
        <ArenaLogo />
      </button>
      <nav aria-label='Arena' className='grid gap-0.5'>
        {row('/', 'New Chat', <Plus {...icon} />, path === '/')}
        {row('/leaderboard', 'Leaderboard', <Trophy {...icon} />, path.startsWith('/leaderboard'))}
        {row('/votes', 'My Votes', <HistoryIcon {...icon} />, path === '/votes')}
      </nav>
      <div className='thin-scrollbar mt-5 min-h-0 flex-1 overflow-y-auto'>
        <h2 className='px-2.5 pb-1.5 text-xs text-(--faint)'>Recent</h2>
        {list.length ? (
          list.map((match) => (
            <button
              key={match.id}
              type='button'
              onClick={() => go(`/c/${match.id}`)}
              className={cn(
                'block h-8.5 w-full cursor-pointer truncate rounded-lg px-2.5 text-left text-[14px]',
                RING,
                path === `/c/${match.id}` ? 'bg-(--select)' : 'text-(--soft) hover:bg-(--hover)'
              )}
            >
              {match.rounds[0].prompt}
            </button>
          ))
        ) : (
          <p className='px-2.5 text-[13px] leading-5 text-(--soft)'>Your comparisons appear here.</p>
        )}
      </div>
      <p className='px-2.5 pt-3 text-xs leading-4 text-(--faint)'>
        In this world Claude writes every answer in the manner of the model. Real ratings are published by
        Arena.
      </p>
    </div>
  );
}

export default function Arena({ path: address, navigate }: SurfaceProps): React.JSX.Element {
  const skin = useSkin();
  const [drawer, setDrawer] = useState(false);
  const [folded, setFolded] = useState(false);
  const { pathname, searchParams } = new URL(address || '/', 'https://arena.ai');
  const path = pathname.replace(/\/$/, '') || '/';
  const go = (to: string): void => {
    setDrawer(false);
    navigate(to);
  };
  const [, page, a = '', b = ''] = path.split('/');
  const mode = searchParams.get('mode');
  return (
    <div className='@container/app h-full'>
      <div className={cn(skin, 'relative flex h-full overflow-hidden text-[14px] leading-5')}>
        {!folded && (
          <aside className='hidden w-60 shrink-0 border-r border-(--line) @3xl/app:block'>
            <Side path={path} go={go} />
          </aside>
        )}
        {drawer && (
          <div className='absolute inset-0 z-30 @3xl/app:hidden'>
            <button
              type='button'
              aria-label='Close menu'
              className='absolute inset-0 bg-black/40'
              onClick={() => setDrawer(false)}
            />
            <div role='dialog' aria-label='Menu' className='absolute inset-y-0 left-0 w-72 shadow-2xl'>
              <Side path={path} go={go} />
            </div>
          </div>
        )}
        <main className='flex min-w-0 flex-1 flex-col'>
          <header className='flex h-13 shrink-0 items-center gap-1 px-2.5'>
            <Button
              look='bare'
              aria-label='Open menu'
              className='px-2! @3xl/app:hidden'
              onClick={() => setDrawer(true)}
            >
              <MenuIcon size={19} />
            </Button>
            <Button
              look='bare'
              aria-label={folded ? 'Open sidebar' : 'Close sidebar'}
              className='hidden! px-2! @3xl/app:inline-flex!'
              onClick={() => setFolded(!folded)}
            >
              <PanelLeft size={18} strokeWidth={1.7} />
            </Button>
            <span className='@3xl/app:hidden'>
              <ArenaLogo />
            </span>
            <span className='flex-1' />
            {page !== 'leaderboard' && (
              <Button look='bare' onClick={() => go('/leaderboard')}>
                <Trophy size={16} strokeWidth={1.7} /> Leaderboard
              </Button>
            )}
            {page === 'leaderboard' && (
              <Button look='full' onClick={() => go('/')}>
                <Swords size={16} strokeWidth={1.7} /> Battle
              </Button>
            )}
          </header>
          {page === 'leaderboard' ? (
            <Leaderboards board={a} category={b} go={go} />
          ) : page === 'c' ? (
            <MatchPage id={a} go={go} />
          ) : page === 'votes' ? (
            <VotesPage go={go} />
          ) : (
            <NewMatch
              key={address}
              start={mode === 'direct' || mode === 'side' ? mode : 'battle'}
              query={searchParams.get('q') ?? ''}
              go={go}
            />
          )}
        </main>
      </div>
    </div>
  );
}
