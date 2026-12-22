import cn from 'clsx';
import { ArrowDownUp, Bell, House, Nfc, UserRound } from 'lucide-react';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { useAccount } from '@/world/accounts';
import { openPayPal, payPalAccount } from '../../engine/paypal';
import { bank } from '../../engine/state';
import styles from '../bank.module.css';
import { useMoney } from '../kit/hooks';
import { Auth } from './auth';
import { display, Monogram, Nav, Note, Page, Pill, useNav } from './kit';
import {
  AccountsTab,
  ActivityTab,
  AddMoney,
  HomeTab,
  Invoices,
  LinkScreen,
  NewCase,
  NewInvoice,
  RequestScreen,
  Resolution,
  SettingsTab,
  SubscriptionsTab,
  TaxDocuments,
  TransferScreen,
  TxnScreen
} from './screens';
import { PayPalMe, SendDone, SendFlow, SendTab } from './send';
import type { SurfaceProps } from '@/contracts/module';
import type { MoneyAccount } from '@/contracts/money';

const SECTIONS = [
  { path: '/accounts', label: 'Accounts' },
  { path: '/activity', label: 'Activity' },
  { path: '/subscriptions', label: 'Subscriptions' },
  { path: '/settings', label: 'Settings' }
];

function Shell({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const { path, navigate, surface } = useNav();
  const account = useAccount('paypal')!;
  const waiting = bank.use((s) => s.requests.some((r) => r.rail !== 'zelle' && r.status === 'open'));
  const root = path.split('?')[0];
  const section = SECTIONS.find((s) => s.path === root);
  const [first, ...rest] = account.displayName.split(' ');
  const title =
    root === '/send' ? 'Send' : section ? `${first} ${rest.at(-1)?.[0] ?? ''}.` : `Hello, ${first}`;
  const web = surface === 'web';
  const nav = [
    { path: '/', label: 'Home', icon: House, on: root === '/' },
    { path: '/send', label: 'Send', icon: ArrowDownUp, on: root === '/send' },
    { path: '/accounts', label: 'Account', icon: UserRound, on: !!section }
  ];
  return (
    <div className='relative flex h-full flex-col'>
      {web && (
        <header className='flex h-16 shrink-0 items-center gap-2 border-b border-[#e9ebf1] px-6'>
          <button
            type='button'
            onClick={() => navigate('/')}
            aria-label='PayPal home'
            className='mr-4 flex items-center gap-1.5'
          >
            <Monogram size={28} />
            <span
              className={cn(
                display,
                'hidden text-[23px] leading-none font-extrabold tracking-[-0.04em] text-[#002992] @2xl:inline'
              )}
            >
              PayPal
            </span>
          </button>
          {nav.map((n) => (
            <button
              key={n.path}
              type='button'
              aria-current={n.on ? 'page' : undefined}
              onClick={() => navigate(n.path)}
              className={cn(
                'h-10 rounded-full px-4 text-[15px] font-medium',
                n.on ? 'bg-[#eceff6]' : 'text-[#5f6166] hover:bg-[#f6f7fb]'
              )}
            >
              {n.label}
            </button>
          ))}
        </header>
      )}
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className={cn('mx-auto px-4', root === '/' ? 'max-w-5xl' : 'max-w-xl')}>
          <div className='flex items-center gap-3 pt-5 pb-3'>
            <h1 className={cn(display, 'flex-1 text-[28px] leading-tight font-bold tracking-[-0.02em]')}>
              {title}
            </h1>
            <button
              type='button'
              aria-label='Requests and notifications'
              onClick={() => navigate('/activity')}
              className='relative flex size-11 items-center justify-center rounded-full bg-white shadow-[0_2px_14px_rgb(0_0_0/0.14)]'
            >
              <Bell className='size-5' strokeWidth={1.8} />
              {waiting && <span className='absolute top-2.5 right-3 size-2 rounded-full bg-[#0070e0]' />}
            </button>
            {!section && (
              <button type='button' aria-label='Settings' onClick={() => navigate('/settings')}>
                <Avatar src={account.avatarUrl} name={account.displayName} size={44} />
              </button>
            )}
          </div>
          {account.restriction && (
            <div className='pb-3'>
              <Note tone='bad'>
                Your account is limited: {account.restriction.reason}{' '}
                <button
                  type='button'
                  className='underline'
                  onClick={() =>
                    openApp('gmail', '/compose?to=service@paypal.com&subject=My%20limited%20account')
                  }
                >
                  Write to us
                </button>
              </Note>
            </div>
          )}
        </div>
        {section && (
          <div
            className='mx-auto flex max-w-xl overflow-x-auto px-2 pb-2 [scrollbar-width:none]'
            role='tablist'
          >
            {SECTIONS.map((s) => (
              <button
                key={s.path}
                type='button'
                role='tab'
                aria-selected={s === section}
                onClick={() => navigate(s.path, { replace: true })}
                className={cn(
                  'h-10 shrink-0 rounded-full px-3.5 text-[15px]',
                  s === section ? 'bg-[#eceff6] font-medium' : 'text-[#5f6166]'
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        {root === '/' ? (
          <HomeTab wallet={wallet} />
        ) : root === '/send' ? (
          <SendTab key={path} />
        ) : root === '/activity' ? (
          <ActivityTab wallet={wallet} />
        ) : root === '/subscriptions' ? (
          <SubscriptionsTab wallet={wallet} />
        ) : root === '/settings' ? (
          <SettingsTab />
        ) : (
          <AccountsTab wallet={wallet} />
        )}
      </div>
      {!web && (
        <nav className='pointer-events-none absolute inset-x-0 bottom-4 flex justify-center gap-2'>
          <div className='pointer-events-auto flex rounded-full bg-white/90 p-1 shadow-[0_6px_28px_rgb(0_0_0/0.2)] backdrop-blur'>
            {nav.map(({ path: to, label, icon: Icon, on }) => (
              <button
                key={to}
                type='button'
                aria-current={on ? 'page' : undefined}
                onClick={() => navigate(to, { replace: true })}
                className={cn(
                  'flex h-14 w-[74px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px]',
                  on && 'bg-[#e9ebf1]'
                )}
              >
                <Icon className='size-5.5' strokeWidth={1.9} />
                {label}
              </button>
            ))}
          </div>
          <button
            type='button'
            aria-label='Tap to pay'
            onClick={() => openApp('wallet')}
            className='pointer-events-auto flex size-16 items-center justify-center rounded-full bg-white/90 shadow-[0_6px_28px_rgb(0_0_0/0.2)] backdrop-blur'
          >
            <Nfc className='size-6' strokeWidth={2} />
          </button>
        </nav>
      )}
    </div>
  );
}

function Routes(): React.JSX.Element {
  const { path, navigate, host } = useNav();
  useMoney((s) => s.accounts);
  const wallet = payPalAccount() ?? openPayPal();
  const [, first, second, third] = path
    .split('?')[0]
    .split('/')
    .map((part) => decodeURIComponent(part));
  if (host === 'paypal.me' && first) return <PayPalMe slug={first} amount={second} />;
  if (!first || (!second && ['send', 'activity', 'accounts', 'subscriptions', 'settings'].includes(first)))
    return <Shell wallet={wallet} />;
  if (first === 'send' || first === 'request') {
    if (second === 'who') return <SendFlow key={path} mode={first} />;
    if (second === 'done') return <SendDone mode={first} />;
  }
  if (first === 'activity') return <TxnScreen key={second} id={second} />;
  if (first === 'requests' && second) return <RequestScreen key={second} id={second} />;
  if (first === 'accounts' && second === 'link') return <LinkScreen />;
  if (first === 'tax') return <TaxDocuments />;
  if (first === 'transfer') return <TransferScreen wallet={wallet} />;
  if (first === 'add') return <AddMoney />;
  if (first === 'invoices') return second === 'new' ? <NewInvoice /> : <Invoices />;
  if (first === 'resolution') return second === 'new' && third ? <NewCase txnId={third} /> : <Resolution />;
  return (
    <Page
      title='We cannot find this page'
      footer={<Pill onClick={() => navigate('/', { replace: true })}>Go home</Pill>}
    >
      <p className='text-[15px] text-[#5f6166]'>The link may be old.</p>
    </Page>
  );
}

export default function PayPal(props: SurfaceProps): React.JSX.Element {
  const account = useAccount('paypal');
  return (
    <Nav.Provider value={props}>
      <div className={cn('@container h-full', styles.paypal)}>{account ? <Routes /> : <Auth />}</div>
    </Nav.Provider>
  );
}
