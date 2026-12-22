import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { useSize } from '@/ui/gestures';
import { currentAccount } from '@/world/accounts';
import { checkScarcity } from '../engine/pictures';
import css from './amazon.module.css';
import { Account, Addresses, MenuPage, Messages, Payments, Security, You } from './account';
import { Alexa, Support } from './chat';
import { Cart } from './cart';
import { Checkout, ThankYou } from './checkout';
import { BestSellers, Deals, Missing, SameDay } from './deals';
import { Footer } from './footer';
import { AppHeader, BottomBar, DeskHeader, MobileHeader } from './header';
import { Home } from './home';
import { BrowsingHistory, Lists, Stuff } from './lists';
import { BuyAgain, Invoice, NeedsSignIn, OrderPage, Orders } from './orders';
import { Added, ProductPage } from './product';
import { Returns } from './returns';
import { ReviewForm } from './review-form';
import { Search } from './search';
import { Business, GiftCards, Prime } from './services';
import { ShopProvider } from './shop';
import { Register, SignIn } from './sign-in';
import { Tracking } from './tracking';
import type { SurfaceProps } from '@/contracts/module';
import type { Layout, Shop } from './shop';

/** The addresses people know from the real shop end up on the same pages here. */
function tidy(path: string): string {
  const [where, search] = path.split('?');
  const dp = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i.exec(where);
  if (dp) return `/dp/${dp[1]}`;
  const known: Record<string, string> = {
    '/gp/cart/view.html': '/cart',
    '/gp/css/order-history': '/orders',
    '/your-orders': '/orders',
    '/hz/wishlist/ls': '/lists',
    '/wishlist': '/lists',
    '/gc': '/gift-cards',
    '/gift-card': '/gift-cards',
    '/amazonprime': '/prime',
    '/ap/signin': '/signin',
    '/ap/register': '/register',
    '/gp/bestsellers': '/best-sellers',
    '/bestsellers': '/best-sellers',
    '/gp/goldbox': '/deals',
    '/gp/help/customer/display.html': '/chat'
  };
  const clean = where.replace(/\/+$/, '') || '/';
  return `${known[clean] ?? clean}${search ? `?${search}` : ''}`;
}

function screen({ parts: [page = '', a = '', b = ''] }: Shop): React.JSX.Element {
  switch (page) {
    case '':
      return <Home />;
    case 's':
      return <Search />;
    case 'dp':
      return <ProductPage id={a} />;
    case 'added':
      return <Added id={a} />;
    case 'cart':
      return <Cart />;
    case 'checkout':
      return <Checkout />;
    case 'thankyou':
      return <ThankYou id={a} />;
    case 'orders':
      return <NeedsSignIn>{a ? <OrderPage id={a} /> : <Orders />}</NeedsSignIn>;
    case 'invoice':
      return <Invoice id={a} />;
    case 'track':
      return <Tracking orderId={a} parcelId={b} />;
    case 'return':
      return <Returns id={a} />;
    case 'buy-again':
      return <BuyAgain />;
    case 'lists':
      return <Lists />;
    case 'history':
      return <BrowsingHistory />;
    case 'stuff':
      return (
        <NeedsSignIn>
          <Stuff />
        </NeedsSignIn>
      );
    case 'review':
      return <ReviewForm id={a} />;
    case 'deals':
      return <Deals />;
    case 'same-day':
      return <SameDay />;
    case 'best-sellers':
      return <BestSellers />;
    case 'prime':
      return <Prime />;
    case 'gift-cards':
      return <GiftCards />;
    case 'business':
      return <Business />;
    case 'chat':
      return <Support />;
    case 'alexa':
      return <Alexa />;
    case 'you':
      return <You />;
    case 'menu':
      return <MenuPage />;
    case 'messages':
      return <Messages />;
    case 'account':
      return (
        <NeedsSignIn>
          <Account />
        </NeedsSignIn>
      );
    case 'addresses':
      return (
        <NeedsSignIn>
          <Addresses />
        </NeedsSignIn>
      );
    case 'payments':
      return <Payments />;
    case 'security':
      return <Security />;
    case 'signin':
      return <SignIn />;
    case 'register':
      return <Register />;
    default:
      return <Missing />;
  }
}

/** Pages that fill the window themselves or stand alone. */
const BARE = new Set(['checkout', 'signin', 'register']);
const FILLING = new Set(['checkout', 'chat', 'alexa']);

export default function Amazon({ path, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const wide = width >= 900;
  const layout: Layout = surface === 'app' ? 'app' : wide ? 'desk' : 'mobile';
  const shop = useMemo((): Shop => {
    const clean = tidy(path || '/');
    const [where, search = ''] = clean.split('?');
    return {
      layout,
      wide,
      path: clean,
      parts: where.split('/').filter(Boolean).map(decodeURIComponent),
      params: new URLSearchParams(search),
      go: (to, options) => navigate(to, options),
      back
    };
  }, [path, layout, wide, navigate, back]);
  const page = shop.parts[0] ?? '';

  useEffect(() => {
    void checkScarcity().catch(() => undefined);
  }, []);
  // Every page starts at its top. Going back to a list brings it back where it was.
  const places = useRef(new Map<string, number>());
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    box.scrollTop = places.current.get(shop.path) ?? 0;
    const remember = (): void => void places.current.set(shop.path, box.scrollTop);
    box.addEventListener('scroll', remember, { passive: true });
    return () => box.removeEventListener('scroll', remember);
  }, [shop.path]);

  const bare = BARE.has(page);
  const hold = currentAccount('amazon')?.restriction;
  return (
    <ShopProvider value={shop}>
      <div ref={root} className={cn(css.root, '@container relative flex h-full flex-col overflow-hidden')}>
        {!bare &&
          (layout === 'app' ? (
            page !== 'alexa' && <AppHeader />
          ) : layout === 'desk' ? (
            <DeskHeader />
          ) : (
            <MobileHeader />
          ))}
        {hold && hold.kind !== 'limited' && (
          <p role='alert' className='bg-[#fff0f0] px-4 py-2 text-[13px] text-[#8f0f24]'>
            Your account is on hold: {hold.reason}
          </p>
        )}
        <main
          ref={scroller}
          className={cn(
            'min-h-0 flex-1',
            FILLING.has(page) ? 'overflow-hidden' : 'overflow-x-hidden overflow-y-auto'
          )}
        >
          {width > 0 && screen(shop)}
          {!bare && !FILLING.has(page) && layout !== 'app' && (
            <Footer onTop={() => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })} />
          )}
        </main>
        {layout === 'app' && !bare && <BottomBar />}
      </div>
    </ShopProvider>
  );
}
