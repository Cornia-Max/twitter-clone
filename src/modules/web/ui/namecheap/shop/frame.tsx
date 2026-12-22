import cn from 'clsx';
import { MessageCircle, ShoppingCart, User } from 'lucide-react';
import { signOut, useAccount } from '@/world/accounts';
import { Menu } from '@/ui/menu';
import { css, focus, Logo, PANEL } from '../kit';
import { namecheap, SERVICE } from '../engine/state';
import { useProducts } from '../products/cart';
import { MENU } from '../products/registry';
import type { ReactNode } from 'react';

export type Go = (to: string, options?: { replace?: boolean }) => void;

const LINKS: readonly (readonly [string, string])[] = [
  ['Domains', '/domains/'],
  ['Market', '/market/'],
  ['Offers', '/domains/offers/'],
  ['Transfer to Us', '/domains/transfer/'],
  ['WHOIS', '/domains/whois/'],
  ...MENU,
  ['Help Center', '/support/live-chat/']
];

export function ShopFrame({
  title,
  go,
  children
}: {
  title: string;
  go: Go;
  children: ReactNode;
}): React.JSX.Element {
  const account = useAccount(SERVICE);
  const { domains } = namecheap.use((s) => ({ domains: s.cart.length }));
  const items = domains + useProducts().length;
  const top = 'flex h-full items-center gap-1.5 px-3 text-[13px] hover:bg-white/10';
  return (
    <div
      data-page-title={`${title} • Namecheap.com`}
      className={cn(css.namecheap, '@container flex h-full flex-col overflow-y-auto bg-white text-[15px]')}
    >
      <div className='flex h-10 shrink-0 items-center bg-(--strong) px-1 text-white @3xl:px-5'>
        {account ? (
          <Menu
            label='Account'
            align='start'
            className={cn(css.namecheap, 'min-w-48 rounded bg-white py-1 text-sm shadow-xl')}
            itemClassName='px-4 py-2.5 focus:bg-(--teal-soft)'
            items={[
              { label: 'Dashboard', onSelect: () => go(`${PANEL}/dashboard`) },
              { label: 'Domain List', onSelect: () => go(`${PANEL}/domains/list/`) },
              { label: 'Profile', onSelect: () => go(`${PANEL}/Profile`) },
              {
                label: 'Sign Out',
                onSelect: () => {
                  signOut(SERVICE);
                  go('/');
                }
              }
            ]}
            trigger={
              <button type='button' className={cn(focus, top)}>
                <User size={15} /> <span className='max-w-32 truncate'>{account.username}</span>
              </button>
            }
          />
        ) : (
          <>
            <button type='button' className={cn(focus, top)} onClick={() => go('/myaccount/signup/')}>
              Sign Up
            </button>
            <button type='button' className={cn(focus, top)} onClick={() => go('/myaccount/login/')}>
              <User size={15} /> Sign In
            </button>
          </>
        )}
        <span className='ml-auto flex h-full'>
          <button type='button' className={cn(focus, top)} onClick={() => go('/support/live-chat/')}>
            <MessageCircle size={15} /> <span className='hidden @md:inline'>Support</span>
          </button>
          <button type='button' className={cn(focus, top)} onClick={() => go('/shoppingcart/')}>
            <ShoppingCart size={15} /> Cart
            {items > 0 && (
              <span className='grid h-4.5 min-w-4.5 place-items-center rounded-full bg-(--orange) px-1 text-[11px] font-bold'>
                {items}
              </span>
            )}
          </button>
        </span>
      </div>
      <header className='flex shrink-0 flex-wrap items-center gap-x-8 border-b border-(--hair) px-4 @3xl:px-8'>
        <button type='button' aria-label='Namecheap' className={cn(focus, 'py-4')} onClick={() => go('/')}>
          <Logo size={30} />
        </button>
        <nav className='-mx-2 flex overflow-x-auto @3xl:mx-0 @3xl:ml-auto'>
          {LINKS.map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className={cn(
                focus,
                'px-3 py-3 text-sm font-bold whitespace-nowrap text-(--muted) hover:text-(--orange) @3xl:py-6'
              )}
            >
              {label}
            </button>
          ))}
          {account && (
            <button
              type='button'
              onClick={() => go(`${PANEL}/dashboard`)}
              className={cn(
                focus,
                'px-3 py-3 text-sm font-bold whitespace-nowrap text-(--muted) hover:text-(--orange) @3xl:py-6'
              )}
            >
              Account
            </button>
          )}
        </nav>
      </header>
      <main className='flex-1'>{children}</main>
      <footer className='mt-16 shrink-0 bg-(--strong) px-6 py-8 text-center text-[13px] leading-6 text-white/70'>
        Prices are in US dollars. An ICANN fee of $0.20 per year is added for generic top-level domains.
      </footer>
    </div>
  );
}
