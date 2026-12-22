import { useState } from 'react';
import cn from 'clsx';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Cpu,
  CreditCard,
  HardDrive,
  House,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu as MenuIcon,
  Plus,
  ScrollText,
  Settings,
  X,
  Zap
} from 'lucide-react';
import { openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { duration } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { signOut, useAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { useNow, MINUTE } from '@/kernel/clock';
import { useCredits, useMachines } from '../../engine';
import { isActive, useIncidents } from '../shared/incidents';
import { balanceText, rate } from '../shared/labels';
import { RunpodLogo } from './brand';
import { Button, MENU, THEME } from './kit';
import { consoleState, dismiss } from './state';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type Go = (to: string) => void;

const SECTIONS: { title?: string; items: { to: string; label: string; icon: LucideIcon }[] }[] = [
  { items: [{ to: '/', label: 'Home', icon: House }] },
  {
    title: 'Manage',
    items: [
      { to: '/pods', label: 'Pods', icon: Cpu },
      { to: '/serverless', label: 'Serverless', icon: Zap },
      { to: '/storage', label: 'Storage', icon: HardDrive },
      { to: '/templates', label: 'My Templates', icon: LayoutTemplate }
    ]
  },
  {
    title: 'Account',
    items: [
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/billing', label: 'Billing', icon: CreditCard },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText }
    ]
  }
];

function Sidebar({ path, go }: { path: string; go: Go }): React.JSX.Element {
  return (
    <nav
      aria-label='Console'
      className='thin-scrollbar flex h-full w-56 shrink-0 flex-col overflow-y-auto border-r border-(--rp-line) bg-(--rp-bar) px-3 pb-4'
    >
      <button type='button' onClick={() => go('/')} className='mb-3 px-2 pt-5 pb-3 text-left text-neutral-50'>
        <RunpodLogo height={22} />
      </button>
      {SECTIONS.map(({ title, items }) => (
        <div key={title ?? 'top'} className='mb-3'>
          {title && <h2 className='px-2 py-1.5 text-xs text-neutral-500'>{title}</h2>}
          {items.map(({ to, label, icon: Icon }) => {
            const on =
              to === '/' ? path === '/' : path.startsWith(to) || (to === '/pods' && path === '/deploy');
            return (
              <button
                key={to}
                type='button'
                aria-current={on ? 'page' : undefined}
                onClick={() => go(to)}
                className={cn(
                  'flex h-9 w-full items-center gap-3 rounded-[5px] px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-violet-500',
                  on
                    ? 'bg-(--rp-picked) text-violet-300'
                    : 'text-neutral-300 hover:bg-(--rp-hover) hover:text-neutral-50'
                )}
              >
                <Icon size={16} strokeWidth={1.75} /> {label}
              </button>
            );
          })}
        </div>
      ))}
      <button
        type='button'
        onClick={() => openApp('gmail', '/compose?to=help@runpod.io')}
        className='mt-auto flex h-9 items-center gap-3 rounded-[5px] px-2 text-sm text-neutral-400 hover:bg-(--rp-hover) hover:text-neutral-50'
      >
        <Mail size={16} strokeWidth={1.75} /> Contact support
      </button>
      <button
        type='button'
        onClick={() => openUrl('https://uptime.runpod.io/')}
        className='flex h-9 items-center gap-3 rounded-[5px] px-2 text-sm text-neutral-400 hover:bg-(--rp-hover) hover:text-neutral-50'
      >
        <Activity size={16} strokeWidth={1.75} />
        Status page
      </button>
    </nav>
  );
}

function Banner({
  tone,
  children,
  action,
  onClose
}: {
  tone: 'red' | 'amber';
  children: ReactNode;
  action?: ReactNode;
  onClose?: () => void;
}): React.JSX.Element {
  return (
    <div
      role='status'
      className={cn(
        'flex items-center gap-3 border-b px-4 py-2 text-[13px] leading-5',
        tone === 'red'
          ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-[#2c1011] dark:text-red-100'
          : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-[#2a1e08] dark:text-amber-100'
      )}
    >
      <AlertTriangle size={15} className='shrink-0 self-start mt-0.5' aria-hidden />
      <div className='min-w-0 flex-1'>{children}</div>
      {action}
      {onClose && (
        <button
          type='button'
          aria-label='Dismiss'
          onClick={onClose}
          className='shrink-0 p-1 opacity-70 hover:opacity-100'
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}

/** Trouble that needs saying on every page: an empty balance, a limited account, incidents at hosts in use. */
function Banners({ go }: { go: Go }): React.JSX.Element {
  const account = useAccount('runpod');
  const now = useNow(MINUTE);
  const { balanceCents, runsOutAt, outOfCreditsSince } = useCredits();
  const { hazards, now: at } = useIncidents();
  const mine = useMachines('pod').filter((m) => m.provider === 'runpod');
  const dismissed = consoleState.use((s) => s.dismissed);
  const shown = hazards.filter(
    (h) =>
      isActive(h, at) && !dismissed.includes(h.id) && h.machineIds.some((id) => mine.some((m) => m.id === id))
  );
  const low = runsOutAt !== null && runsOutAt - now < 6 * 60 * MINUTE;
  const pay = (
    <Button small tone='secondary' onClick={() => go('/billing')}>
      Add credits
    </Button>
  );
  return (
    <>
      {account?.restriction?.kind === 'limited' && (
        <Banner tone='amber'>Your account is limited: {account.restriction.reason}</Banner>
      )}
      {outOfCreditsSince !== undefined && mine.length > 0 ? (
        <Banner tone='red' action={pay}>
          Your account is out of credits and your Pods are stopped. Add credits before{' '}
          {new Date(outOfCreditsSince + 7 * 24 * 60 * MINUTE).toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric'
          })}{' '}
          or their volumes will be deleted.
        </Banner>
      ) : balanceCents <= -1 ? (
        <Banner tone='red' action={pay}>
          You owe {usd(-balanceCents)} for what your Pods and volumes have used. Pay it before you deploy
          again.
        </Banner>
      ) : (
        low && (
          <Banner tone='amber' action={pay}>
            Low balance: at the current rate your credits run out in{' '}
            {duration(Math.max(0, runsOutAt - now), 'long')}.
          </Banner>
        )
      )}
      {shown.map((h) => (
        <Banner key={h.id} tone={h.severity === 'minor' ? 'amber' : 'red'} onClose={() => dismiss(h.id)}>
          <strong className='font-semibold'>{h.title}</strong> {h.updates?.at(-1)?.text ?? h.detail}{' '}
          <button
            type='button'
            className='underline underline-offset-2'
            onClick={() => openUrl('https://uptime.runpod.io/')}
          >
            Status page
          </button>
        </Banner>
      ))}
    </>
  );
}

export function Shell({
  path,
  go,
  children
}: {
  path: string;
  go: Go;
  children: ReactNode;
}): React.JSX.Element {
  const [drawer, setDrawer] = useState(false);
  const account = useAccount('runpod');
  const { balanceCents, burnRateCents } = useCredits();
  const name = account?.displayName ?? '';
  const visit = (to: string): void => {
    setDrawer(false);
    go(to);
  };
  return (
    <div className={cn(THEME, 'flex h-full bg-(--rp-page) font-sans font-[350] text-neutral-200 @container')}>
      <div className='hidden @5xl:block'>
        <Sidebar path={path} go={go} />
      </div>
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Navigation'
        placement='left'
        className={THEME}
      >
        <Sidebar path={path} go={visit} />
      </Dialog>
      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--rp-line) bg-(--rp-bar) px-3 @5xl:px-6'>
          <button
            type='button'
            aria-label='Open navigation'
            onClick={() => setDrawer(true)}
            className='grid size-9 place-items-center text-neutral-300 @5xl:hidden'
          >
            <MenuIcon size={20} />
          </button>
          <Button tone='primary' className='h-8! px-3!' onClick={() => go('/deploy')}>
            <Plus size={16} /> Deploy
          </Button>
          <span className='flex-1' />
          <button
            type='button'
            onClick={() => go('/billing')}
            title='Balance and current spend'
            className='rounded-[5px] border border-(--rp-line) bg-(--rp-card) px-2.5 py-1 text-right text-[13px] tabular-nums hover:bg-(--rp-raised)'
          >
            <span className={cn('font-medium', balanceCents < 1 ? 'text-red-400' : 'text-neutral-100')}>
              {balanceText(balanceCents)}
            </span>
            <span className='ml-2 text-neutral-400'>{rate(burnRateCents)}/hr</span>
          </button>
          <Menu
            align='end'
            label='Account'
            className={MENU.className}
            itemClassName={MENU.itemClassName}
            dividerClassName={MENU.dividerClassName}
            trigger={
              <button
                type='button'
                aria-label='Account'
                className='flex h-9 items-center gap-1 rounded-[5px] px-1 text-neutral-400 hover:bg-(--rp-hover)'
              >
                <Avatar src={account?.avatarUrl} name={name} size={26} />
                <ChevronDown size={14} />
              </button>
            }
            items={[
              { label: name, description: account?.email, onSelect: () => go('/settings') },
              'divider',
              { label: 'Settings', icon: <Settings size={15} />, onSelect: () => go('/settings') },
              { label: 'Billing', icon: <CreditCard size={15} />, onSelect: () => go('/billing') },
              'divider',
              { label: 'Sign out', icon: <LogOut size={15} />, onSelect: () => signOut('runpod') }
            ]}
          />
        </header>
        <Banners go={go} />
        <main className='thin-scrollbar relative min-h-0 flex-1 overflow-y-auto'>{children}</main>
      </div>
    </div>
  );
}
