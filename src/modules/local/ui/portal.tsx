import { useCallback, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { signOut, useAccount } from '@/world/accounts';
import { insurer } from '../engine/insurance';
import { PROVIDERS } from '../engine/providers';
import { accountsAt, hall, local } from '../engine/state';
import {
  ArrangementPage,
  AutopayPage,
  BillPage,
  Bills,
  Overview,
  PayPage,
  UsagePage
} from './portal/account';
import { InsurancePage, PermitsPage } from './portal/civic';
import { OutagePage, SupportPage } from './portal/help';
import { Card, Frame } from './portal/look';
import { CodeLogin, Guest, Login, Register, Reset, serviceOf } from './portal/login';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';
import type { Provider } from '../engine/providers';
import type { Tab } from './portal/look';

const bare = (host: string): string => host.replace(/^www\./, '');

export function providerAt(host: string): Provider | undefined {
  const city = hall();
  return [...Object.values(PROVIDERS), ...Object.values(local.get().found), ...(city ? [city] : [])].find(
    ({ portal }) => bare(portal) === bare(host)
  );
}

/** Everything on the company's own website that is not the customer area is the real page. */
function RealPage({
  provider,
  path,
  navigate
}: Pick<SurfaceProps, 'path' | 'navigate'> & { provider: Provider }): React.JSX.Element {
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type !== 'mirror:navigate') return;
      const url = new URL(message.url);
      if (bare(url.host) === bare(provider.portal) && !message.newTab) navigate(url.pathname + url.search);
      else openUrl(url.href, { newTab: message.newTab });
    },
    [navigate, provider]
  );
  return (
    <LivePage
      key={path}
      url={`https://${provider.portal}${path}`}
      theme='light'
      onMessage={onMessage}
      className='size-full'
    />
  );
}

/** The customer area of whoever supplies the home, at the address where the real one is. */
export default function Portal({ host, path, navigate }: SurfaceProps): React.JSX.Element | null {
  const provider = providerAt(host);
  const [route, query = ''] = path.split('?');
  if (!provider) return null;
  const entry = provider.entry.replace(/\/$/, '');
  const own = route.replace(/\/$/, '') === entry || route.startsWith(`${entry}/`);
  if (!own && provider.portal.startsWith('www.'))
    return <RealPage provider={provider} path={path} navigate={navigate} />;
  const inner = (own ? route.slice(entry.length) : '').replace(/\/$/, '');
  return (
    <CustomerArea
      key={provider.id}
      provider={provider}
      inner={inner}
      query={new URLSearchParams(query)}
      go={(to) => navigate(to.startsWith('/en') ? to : `${entry}${to}` || '/')}
    />
  );
}

function CustomerArea({
  provider,
  inner,
  query,
  go
}: {
  provider: Provider;
  inner: string;
  query: URLSearchParams;
  go: (path: string) => void;
}): React.JSX.Element {
  const login = useAccount(serviceOf(provider));
  const state = local.use((s) => s);
  const accounts = accountsAt(provider.id, state);
  const [guest, setGuest] = useState('');
  const [picked, setPicked] = useState('');
  const isHall = provider.id === hall()?.id;
  const isInsurer = provider.id === insurer()?.id;
  const visible = login ? accounts : accounts.filter(({ number }) => number.replace(/\D/g, '') === guest);
  const account = visible.find(({ id }) => id === picked) ?? visible[0];
  const signedIn = !!login;
  const metered = !!account?.meter;
  const tabs: Tab[] = [
    { label: 'Overview', path: '/account' },
    ...(account
      ? [
          { label: 'Bills', path: '/account/bills' },
          { label: 'Pay', path: '/account/pay' },
          ...(metered ? [{ label: 'Usage', path: '/account/usage' }] : []),
          { label: 'AutoPay', path: '/account/autopay' },
          ...(account.kind === 'electricity' ? [{ label: 'Outages', path: '/account/outage' }] : [])
        ]
      : []),
    ...(isHall ? [{ label: 'Permits', path: '/account/permits' }] : []),
    ...(isInsurer ? [{ label: 'Policy', path: '/account/policy' }] : []),
    { label: 'Chat', path: '/account/support' }
  ];

  const page = (): React.JSX.Element => {
    if (inner === '/account/permits' && isHall) return <PermitsPage />;
    if (inner === '/account/policy' && isInsurer) return <InsurancePage />;
    if (inner === '/account/support') return <SupportPage provider={provider} />;
    if (!account)
      return isHall ? (
        <PermitsPage />
      ) : isInsurer ? (
        <InsurancePage />
      ) : (
        <Card title='No account'>
          <p>There is no active account under this login.</p>
        </Card>
      );
    const props = { account, go };
    const [, , section, id] = inner.split('/');
    switch (section) {
      case 'bills':
        return id ? <BillPage {...props} billId={id} /> : <Bills {...props} />;
      case 'pay':
        return (
          <PayPage key={account.id} {...props} billId={query.get('bill') ?? undefined} guest={!signedIn} />
        );
      case 'usage':
        return <UsagePage {...props} />;
      case 'autopay':
        return <AutopayPage key={account.id} {...props} />;
      case 'arrangement':
        return <ArrangementPage key={account.id} {...props} />;
      case 'outage':
        return <OutagePage {...props} />;
      default:
        return <Overview {...props} />;
    }
  };

  const body = (): React.JSX.Element => {
    if (inner === '/register') return <Register provider={provider} go={go} />;
    if (inner === '/reset') return <Reset provider={provider} go={go} />;
    if (inner === '/code') return <CodeLogin provider={provider} go={go} />;
    if (inner === '/guest' && !guest)
      return (
        <Guest
          provider={provider}
          onFound={(number) => {
            setGuest(number);
            go('/account/pay');
          }}
        />
      );
    if (!inner.startsWith('/account') && !signedIn) return <Login provider={provider} go={go} />;
    // A guest sees what there is to pay and nothing else.
    if (!signedIn && !(account && inner.startsWith('/account/pay')))
      return <Login provider={provider} go={go} />;
    return (
      <div className='mx-auto max-w-[1112px] px-4 py-7'>
        {visible.length > 1 && (
          <label className='mb-5 flex items-center gap-3 text-[15px]'>
            Account
            <select
              value={account?.id}
              onChange={(event) => setPicked(event.target.value)}
              className='h-10 rounded-(--btn-r) border border-(--line) bg-white px-3'
            >
              {visible.map(({ id, number, kind, status }) => (
                <option key={id} value={id}>
                  {number}, {kind}
                  {status === 'closed' ? ', closed' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {page()}
      </div>
    );
  };

  return (
    <Frame
      provider={provider}
      path={inner || '/account'}
      tabs={tabs}
      signedIn={signedIn}
      go={go}
      signOut={() => {
        signOut(serviceOf(provider));
        setGuest('');
        go('');
      }}
    >
      {body()}
    </Frame>
  );
}
