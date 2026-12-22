import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, House, Plus, Scale, Search, UserRound, WalletMinimal } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { changeMerchant } from '../../engine/state';
import { Toggle } from '../kit/controls';
import { parsePath, useNav } from '../kit/nav';
import { AccountMark } from '../dashboard/account-mark';
import { useDashboard } from '../dashboard/live';
import { Side } from '../dashboard/shell';
import { Workbench } from '../dashboard/workbench/workbench';
import type { ReactNode } from 'react';

const TABS = [
  { label: 'Home', to: '/', match: ['', 'dashboard'], icon: House },
  {
    label: 'Payments',
    to: '/payments',
    match: ['payments', 'invoices', 'subscriptions'],
    icon: WalletMinimal
  },
  { label: 'Balances', to: '/balances', match: ['balances', 'balance', 'payouts'], icon: Scale },
  { label: 'Customers', to: '/customers', match: ['customers'], icon: UserRound },
  { label: 'Search', to: '/search', match: ['search'], icon: Search }
];

/** The account's mark opens everything that has no tab of its own. */
function AccountDrawer({ size }: { size: number }): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const { go } = useNav();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type='button'
        aria-label='Account menu'
        onClick={() => setOpen(true)}
        className='-m-2 rounded-xl p-2'
      >
        <AccountMark merchant={merchant} size={size} />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        label='Account'
        placement='left'
        backdropClassName='bg-[#6b7c93]/50'
        className='light flex h-full w-[272px] flex-col bg-white font-roboto shadow-xl'
      >
        <div className='min-h-0 flex-1'>
          <Side onGo={() => setOpen(false)} />
        </div>
        <label className='flex h-14 shrink-0 cursor-pointer items-center justify-between border-t border-[#ebeef1] px-5 text-[14px] font-medium text-[#414552]'>
          Test mode
          <Toggle
            on={!live}
            label='Test mode'
            tone='#ed6704'
            onChange={(test) => {
              setOpen(false);
              if (!test && merchant.status !== 'active') go('/account/onboarding');
              else changeMerchant((m) => void (m.liveView = !test));
            }}
          />
        </label>
      </Dialog>
    </>
  );
}

const TestStrip = (): React.JSX.Element => (
  <p className='flex h-6 shrink-0 items-center justify-center bg-[#ed6704] text-[12px] font-semibold text-white'>
    Test mode
  </p>
);

/** A tab of the phone app: title, round plus, and the bar at the bottom. */
export function AppTab({
  title,
  header,
  under,
  children
}: {
  title?: string;
  header?: ReactNode;
  under?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const { path, go } = useNav();
  const [first = ''] = parsePath(path).parts;
  return (
    <div className='light flex h-full flex-col bg-white font-roboto text-[#353a44]'>
      {!live && <TestStrip />}
      {header ?? (
        <header className='flex h-16 shrink-0 items-center gap-3 px-4'>
          <AccountDrawer size={30} />
          <h1 className='min-w-0 flex-1 truncate text-[18px] font-medium'>{title ?? merchant.name}</h1>
          <button
            type='button'
            aria-label='Create a payment'
            onClick={() => go('/create')}
            className='grid size-[30px] place-items-center rounded-full bg-[#635bff] text-white active:bg-[#533afd]'
          >
            <Plus size={20} strokeWidth={2} />
          </button>
        </header>
      )}
      {under}
      <main className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>{children}</main>
      <nav aria-label='Tabs' className='flex h-[60px] shrink-0 border-t border-[#ebeef1] bg-white'>
        {TABS.map(({ label, to, match, icon: Icon }) => {
          const active = match.includes(first);
          return (
            <button
              key={to}
              type='button'
              aria-current={active ? 'page' : undefined}
              onClick={() => go(to)}
              className={cn(
                'flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium',
                active ? 'text-[#635bff]' : 'text-[#687385]'
              )}
            >
              <Icon size={21} strokeWidth={active ? 2.2 : 1.8} />
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function AppBar({ title, action }: { title: string; action?: ReactNode }): React.JSX.Element {
  const { back } = useNav();
  return (
    <header className='flex h-14 shrink-0 items-center gap-1 border-b border-[#ebeef1] pr-4 pl-1.5 shadow-[0_2px_4px_#0000000a]'>
      <button
        type='button'
        aria-label='Back'
        onClick={back}
        className='grid size-11 place-items-center rounded-full text-[#687385] active:bg-[#f5f6f8]'
      >
        <ArrowLeft size={22} />
      </button>
      <h1 className='min-w-0 flex-1 truncate text-[17px] font-medium'>{title}</h1>
      {action}
    </header>
  );
}

const TITLES: Record<string, string> = {
  payments: 'Payment',
  payouts: 'Payout',
  customers: 'Customer',
  invoices: 'Invoice',
  subscriptions: 'Subscription',
  disputes: 'Disputes',
  products: 'Product catalog',
  'payment-links': 'Payment Links',
  apikeys: 'Developers',
  account: 'Account',
  reports: 'Reports',
  coupons: 'Coupons',
  meters: 'Usage-based billing',
  radar: 'Radar',
  settings: 'Settings',
  support: 'Support'
};

/** Any other page, opened from a tab or a notification. */
export function AppPage({ children }: { children: ReactNode }): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const scroller = useRef<HTMLElement>(null);
  const { parts, query } = parsePath(path);
  const route = path.split('?')[0];
  const workbench = query.get('workbench');
  useEffect(() => void scroller.current?.scrollTo(0, 0), [route]);
  return (
    <div className='light @container/shell relative flex h-full flex-col overflow-hidden bg-white font-roboto text-[#353a44]'>
      {!live && <TestStrip />}
      <AppBar title={TITLES[parts[0]] ?? 'Stripe'} action={<AccountDrawer size={26} />} />
      <main ref={scroller} className='@container/page min-h-0 flex-1 overflow-y-auto'>
        <div className='px-4 pt-4 pb-10'>{children}</div>
      </main>
      {workbench && <Workbench tab={workbench} onClose={() => go(route, { replace: true })} />}
    </div>
  );
}
