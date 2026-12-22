import { Suspense, useEffect, useState } from 'react';
import { restrictionOf, signOut, useAccount } from '@/world/accounts';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { SupportChat } from '../shared/chat';
import { readRoute, safeNext } from '../shared/route';
import { startTransfer, transferQuote } from '../shared/transfer';
import { SUPPORT } from './engine/support';
import { REGISTRAR, SERVICE } from './engine/state';
import { Button, Field, Input, Notice, PANEL, payLook, SHOP } from './kit';
import { MarketPage } from './market/market';
import { OffersPage } from './market/offers';
import { ControlPanel } from './panel/domain';
import { PanelFrame } from './panel/frame';
import { Dashboard, DomainListPage, ExpiringPage, OrdersPage, ProfilePage } from './panel/pages';
import { sectionAt, SHOP_PAGES } from './products/registry';
import { BeastMode } from './shop/beast';
import { Cart, Checkout, Confirmation, Steps } from './shop/checkout';
import { ShopFrame } from './shop/frame';
import { Home, Results } from './shop/search';
import { SignIn, SignUp } from './shop/sign-in';
import { Verify } from './shop/verify';
import { Whois } from './shop/whois';
import type { SurfaceProps } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';
import type { Go } from './shop/frame';

function TransferPage({ go }: { go: Go }): React.JSX.Element {
  const account = useAccount(SERVICE);
  const onFile = useMethodOnFile(SERVICE);
  const [name, setName] = useState('');
  const [quote, setQuote] = useState<Exclude<ReturnType<typeof transferQuote>, string>>();
  const [code, setCode] = useState('');
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <div className='mx-auto max-w-xl px-5 py-12'>
      <h1 className='text-3xl font-light text-(--muted)'>Transfer your domain to us</h1>
      <p className='mt-3 leading-7 text-(--muted)'>
        Unlock the domain at your present registrar and ask there for the auth code. The transfer includes one
        more year of registration and takes about five days.
      </p>
      {done ? (
        <div className='mt-6 grid gap-5'>
          <Notice kind='good'>
            The transfer of {quote?.domain.name} has started. Your old registrar writes to you; approve it
            there to finish at once.
          </Notice>
          <Button look='orange' className='h-11 justify-self-start' onClick={() => go(`${PANEL}/dashboard`)}>
            Go to dashboard
          </Button>
        </div>
      ) : (
        <form
          className='mt-6 grid gap-5'
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            if (!quote) {
              const found = transferQuote(name, REGISTRAR);
              return typeof found === 'string' ? setError(found) : setQuote(found);
            }
            if (!account) return go(`/myaccount/login/?next=${encodeURIComponent('/domains/transfer/')}`);
            if (!source) return;
            const problem = startTransfer(quote.domain.name, code, REGISTRAR, source);
            if (problem) setError(problem);
            else setDone(true);
          }}
        >
          <Field label='Domain'>
            {(id) => (
              <Input
                id={id}
                value={name}
                autoCapitalize='off'
                spellCheck={false}
                placeholder='example.com'
                onChange={(e) => {
                  setName(e.target.value);
                  setQuote(undefined);
                }}
              />
            )}
          </Field>
          {quote && (
            <>
              <Field label='Auth code'>
                {(id) => (
                  <Input
                    id={id}
                    value={code}
                    autoComplete='off'
                    spellCheck={false}
                    onChange={(e) => setCode(e.target.value)}
                  />
                )}
              </Field>
              <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
            </>
          )}
          {error && <Notice kind='error'>{error}</Notice>}
          <Button
            type='submit'
            look='orange'
            className='h-11'
            disabled={!name.trim() || (!!quote && (!code.trim() || !source))}
          >
            {quote ? `Pay ${usd(quote.cents)} and transfer` : 'Transfer'}
          </Button>
        </form>
      )}
    </div>
  );
}

function SupportPage(): React.JSX.Element {
  return (
    <div className='mx-auto max-w-2xl px-4 py-8'>
      <h1 className='text-3xl font-light text-(--muted)'>Live chat</h1>
      <p className='mt-2 mb-5 text-(--muted)'>We are here day and night.</p>
      <SupportChat
        desk={SUPPORT}
        className='h-[540px] rounded border border-(--line)'
        empty='Tell us your domain and what you would like to do.'
        placeholder='Type your message'
        look={{
          mine: 'bg-(--teal-ink) text-white',
          theirs: 'bg-(--panel)',
          field: 'rounded-[3px] border border-[#cccccc] focus:border-(--teal)',
          send: 'rounded-[3px] bg-(--orange) text-white',
          note: 'text-(--muted)'
        }}
      />
    </div>
  );
}

function Leave({ to, go }: { to: string; go: Go }): null {
  useEffect(() => go(to, { replace: true }));
  return null;
}

export default function Namecheap({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const { segments, query } = readRoute(path);
  const [first = '', second = '', third = '', fourth = ''] = segments.map((s) => s.toLowerCase());
  const go: Go = (to, options) => navigate(to, options);
  const panel = host.startsWith('ap.');
  const here = `${panel ? PANEL : SHOP}${path}`;
  const signIn = `${SHOP}/myaccount/login/?next=${encodeURIComponent(here)}`;

  const restriction = account ? restrictionOf(SERVICE) : null;
  if (restriction && restriction.kind !== 'limited' && (panel || first === 'cart'))
    return (
      <ShopFrame title='Account' go={(to, o) => go(to.startsWith('/') ? `${SHOP}${to}` : to, o)}>
        <div className='mx-auto max-w-xl px-5 py-12'>
          <Notice kind='error'>
            <b>Your account is {restriction.kind === 'banned' ? 'closed' : 'suspended'}.</b>{' '}
            {restriction.reason}
          </Notice>
          <div className='mt-5 flex gap-3'>
            <Button look='orange' onClick={() => go(`${SHOP}/support/live-chat/`)}>
              Contact support
            </Button>
            <Button onClick={() => signOut(SERVICE)}>Sign out</Button>
          </div>
        </div>
      </ShopFrame>
    );

  if (panel) {
    if (!account) return <Leave to={signIn} go={go} />;
    if (first === 'domains' && second === 'domaincontrolpanel')
      return (
        <PanelFrame place='list' title={`${third} | Namecheap`} go={go}>
          <ControlPanel key={third} name={third} tab={fourth} go={go} />
        </PanelFrame>
      );
    const section = sectionAt(path);
    if (section) {
      const Page = section.page;
      return (
        <PanelFrame place={section.id} title={`${section.label} | Namecheap`} go={go}>
          <Suspense fallback={null}>
            <Page
              segments={segments.slice(section.to.split('/').length - 1).map((s) => s.toLowerCase())}
              query={query}
              go={go}
            />
          </Suspense>
        </PanelFrame>
      );
    }
    if (first === 'domains')
      return (
        <PanelFrame place='list' title='Domain List | Namecheap' go={go}>
          <DomainListPage go={go} />
        </PanelFrame>
      );
    if (first === 'expiringproducts')
      return (
        <PanelFrame place='expiring' title='Expiring / Expired | Namecheap' go={go}>
          <ExpiringPage go={go} />
        </PanelFrame>
      );
    if (first === 'profile')
      return second === 'billing' ? (
        <PanelFrame place='orders' title='Orders | Namecheap' go={go}>
          <OrdersPage />
        </PanelFrame>
      ) : (
        <PanelFrame place='profile' title='Profile | Namecheap' go={go}>
          <ProfilePage key={account.id} />
        </PanelFrame>
      );
    return (
      <PanelFrame place='dashboard' title='Dashboard | Namecheap' go={go}>
        <Dashboard go={go} />
      </PanelFrame>
    );
  }

  const next = query.get('next') ?? '';
  // Only our own two hosts may be returned to.
  const target = [SHOP, PANEL].some((own) => next.startsWith(`${own}/`))
    ? next
    : safeNext(next, `${PANEL}/dashboard`);
  const page = (title: string, content: React.JSX.Element): React.JSX.Element => (
    <ShopFrame title={title} go={go}>
      {content}
    </ShopFrame>
  );
  if (first === 'domains' && second === 'transfer') return page('Domain Transfer', <TransferPage go={go} />);
  if (first === 'domains' && second === 'offers')
    return page('Your Offers', <OffersPage query={query} go={go} />);
  if (first === 'domains' && second === 'verify')
    return page('Contact Verification', <Verify code={query.get('code') ?? ''} go={go} />);
  if (first === 'domains' && second === 'whois')
    return page('WHOIS Lookup', <Whois key={query.get('name')} query={query.get('name') ?? ''} go={go} />);
  if (first === 'domains' && second === 'beast-mode')
    return page('Beast Mode', <BeastMode start={query.get('keywords') ?? ''} go={go} />);
  if (first === 'domains' && query.get('domain'))
    return page(
      'Domain Name Search',
      <Results key={query.get('domain')} query={query.get('domain')!} go={go} />
    );
  if (first === 'market')
    return page('Market', <MarketPage segments={segments.slice(1)} query={query} go={go} />);
  if (first === 'shoppingcart') return page('Shopping Cart', <Cart go={go} />);
  if (first === 'cart' && second === 'confirmation')
    return page('Purchase Summary', <Confirmation id={query.get('order') ?? ''} go={go} />);
  if (first === 'cart')
    return account
      ? page('Checkout', <Checkout go={go} />)
      : page(
          'Checkout',
          <div className='pt-8'>
            <Steps at={0} />
            <SignIn
              go={(to) => go(`${to}?next=${encodeURIComponent('/cart/checkout/')}`)}
              onDone={() => go('/cart/checkout/', { replace: true })}
            />
          </div>
        );
  if (first === 'myaccount') {
    if (account) return <Leave to={target} go={go} />;
    const Form = second === 'signup' ? SignUp : SignIn;
    return page(
      second === 'signup' ? 'Sign Up' : 'Sign In',
      <Form
        key={second}
        go={(to) => go(next ? `${to}?next=${encodeURIComponent(next)}` : to)}
        onDone={() => go(target, { replace: true })}
      />
    );
  }
  const at = segments.join('/').toLowerCase();
  const product = SHOP_PAGES.find((shop) => at === shop.at || at.startsWith(`${shop.at}/`));
  if (product) {
    const Page = product.page;
    return page(
      product.title,
      <Suspense fallback={null}>
        <Page segments={segments.slice(1).map((s) => s.toLowerCase())} query={query} go={go} />
      </Suspense>
    );
  }
  if (first === 'support') return page('Support', <SupportPage />);
  return page('Buy a domain name', <Home go={go} />);
}
