import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { useSize } from '@/ui/gestures';
import { categoryOf } from '../engine/categories';
import css from './gofundme.module.css';
import { Account, BankPage, Donations, Notifications } from './account';
import { Discover, Home, Search } from './browse';
import { Campaign } from './campaign';
import { Create, Start } from './create';
import { Donate, Thanks } from './donate';
import { BottomBar, DeskHeader, Footer, PhoneHeader } from './header';
import { Help } from './help';
import { Button } from './kit';
import { Dashboard, Manage } from './manage';
import { NeedsSignIn, SignIn } from './sign-in';
import { SiteProvider, useMe } from './site';
import type { SurfaceProps } from '@/contracts/module';
import type { Site } from './site';

/** The addresses people know from the real site end up on the same pages here. */
function tidy(path: string): string {
  const [where, search] = path.split('?');
  const clean = where.replace(/\/+$/, '') || '/';
  const known: Record<string, string> = {
    '/create/fundraiser': '/create',
    '/c/start': '/start',
    '/sign-in': '/signin',
    '/sign-up': '/signin',
    '/login': '/signin',
    '/dashboard': '/manage',
    '/c/pricing': '/help/pricing',
    '/c/safety/gofundme-guarantee': '/help/guarantee',
    '/how-it-works': '/help/how-it-works',
    '/c/how-it-works': '/help/how-it-works'
  };
  const category = /^\/discover\/([a-z]+)-fundraisers?$/.exec(clean);
  const to = category && categoryOf(category[1]) ? `/discover/${category[1]}` : (known[clean] ?? clean);
  return `${to}${search ? `?${search}` : ''}`;
}

function Missing({ go }: Pick<Site, 'go'>): React.JSX.Element {
  return (
    <div className='px-6 py-24 text-center'>
      <h1 className={cn(css.display, 'text-[40px] leading-[44px]')}>We can’t find that page</h1>
      <Button className='mt-6' onClick={() => go('/')}>
        Go to the homepage
      </Button>
    </div>
  );
}

function Screen({ site }: { site: Site }): React.JSX.Element {
  const [page = '', a = '', b = ''] = site.parts;
  const me = useMe();
  switch (page) {
    case '':
      return <Home />;
    case 'discover':
      return <Discover />;
    case 's':
      return <Search key={site.params.get('q')} />;
    case 'f':
      if (b === 'donate') return <Donate slug={a} />;
      return b === 'thanks' ? <Thanks slug={a} /> : <Campaign key={a} slug={a} />;
    case 'start':
      return <Start />;
    case 'create':
      return <Create />;
    case 'signin':
      return <SignIn />;
    case 'help':
      return <Help page={a} />;
    case 'donations':
      return <Donations />;
    case 'notifications':
      return <Notifications />;
    case 'manage':
      if (!me) return <NeedsSignIn>Your fundraisers are waiting for you here.</NeedsSignIn>;
      return a ? <Dashboard id={a} tab={b} /> : <Manage />;
    case 'transfers':
      return me ? (
        <BankPage />
      ) : (
        <NeedsSignIn>Bank details are only shown to the account they belong to.</NeedsSignIn>
      );
    case 'account':
      return me ? <Account /> : <NeedsSignIn>Then you can see your fundraisers and donations.</NeedsSignIn>;
    default:
      return <Missing go={site.go} />;
  }
}

export default function GoFundMe({ path, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement>(null);
  const { width } = useSize(root);
  const wide = width >= 900;
  const app = surface === 'app';
  const site = useMemo((): Site => {
    const clean = tidy(path || '/');
    const [where, search = ''] = clean.split('?');
    return {
      app,
      wide,
      path: clean,
      parts: where.split('/').filter(Boolean).map(decodeURIComponent),
      params: new URLSearchParams(search),
      go: (to, options) => navigate(to, options),
      back
    };
  }, [path, app, wide, navigate, back]);
  const [page = '', , sub] = site.parts;
  // Paying, creating and signing in have a bar of their own.
  const bare =
    page === 'create' || page === 'signin' || (page === 'f' && (sub === 'donate' || sub === 'thanks'));

  const places = useRef(new Map<string, number>());
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    box.scrollTop = places.current.get(site.path) ?? 0;
    const remember = (): void => void places.current.set(site.path, box.scrollTop);
    box.addEventListener('scroll', remember, { passive: true });
    return () => box.removeEventListener('scroll', remember);
  }, [site.path]);

  return (
    <SiteProvider value={site}>
      <div ref={root} className={cn(css.root, '@container relative flex h-full flex-col overflow-hidden')}>
        {!bare && (wide ? <DeskHeader /> : <PhoneHeader />)}
        <main ref={scroller} className='min-h-0 flex-1 overflow-x-hidden overflow-y-auto'>
          {width > 0 && <Screen site={site} />}
          {!bare && !app && <Footer />}
        </main>
        {app && !bare && <BottomBar />}
      </div>
    </SiteProvider>
  );
}
