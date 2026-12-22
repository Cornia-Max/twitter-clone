import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Bell,
  ChevronDown,
  CircleHelp,
  Menu as MenuIcon,
  Plus,
  Search,
  Settings,
  SquareTerminal
} from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { signOut } from '@/world/accounts';
import { changeMerchant, stripe } from '../../engine/state';
import { RING, Toggle } from '../kit/controls';
import { dayTime } from '../kit/format';
import { MENU, MENU_ITEM } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { AccountMark } from './account-mark';
import { useDashboard } from './live';
import { GROUPS, MAIN } from './nav-items';
import { SearchBox } from './search';
import { Workbench } from './workbench/workbench';
import type { ReactNode } from 'react';

export function Side({ onGo }: { onGo?: () => void }): React.JSX.Element {
  const { path, go } = useNav();
  const { merchant } = useDashboard();
  const [first = ''] = parsePath(path).parts;
  const [open, setOpen] = useState<string[]>(() =>
    GROUPS.filter((g) => g.items.some((i) => i.match.includes(first))).map((g) => g.label)
  );
  const visit = (to: string): void => {
    go(to);
    onGo?.();
  };
  const row =
    'flex h-7 w-full items-center rounded-md text-left text-[14px] outline-none focus-visible:shadow-[0_0_0_1px_#a497fc,0_0_0_4px_#e0d9fb]';
  return (
    <nav aria-label='Main' className='no-scrollbar flex h-full flex-col overflow-y-auto px-[18px] pt-3 pb-4'>
      <Menu
        trigger={
          <button
            type='button'
            className={cn(
              '-ml-1 mb-[31px] flex h-8 max-w-full items-center gap-[7px] self-start rounded-md px-1 hover:bg-[#f5f6f8]',
              RING
            )}
          >
            <AccountMark merchant={merchant} />
            <span className='truncate text-[14px] font-semibold text-[#353a44]'>{merchant.name}</span>
          </button>
        }
        className={cn(MENU, 'w-60')}
        itemClassName='px-4 py-1.5 text-[#353a44] font-medium focus:bg-[#f5f6f8]'
        dividerClassName='my-2 h-px bg-[#ebeef1]'
        items={[
          { label: merchant.name, checked: true, onSelect: () => {}, description: merchant.id },
          'divider',
          {
            label: merchant.status === 'active' ? 'Account status' : 'Activate account',
            onSelect: () => visit(merchant.status === 'active' ? '/account/status' : '/account/onboarding')
          },
          { label: 'Settings', onSelect: () => visit('/settings') },
          { label: 'Start a new company with Atlas', onSelect: () => visit('/atlas') },
          'divider',
          { label: 'Sign out', onSelect: () => signOut('stripe') }
        ]}
      />
      {MAIN.map(({ label, to, match, icon: Icon }) => {
        const active = match.includes(first);
        return (
          <button
            key={to}
            type='button'
            aria-current={active ? 'page' : undefined}
            onClick={() => visit(to)}
            className={cn(
              row,
              'px-1',
              active ? 'font-semibold text-[#533afd]' : 'text-[#353a44] hover:text-[#533afd]'
            )}
          >
            <Icon
              size={16}
              strokeWidth={active ? 2 : 1.6}
              className={cn('mr-[10px] shrink-0', !active && 'text-[#596171]')}
            />
            {label}
          </button>
        );
      })}
      <p className='mt-7 mb-1 text-[12px] leading-6 text-[#596171]'>Products</p>
      {GROUPS.map(({ label, icon: Icon, items }) => {
        const expanded = open.includes(label);
        return (
          <div key={label}>
            <button
              type='button'
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? open.filter((x) => x !== label) : [...open, label])}
              className={cn(row, 'px-1 text-[#353a44] hover:text-[#533afd]')}
            >
              <Icon size={16} strokeWidth={1.6} className='mr-[10px] shrink-0 text-[#596171]' />
              <span className='flex-1'>{label}</span>
              <ChevronDown
                size={14}
                className={cn('text-[#596171] transition-transform', expanded && 'rotate-180')}
              />
            </button>
            {expanded &&
              items.map((item) => {
                const active = item.match.includes(first);
                return (
                  <button
                    key={item.to}
                    type='button'
                    aria-current={active ? 'page' : undefined}
                    onClick={() => visit(item.to)}
                    className={cn(
                      row,
                      'pl-[30px]',
                      active ? 'font-semibold text-[#533afd]' : 'text-[#353a44] hover:text-[#533afd]'
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
          </div>
        );
      })}
      <button
        type='button'
        onClick={() => visit(`${path.split('?')[0]}?workbench=overview`)}
        className={cn(row, 'mt-auto shrink-0 px-1 text-[#353a44] hover:text-[#533afd]')}
      >
        <SquareTerminal size={16} strokeWidth={1.6} className='mr-[10px] shrink-0 text-[#596171]' />
        Developers
      </button>
    </nav>
  );
}

function Notices(): React.JSX.Element {
  const { go } = useNav();
  const { notices } = stripe.use((s) => ({ notices: s.notices }));
  const unread = notices.some((n) => !n.read);
  return (
    <Menu
      align='end'
      onOpenChange={(open) => {
        if (!open) stripe.set((s) => s.notices.forEach((n) => (n.read = true)));
      }}
      trigger={
        <button
          type='button'
          aria-label={unread ? 'Notifications, unread' : 'Notifications'}
          className={cn(
            'relative grid size-7 place-items-center rounded-md text-[#474e5a] hover:bg-[#f5f6f8]',
            RING
          )}
        >
          <Bell size={17} strokeWidth={1.8} />
          {unread && <span className='absolute top-0.5 right-0.5 size-1.5 rounded-full bg-[#0073e6]' />}
        </button>
      }
      className={cn(MENU, 'w-[340px] py-0')}
    >
      {(close) => (
        <>
          <p className='border-b border-[#ebeef1] px-4 py-3 text-[14px] font-bold text-[#353a44]'>
            Notifications
          </p>
          {notices.length === 0 && (
            <p className='px-4 py-8 text-center text-[13px] text-[#6a7383]'>You have no notifications.</p>
          )}
          {notices.slice(0, 12).map((n) => (
            <button
              key={n.id}
              type='button'
              onClick={() => {
                close();
                go(n.path);
              }}
              className='block w-full border-b border-[#ebeef1] px-4 py-3 text-left last:border-0 hover:bg-[#f5f6f8]'
            >
              <span className='flex items-center gap-2 text-[14px] font-semibold text-[#353a44]'>
                {!n.read && <span className='size-1.5 shrink-0 rounded-full bg-[#0073e6]' />}
                {n.title}
              </span>
              <span className='line-clamp-2 text-[13px] leading-[18px] text-[#596171]'>{n.body}</span>
              <span className='text-[12px] text-[#818da0]'>{dayTime(n.at)}</span>
            </button>
          ))}
        </>
      )}
    </Menu>
  );
}

const CREATE: [string, string][] = [
  ['Invoice', '/invoices/create'],
  ['Subscription', '/subscriptions/create'],
  ['Product', '/products?create=1'],
  ['Payment link', '/payment-links/create'],
  ['Payment', '/payments?create=1'],
  ['Customer', '/customers?create=1']
];

/** Sidebar, top row and the developer panel around every page. */
export function Shell({ children }: { children: ReactNode }): React.JSX.Element {
  const { go, path } = useNav();
  const { live, merchant } = useDashboard();
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [route] = path.split('?');
  const workbench = new URLSearchParams(path.split('?')[1]).get('workbench');
  useEffect(() => void scroller.current?.scrollTo(0, 0), [route]);

  const setTest = (test: boolean): void => {
    if (!test && merchant.status !== 'active') return go('/account/onboarding');
    changeMerchant((m) => void (m.liveView = !test));
    if (
      /^\/(test\/)?(payments|customers|products|invoices|subscriptions|payouts|disputes|payment-links|meters|logs|events|coupons)\/./.test(
        route
      )
    )
      go(`/${route.replace(/^\/test/, '').split('/')[1]}`, { replace: true });
  };
  const icon = cn(
    'grid size-7 shrink-0 place-items-center rounded-md text-[#474e5a] hover:bg-[#f5f6f8]',
    RING
  );

  return (
    <div className='light @container/shell relative flex h-full flex-col overflow-hidden bg-white font-sans text-[#353a44]'>
      {!live && (
        <div className='relative flex h-7 shrink-0 items-center justify-center bg-[#ed6704] px-3 text-[12px] font-semibold text-white'>
          <span className='truncate'>You’re using test data. Payments here move no money.</span>
          {merchant.status !== 'active' && (
            <button
              type='button'
              onClick={() => go('/account/onboarding')}
              className='ml-2 shrink-0 underline'
            >
              Activate
            </button>
          )}
        </div>
      )}
      <div className='flex min-h-0 flex-1'>
        <aside className='hidden w-[212px] shrink-0 border-r border-[#ebeef1] @5xl/shell:block'>
          <Side />
        </aside>
        <div className='flex min-w-0 flex-1 flex-col'>
          <div className='flex h-14 shrink-0 items-center gap-2 px-4 @3xl/shell:px-8 @5xl/shell:px-[38px]'>
            <button
              type='button'
              aria-label='Open menu'
              onClick={() => setDrawer(true)}
              className={cn(icon, '-ml-1.5 @5xl/shell:hidden')}
            >
              <MenuIcon size={20} />
            </button>
            <button
              type='button'
              aria-label='Search'
              onClick={() => setSearching(true)}
              className={cn(icon, '@2xl/shell:hidden')}
            >
              <Search size={18} />
            </button>
            <button
              type='button'
              onClick={() => setSearching(true)}
              className={cn(
                'hidden h-[34px] w-full max-w-[505px] items-center gap-2 rounded-md bg-[#f5f6f8] px-2.5 text-left text-[14px] text-[#6a7383] @2xl/shell:flex',
                RING
              )}
            >
              <Search size={14} strokeWidth={2.4} className='text-[#474e5a]' />
              Search
            </button>
            <div className='ml-auto flex items-center gap-1.5 @2xl/shell:gap-2.5'>
              <label className='flex cursor-pointer items-center gap-2 text-[14px] font-medium whitespace-nowrap text-[#596171]'>
                <span className='hidden @lg/shell:inline'>Test mode</span>
                <Toggle on={!live} onChange={setTest} label='Test mode' tone='#ed6704' />
              </label>
              <button
                type='button'
                aria-label='Help'
                title='Help'
                onClick={() => go('/support')}
                className={cn(icon, 'hidden @lg/shell:grid')}
              >
                <CircleHelp size={17} strokeWidth={1.8} />
              </button>
              <Notices />
              <button
                type='button'
                aria-label='Settings'
                title='Settings'
                onClick={() => go('/settings')}
                className={icon}
              >
                <Settings size={17} strokeWidth={1.8} />
              </button>
              <Menu
                align='end'
                trigger={
                  <button
                    type='button'
                    aria-label='Create'
                    className={cn(
                      'ml-1 grid size-[19px] shrink-0 place-items-center rounded-full bg-[#675dff] text-white hover:bg-[#533afd]',
                      RING
                    )}
                  >
                    <Plus size={13} strokeWidth={3} />
                  </button>
                }
                className={MENU}
                itemClassName={MENU_ITEM}
                items={CREATE.map(([label, to]) => ({ label, onSelect: () => go(to) }))}
              />
            </div>
          </div>
          <main ref={scroller} className='@container/page min-h-0 flex-1 overflow-y-auto'>
            <div className='mx-auto w-full max-w-[1280px] px-4 pt-2 pb-16 @3xl/page:px-8 @5xl/page:px-[38px]'>
              {children}
            </div>
          </main>
        </div>
      </div>
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Menu'
        placement='left'
        backdropClassName='bg-[#6b7c93]/50'
        className='light h-full w-[260px] bg-white font-sans shadow-xl'
      >
        <Side onGo={() => setDrawer(false)} />
      </Dialog>
      <SearchBox open={searching} onClose={() => setSearching(false)} />
      {workbench && <Workbench tab={workbench} onClose={() => go(route, { replace: true })} />}
    </div>
  );
}
