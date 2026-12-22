import { lazy, Suspense, useEffect, useRef } from 'react';
import { useSize } from '@/ui/gestures';
import { AppPage } from '../app/frame';
import { restrictionOf, useAccount } from '@/world/accounts';
import { playerName } from '@/world/player';
import { openMerchant } from '../../engine/account';
import { changeMerchant, useMerchant } from '../../engine/state';
import { Spinner } from '@/ui/spinner';
import { Banner, Empty, PageHead } from '../kit/layout';
import { A, NavProvider, parsePath, useNav } from '../kit/nav';
import { Login, Register, ResetPassword } from './auth';
import { DashboardProvider } from './live';
import { Shell } from './shell';
import type { SurfaceProps } from '@/contracts/module';
import type { ReactNode } from 'react';

const Home = lazy(() => import('./home'));
const Payments = lazy(() => import('./payments'));
const PaymentPage = lazy(() => import('./payment'));
const Balances = lazy(() => import('./balances'));
const PayoutPage = lazy(() => import('./payout'));
const Customers = lazy(() => import('./customers'));
const CustomerPage = lazy(() => import('./customer'));
const Products = lazy(() => import('./products'));
const ProductPage = lazy(() => import('./product'));
const Links = lazy(() => import('./links'));
const LinkEditor = lazy(() => import('./link-editor'));
const LinkPage = lazy(() => import('./link'));
const Subscriptions = lazy(() => import('./subscriptions'));
const SubscriptionPage = lazy(() => import('./subscription'));
const SubscriptionEditor = lazy(() => import('./subscription-editor'));
const Invoices = lazy(() => import('./invoices'));
const InvoicePage = lazy(() => import('./invoice'));
const InvoiceEditor = lazy(() => import('./invoice-editor'));
const Meters = lazy(() => import('./meters'));
const Disputes = lazy(() => import('./disputes'));
const DisputePage = lazy(() => import('./dispute'));
const Radar = lazy(() => import('./radar'));
const Reports = lazy(() => import('./reports'));
const Keys = lazy(() => import('./keys'));
const SettingsPage = lazy(() => import('./settings'));
const Onboarding = lazy(() => import('./onboarding'));
const Status = lazy(() => import('./status'));
const Support = lazy(() => import('./support'));
const Atlas = lazy(() => import('../atlas'));
const AppHome = lazy(() => import('../app/home'));
const AppPayments = lazy(() => import('../app/payments'));
const AppBalances = lazy(() => import('../app/balances'));
const AppCreate = lazy(() => import('../app/create'));
const AppSearch = lazy(() => import('../app/find').then((m) => ({ default: m.AppSearch })));
const AppCustomers = lazy(() => import('../app/find').then((m) => ({ default: m.AppCustomers })));

const Loading = (): React.JSX.Element => (
  <div className='grid h-full min-h-60 place-items-center text-[#675dff]'>
    <Spinner size={24} />
  </div>
);

/** Pages that cover the window, without navigation around them. */
function fullPage([section, id]: string[]): ReactNode {
  if (id === 'create' || id === 'edit') {
    if (section === 'invoices') return <InvoiceEditor />;
    if (section === 'subscriptions') return <SubscriptionEditor />;
    if (section === 'payment-links') return <LinkEditor />;
  }
  if (section === 'account' && id === 'onboarding') return <Onboarding />;
  if (section === 'atlas') return <Atlas />;
  return null;
}

/** The tabs of the phone app, which look different from the website. */
function appTab([section = 'dashboard', id]: string[], workbench: boolean): ReactNode {
  if (section === 'create') return <AppCreate kind={id} />;
  if (id || workbench) return null;
  if (section === 'dashboard') return <AppHome />;
  if (section === 'payments' || section === 'invoices' || section === 'subscriptions') return <AppPayments />;
  if (section === 'balances' || section === 'payouts') return <AppBalances />;
  if (section === 'customers') return <AppCustomers />;
  return section === 'search' ? <AppSearch /> : null;
}

function page([section = 'dashboard', id]: string[]): ReactNode {
  switch (section) {
    case 'dashboard':
      return <Home />;
    case 'payments':
    case 'activity':
      return id ? <PaymentPage key={id} id={id} /> : <Payments />;
    case 'balances':
    case 'balance':
      return <Balances />;
    case 'payouts':
      return id ? <PayoutPage key={id} id={id} /> : <Balances tab='Payouts' />;
    case 'customers':
      return id ? <CustomerPage key={id} id={id} /> : <Customers />;
    case 'products':
    case 'prices':
      return id ? <ProductPage key={id} id={id} /> : <Products />;
    case 'coupons':
      return <Products tab='coupons' />;
    case 'payment-links':
      return id ? <LinkPage key={id} id={id} /> : <Links />;
    case 'subscriptions':
      return id ? <SubscriptionPage key={id} id={id} /> : <Subscriptions />;
    case 'invoices':
      return id ? <InvoicePage key={id} id={id} /> : <Invoices />;
    case 'meters':
      return <Meters id={id} />;
    case 'disputes':
      return id ? <DisputePage key={id} id={id} /> : <Disputes />;
    case 'radar':
      return <Radar />;
    case 'reports':
      return <Reports />;
    case 'apikeys':
      return <Keys />;
    case 'settings':
      return <SettingsPage section={id} />;
    case 'account':
      return <Status />;
    case 'support':
      return <Support />;
    default:
      return (
        <>
          <PageHead title='Page not found' />
          <Empty title='We couldn’t find this page'>
            It may have moved. <A to='/dashboard'>Go to Home</A>
          </Empty>
        </>
      );
  }
}

/** Where a signed in user goes from a sign-in page. */
const home = (id?: string): string => (id === 'atlas' ? '/atlas' : '/dashboard');

/** /developers/keys, /webhooks, /logs/req_1 and /events open the developer panel over the page. */
function redirectOf([section, id, sub]: string[]): string | null {
  if (section === 'login' || section === 'register' || section === 'reset') return home(id);
  if (section === 'developers')
    return id === 'keys' || id === 'apikeys' ? '/apikeys' : `/dashboard?workbench=${id ?? 'overview'}`;
  if (section === 'webhooks') return `/dashboard?workbench=webhooks${id ? `&id=${id}` : ''}`;
  if (section === 'logs' || section === 'events')
    return `/dashboard?workbench=${section}${id ? `&id=${id}` : ''}`;
  if (section === 'workbench') return `/dashboard?workbench=${id ?? 'overview'}${sub ? `&id=${sub}` : ''}`;
  return null;
}

function Signed(): React.JSX.Element {
  const { path, go, app } = useNav();
  const frame = useRef<HTMLDivElement>(null);
  const { width } = useSize(frame);
  const merchant = useMerchant();
  const account = useAccount('stripe');
  const { parts, query } = parsePath(path);
  const testPath = parts[0] === 'test';
  const route = testPath ? parts.slice(1) : parts;
  const target = redirectOf(route);

  useEffect(() => {
    if (!merchant && account)
      openMerchant({ email: account.email ?? '', name: account.displayName || playerName() });
  }, [merchant, account]);
  useEffect(() => {
    if (testPath) {
      changeMerchant((m) => void (m.liveView = false));
      go(`/${route.join('/')}${query.size ? `?${query}` : ''}`, { replace: true });
    } else if (target) go(target, { replace: true });
    // Only when the address changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const ready = merchant && !testPath && !target;
  if (!ready || (app && !width))
    return (
      <div ref={frame} className='h-full'>
        <Loading />
      </div>
    );
  const phone = app && width < 640;
  const live = merchant.liveView && merchant.status === 'active';
  const cover = (phone && appTab(route, query.has('workbench'))) || fullPage(route);
  const Frame = phone ? AppPage : Shell;
  const restriction = restrictionOf('stripe');
  return (
    <div ref={frame} className='h-full'>
      <DashboardProvider value={{ live, merchant }}>
        <Suspense fallback={<Loading />}>
          {cover ? (
            <div className='light h-full overflow-hidden'>{cover}</div>
          ) : (
            <Frame>
              {restriction && (
                <Banner tone='red' title='Your access is restricted'>
                  {restriction.reason}
                </Banner>
              )}
              <Suspense fallback={<Loading />}>{page(route)}</Suspense>
            </Frame>
          )}
        </Suspense>
      </DashboardProvider>
    </div>
  );
}

function Gate(): React.JSX.Element {
  const { path } = useNav();
  const account = useAccount('stripe');
  const [first] = parsePath(path).parts;
  if (account) return <Signed />;
  if (first === 'register') return <Register />;
  if (first === 'reset') return <ResetPassword />;
  return <Login />;
}

export default function Dashboard(props: SurfaceProps): React.JSX.Element {
  return (
    <NavProvider surface={props}>
      <Gate />
    </NavProvider>
  );
}
