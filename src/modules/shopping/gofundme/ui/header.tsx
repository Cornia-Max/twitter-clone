import { useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { signOut } from '@/world/accounts';
import { notifications } from '@/world/comms';
import { CATEGORIES } from '../engine/categories';
import { gofundme } from '../engine/state';
import css from './gofundme.module.css';
import { Button, Initial } from './kit';
import { Icon } from './icons';
import { GoFundMeLogo } from './logo';
import { signInPath, useMe, useSite } from './site';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

const PANEL = cn(
  css.root,
  'min-w-[260px] rounded-2xl bg-white p-2 text-[#232323] shadow-[0_8px_30px_rgba(0,0,0,.16)] border border-[#e8e8e8]'
);
const ITEM =
  'rounded-lg px-3 py-2.5 text-[16px] leading-5 hover:bg-[#f5f5f5] focus:bg-[#f5f5f5] outline-none';

export function useUnread(): number {
  const { newsRead } = gofundme.use((s) => ({ newsRead: s.newsRead }));
  return notifications.use((s) => ({
    count: s.items.filter(({ appId, at }) => appId === 'gofundme' && at > newsRead).length
  })).count;
}

function Bell(): React.JSX.Element {
  const { go } = useSite();
  const unread = useUnread();
  return (
    <button
      type='button'
      aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
      onClick={() => go('/notifications')}
      className='relative grid size-10 place-items-center rounded-full hover:bg-[#f5f5f5]'
    >
      <Icon name='notification' size={22} />
      {unread > 0 && (
        <span className='absolute -top-0.5 right-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#b01509] px-1 text-[12px] leading-none font-bold text-white'>
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
}

function Drop({ label, items }: { label: string; items: MenuEntry[] }): React.JSX.Element {
  return (
    <Menu
      label={label}
      items={items}
      align='start'
      className={PANEL}
      itemClassName={ITEM}
      trigger={
        <button type='button' className='flex items-center gap-1.5 rounded-full px-2 py-2 hover:bg-[#f5f5f5]'>
          {label}
          <span
            className='mt-0.5 border-x-4 border-t-[5px] border-x-transparent border-t-current'
            aria-hidden
          />
        </button>
      }
    />
  );
}

export function useLinks(): Record<'donate' | 'fundraise' | 'about' | 'account', MenuEntry[]> {
  const { go } = useSite();
  const link = (label: string, to: string, description?: string): MenuEntry => ({
    label,
    description,
    onSelect: () => go(to)
  });
  return {
    donate: [
      link('Browse fundraisers', '/discover', 'By category'),
      ...CATEGORIES.slice(0, 4).map(({ name, id }) => link(name, `/discover/${id}`)),
      link('Your donations', '/donations')
    ],
    fundraise: [
      link('Start a GoFundMe', '/start'),
      link('Your fundraisers', '/manage'),
      link('Fundraising tips', '/help/tips'),
      link('Bank transfers', '/transfers')
    ],
    about: [
      link('How GoFundMe works', '/help/how-it-works'),
      link('GoFundMe Giving Guarantee', '/help/guarantee'),
      link('Pricing', '/help/pricing'),
      link('Help Center', '/help')
    ],
    account: [
      link('Your fundraisers', '/manage'),
      link('Your donations', '/donations'),
      link('Bank transfers', '/transfers'),
      link('Account settings', '/account'),
      'divider',
      { label: 'Sign out', onSelect: () => (signOut('gofundme'), go('/')) }
    ]
  };
}

export function DeskHeader(): React.JSX.Element {
  const { go, path } = useSite();
  const me = useMe();
  const links = useLinks();
  return (
    <header className='relative z-20 bg-white'>
      <div className='relative mx-auto flex h-[88px] max-w-[1152px] items-center gap-2 px-6'>
        <button
          type='button'
          aria-label='Search'
          onClick={() => go('/s')}
          className='-ml-2.5 grid size-10 place-items-center rounded-full hover:bg-[#f5f5f5]'
        >
          <Icon name='search' size={20} />
        </button>
        <Drop label='Donate' items={links.donate} />
        <Drop label='Fundraise' items={links.fundraise} />
        <button
          type='button'
          aria-label='GoFundMe home'
          onClick={() => go('/')}
          className='absolute left-1/2 -translate-x-1/2'
        >
          <GoFundMeLogo className='h-[34px]' />
        </button>
        <span className='flex-1' />
        <Drop label='About' items={links.about} />
        <Bell />
        {me ? (
          <Menu
            label='Your account'
            items={links.account}
            align='end'
            className={PANEL}
            itemClassName={ITEM}
            trigger={
              <button
                type='button'
                className='flex items-center gap-2 rounded-full py-1 pr-3 pl-1 hover:bg-[#f5f5f5]'
              >
                <Initial name={me.displayName} size={32} />
                {me.displayName.split(' ')[0]}
              </button>
            }
          />
        ) : (
          <button
            type='button'
            onClick={() => go(signInPath(path))}
            className='rounded-full px-3 py-2 hover:bg-[#f5f5f5]'
          >
            Sign in
          </button>
        )}
        <Button tone='white' size='s' className='ml-1' onClick={() => go('/start')}>
          Start a GoFundMe
        </Button>
      </div>
    </header>
  );
}

function Section({
  title,
  items,
  close
}: {
  title: string;
  items: MenuEntry[];
  close: () => void;
}): React.JSX.Element {
  return (
    <section className='border-t border-[#e8e8e8] py-4'>
      <h2 className='mb-1 text-[14px] leading-5 font-bold text-[#6f6f6f]'>{title}</h2>
      {items.map((item, i) =>
        item && item !== 'divider' ? (
          <button
            key={i}
            type='button'
            className='block w-full py-2.5 text-left text-[18px] leading-6'
            onClick={() => {
              close();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ) : null
      )}
    </section>
  );
}

export function PhoneHeader(): React.JSX.Element {
  const { go, path } = useSite();
  const me = useMe();
  const links = useLinks();
  const [open, setOpen] = useState(false);
  const close = (): void => setOpen(false);
  return (
    <header className='relative z-20 flex h-14 shrink-0 items-center bg-white px-3'>
      <button
        type='button'
        aria-label='Search'
        onClick={() => go('/s')}
        className='grid size-11 place-items-center'
      >
        <Icon name='search' size={20} />
      </button>
      <button
        type='button'
        aria-label='GoFundMe home'
        onClick={() => go('/')}
        className='absolute left-1/2 -translate-x-1/2'
      >
        <GoFundMeLogo className='h-[34px]' />
      </button>
      <span className='flex-1' />
      <Bell />
      <button
        type='button'
        aria-label='Menu'
        onClick={() => setOpen(true)}
        className='grid size-11 place-items-center'
      >
        <Icon name='menu' size={22} />
      </button>
      <Dialog
        open={open}
        onClose={close}
        label='Menu'
        placement='right'
        className={cn(css.root, 'h-full w-[420px] overflow-y-auto px-5 pb-8')}
      >
        <div className='flex h-14 items-center justify-between'>
          <GoFundMeLogo className='h-[30px]' />
          <button
            type='button'
            aria-label='Close menu'
            onClick={close}
            className='-mr-2 grid size-11 place-items-center'
          >
            <Icon name='close' size={20} />
          </button>
        </div>
        <div className='grid gap-2 py-3'>
          <Button onClick={() => (close(), go('/start'))}>Start a GoFundMe</Button>
          {!me && (
            <Button tone='white' onClick={() => (close(), go(signInPath(path)))}>
              Sign in
            </Button>
          )}
        </div>
        {me && <Section title={me.displayName} items={links.account} close={close} />}
        <Section title='Donate' items={links.donate} close={close} />
        <Section title='Fundraise' items={links.fundraise} close={close} />
        <Section title='About' items={links.about} close={close} />
      </Dialog>
    </header>
  );
}

const TABS: {
  label: string;
  to: string;
  icon: 'fundraisers' | 'search' | 'plus' | 'donations' | 'account';
  on: RegExp;
}[] = [
  { label: 'Discover', to: '/', icon: 'fundraisers', on: /^\/(discover.*|f\/.*)?$/ },
  { label: 'Search', to: '/s', icon: 'search', on: /^\/s\b/ },
  { label: 'Fundraise', to: '/manage', icon: 'plus', on: /^\/(manage|start|transfers)/ },
  { label: 'Impact', to: '/donations', icon: 'donations', on: /^\/donations/ },
  { label: 'You', to: '/account', icon: 'account', on: /^\/(account|help|notifications)/ }
];

export function BottomBar(): React.JSX.Element {
  const { go, path } = useSite();
  const here = path.split('?')[0];
  return (
    <nav aria-label='Main' className='z-20 grid shrink-0 grid-cols-5 border-t border-[#e8e8e8] bg-white pb-1'>
      {TABS.map(({ label, to, icon, on }) => {
        const active = on.test(here);
        return (
          <button
            key={label}
            type='button'
            aria-current={active ? 'page' : undefined}
            onClick={() => go(to)}
            className={cn(
              'flex h-14 flex-col items-center justify-center gap-0.5 text-[12px] leading-4',
              active ? 'font-bold text-[#274a34]' : 'text-[#6f6f6f]'
            )}
          >
            <span className={cn('grid h-7 w-12 place-items-center rounded-full', active && 'bg-[#dafaae]')}>
              <Icon name={icon} size={20} />
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}

export function Footer(): React.JSX.Element {
  const links = useLinks();
  const column = (title: string, items: MenuEntry[]): ReactNode => (
    <div>
      <h2 className='mb-3 font-bold'>{title}</h2>
      <ul className='space-y-2.5'>
        {items.map((item, i) =>
          item && item !== 'divider' ? (
            <li key={i}>
              <button type='button' onClick={item.onSelect} className='text-left hover:underline'>
                {item.label}
              </button>
            </li>
          ) : null
        )}
      </ul>
    </div>
  );
  return (
    <footer className='mt-16 bg-[#f5f5f5]'>
      <div className='mx-auto max-w-[1152px] px-6 py-12'>
        <div className='grid grid-cols-1 gap-8 @lg:grid-cols-3'>
          {column('Donate', links.donate)}
          {column('Fundraise', links.fundraise)}
          {column('About', links.about)}
        </div>
        <p className='mt-10 border-t border-[#d8d8d8] pt-6 text-[14px] leading-5 text-[#6f6f6f]'>
          A simulated GoFundMe. The people, stories and donations on it are invented, and no real money moves.
        </p>
      </div>
    </footer>
  );
}
