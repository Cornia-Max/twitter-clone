import { useState } from 'react';
import cn from 'clsx';
import {
  AlarmClock,
  Gauge,
  HandCoins,
  House,
  LifeBuoy,
  Menu as MenuIcon,
  Package,
  Settings,
  ShoppingCart
} from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { signOut, useAccount } from '@/world/accounts';
import { Menu } from '@/ui/menu';
import { useDomains } from '../../../engine';
import { REGISTRAR, SERVICE } from '../engine/state';
import { PANEL_SECTIONS } from '../products/registry';
import { css, focus, Logo, SHOP } from '../kit';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DomainRecord } from '@/contracts/web';
import type { Go } from '../shop/frame';

export const useMyDomains = (): DomainRecord[] => useDomains().filter((d) => d.registrar === REGISTRAR);

export const useExpiring = (): DomainRecord[] => {
  const now = useNow(60_000);
  return useMyDomains().filter((d) => d.expiresAt - now < 30 * DAY);
};

export type Place = 'dashboard' | 'expiring' | 'list' | 'offers' | 'orders' | 'profile' | (string & {});

export function PanelFrame({
  place,
  title,
  go,
  children
}: {
  place: Place;
  title: string;
  go: Go;
  children: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const account = useAccount(SERVICE);
  const expiring = useExpiring().length;
  const items: { id: string; label: string; icon: LucideIcon; to: string; badge?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: Gauge, to: '/dashboard' },
    {
      id: 'expiring',
      label: 'Expiring / Expired',
      icon: AlarmClock,
      to: '/ExpiringProducts',
      badge: expiring
    },
    { id: 'list', label: 'Domain List', icon: House, to: '/domains/list/' },
    ...PANEL_SECTIONS,
    { id: 'offers', label: 'Offers', icon: HandCoins, to: `${SHOP}/domains/offers/` },
    { id: 'orders', label: 'Orders', icon: Package, to: '/Profile/Billing/Orders' },
    { id: 'profile', label: 'Profile', icon: Settings, to: '/Profile' }
  ];
  const link = 'px-3 py-2 text-sm font-bold text-(--muted) hover:text-(--orange)';
  return (
    <div
      data-page-title={title}
      className={cn(css.namecheap, '@container flex h-full flex-col bg-white text-sm')}
    >
      <header className='flex h-16 shrink-0 items-center border-b border-(--hair) px-3 @3xl:h-[70px] @3xl:px-6'>
        <button
          type='button'
          aria-label='Menu'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(focus, 'mr-2 rounded p-2 text-(--muted) @3xl:hidden')}
        >
          <MenuIcon size={22} />
        </button>
        <button type='button' aria-label='Namecheap' className={focus} onClick={() => go(`${SHOP}/`)}>
          <Logo size={28} />
        </button>
        <nav className='ml-auto flex items-center'>
          <button
            type='button'
            className={cn(focus, link, 'hidden @3xl:block')}
            onClick={() => go(`${SHOP}/`)}
          >
            Domains
          </button>
          <button
            type='button'
            className={cn(focus, link, 'hidden @3xl:block')}
            onClick={() => go(`${SHOP}/domains/transfer/`)}
          >
            Transfer
          </button>
          <button
            type='button'
            aria-label='Support'
            className={cn(focus, link)}
            onClick={() => go(`${SHOP}/support/live-chat/`)}
          >
            <LifeBuoy size={18} />
          </button>
          <button
            type='button'
            aria-label='Cart'
            className={cn(focus, link)}
            onClick={() => go(`${SHOP}/shoppingcart/`)}
          >
            <ShoppingCart size={18} />
          </button>
          <Menu
            label='Account'
            align='end'
            className={cn(css.namecheap, 'min-w-44 rounded bg-white py-1 text-sm shadow-xl')}
            itemClassName='px-4 py-2.5 focus:bg-(--teal-soft)'
            items={[
              { label: account?.username ?? '', description: account?.email, onSelect: () => go('/Profile') },
              {
                label: 'Sign Out',
                onSelect: () => {
                  signOut(SERVICE);
                  go(`${SHOP}/`);
                }
              }
            ]}
            trigger={
              <button type='button' className={cn(focus, link)}>
                Account ▾
              </button>
            }
          />
        </nav>
      </header>
      <div className='flex min-h-0 flex-1'>
        <nav
          aria-label='Account'
          className={cn(
            'w-[180px] shrink-0 overflow-y-auto bg-(--strong)',
            open ? 'block' : 'hidden @3xl:block'
          )}
        >
          {items.map(({ id, label, icon: Icon, to, badge = 0 }) => {
            const active = id === place;
            return (
              <button
                key={id}
                type='button'
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setOpen(false);
                  go(to);
                }}
                className={cn(
                  'relative flex h-[54px] w-full items-center gap-3 border-b border-black/30 px-4 text-left text-[13px] font-bold text-white outline-none focus-visible:underline',
                  active ? 'bg-[#93d1d0]' : 'hover:bg-white/10'
                )}
              >
                <Icon size={19} className={active ? 'text-white' : 'text-white/60'} />
                <span className='min-w-0 flex-1'>{label}</span>
                {badge > 0 && (
                  <span className='grid h-5 min-w-5 place-items-center rounded-full bg-(--red) px-1 text-[11px]'>
                    {badge}
                  </span>
                )}
                {active && (
                  <span className='absolute top-1/2 right-0 -translate-y-1/2 border-y-[7px] border-r-[7px] border-y-transparent border-r-white' />
                )}
              </button>
            );
          })}
        </nav>
        <main className='min-w-0 flex-1 overflow-y-auto px-4 py-6 @3xl:px-9 @3xl:py-8'>{children}</main>
      </div>
    </div>
  );
}
