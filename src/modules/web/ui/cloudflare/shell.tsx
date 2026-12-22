import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Activity,
  ChevronsUpDown,
  CircleHelp,
  CornerUpLeft,
  Database,
  Globe,
  House,
  LayoutList,
  LockKeyhole,
  LogOut,
  Menu as MenuIcon,
  Network,
  ReceiptText,
  ScrollText,
  Search,
  ShieldCheck,
  Star,
  User
} from 'lucide-react';
import { signOut, useAccount } from '@/world/accounts';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { SERVICE, useSites } from './engine/state';
import { changeSite } from './engine/zones';
import { focus, Pill, useTheme } from './kit';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Site } from './engine/state';

export type Go = (to: string, options?: { replace?: boolean }) => void;

interface Item {
  label: string;
  to: string;
  icon?: LucideIcon;
  children?: Item[];
}

const accountMenu: Item[] = [
  { label: 'Account home', to: '/home', icon: House },
  { label: 'Domains', to: '/domains', icon: Globe },
  {
    label: 'Domain registration',
    to: '/registrar/domains',
    icon: ReceiptText,
    children: [
      { label: 'Manage domains', to: '/registrar/domains' },
      { label: 'Transfer domains', to: '/registrar/transfer' },
      { label: 'Register domains', to: '/registrar/register' }
    ]
  },
  { label: 'Billing', to: '/billing', icon: LayoutList },
  { label: 'Audit logs', to: '/audit-log', icon: ScrollText }
];

const siteMenu = (name: string): Item[] => [
  { label: 'Overview', to: `/${name}`, icon: LayoutList },
  { label: 'Analytics', to: `/${name}/analytics/traffic`, icon: Activity },
  {
    label: 'DNS',
    to: `/${name}/dns/records`,
    icon: Network,
    children: [
      { label: 'Records', to: `/${name}/dns/records` },
      { label: 'Settings', to: `/${name}/dns/settings` }
    ]
  },
  {
    label: 'SSL/TLS',
    to: `/${name}/ssl-tls`,
    icon: LockKeyhole,
    children: [
      { label: 'Overview', to: `/${name}/ssl-tls` },
      { label: 'Edge Certificates', to: `/${name}/ssl-tls/edge-certificates` }
    ]
  },
  { label: 'Security', to: `/${name}/security`, icon: ShieldCheck },
  { label: 'Caching', to: `/${name}/caching/configuration`, icon: Database }
];

/** Jumps to any page of any site. */
function QuickSearch({ go, onClose, site }: { go: Go; onClose: () => void; site?: Site }): React.JSX.Element {
  const theme = useTheme();
  const sites = useSites();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const flat = (items: Item[], prefix: string): Item[] =>
    items.flatMap((item) =>
      (item.children ?? [item]).map((i) => ({
        ...i,
        label: item.children ? `${prefix}${item.label} › ${i.label}` : `${prefix}${i.label}`
      }))
    );
  const ordered = site ? [site, ...sites.filter((s) => s.id !== site.id)] : sites;
  const found = [
    ...ordered.flatMap((s) => flat(siteMenu(s.name), `${s.name} › `)),
    ...flat(accountMenu, ''),
    { label: 'Support', to: '/support' },
    { label: 'Add a domain', to: '/add-site' }
  ].filter(({ label }) =>
    query
      .toLowerCase()
      .split(/\s+/)
      .every((word) => label.toLowerCase().includes(word))
  );
  const shown = found.slice(0, 9);
  const open = (to?: string): void => {
    if (!to) return;
    onClose();
    go(to);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      placement='top'
      label='Quick search'
      className={cn(
        theme,
        '@container w-full max-w-xl overflow-hidden rounded-xl border border-(--line) bg-(--card) shadow-2xl'
      )}
    >
      <div className='flex items-center gap-3 border-b border-(--line) px-4'>
        <Search size={17} className='text-(--muted)' />
        <input
          autoFocus
          value={query}
          placeholder='Search pages and domains'
          aria-label='Search'
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setActive(Math.min(shown.length - 1, active + 1));
            else if (event.key === 'ArrowUp') setActive(Math.max(0, active - 1));
            else if (event.key === 'Enter') open(shown[active]?.to);
            else return;
            event.preventDefault();
          }}
          className='h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--faint)'
        />
      </div>
      <ul className='p-2'>
        {shown.map((item, i) => (
          <li key={item.label}>
            <button
              type='button'
              onClick={() => open(item.to)}
              onPointerMove={() => setActive(i)}
              className={cn(
                'flex h-10 w-full items-center rounded-lg px-3 text-left text-sm',
                i === active && 'bg-(--chosen)'
              )}
            >
              <span className='truncate'>{item.label}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className='px-3 py-6 text-center text-sm text-(--muted)'>No results</li>}
      </ul>
    </Dialog>
  );
}

export function Shell({
  path,
  go,
  site,
  title,
  children
}: {
  path: string;
  go: Go;
  site?: Site;
  title: string;
  children: ReactNode;
}): React.JSX.Element {
  const theme = useTheme();
  const account = useAccount(SERVICE);
  const sites = useSites();
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const here = path.split(/[?#]/)[0].replace(/\/$/, '');
  const accountName = `${account?.displayName ?? 'My'}'s Account`;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && root.current?.offsetParent) {
        event.preventDefault();
        setSearching(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const visit = (to: string): void => {
    setOpen(false);
    go(to);
  };
  const row = 'flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-sm';
  const items = site ? siteMenu(site.name) : accountMenu;
  const menuLook = cn(theme, 'min-w-56 rounded-lg border border-(--line) bg-(--card) p-1 text-sm shadow-xl');
  const itemLook = 'rounded-md px-3 py-2 focus:bg-(--hover)';
  return (
    <div
      ref={root}
      data-page-title={`${title} | Cloudflare`}
      className={cn(
        theme,
        '@container relative flex h-full overflow-hidden bg-(--page) text-sm tracking-[-0.01em]'
      )}
    >
      {open && (
        <button
          type='button'
          aria-label='Close menu'
          className='absolute inset-0 z-10 bg-black/40 @3xl:hidden'
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={cn(
          'absolute inset-y-0 left-0 z-20 flex w-64 shrink-0 flex-col border-r border-(--line) bg-(--page) transition-transform @3xl:static @3xl:visible @3xl:translate-x-0',
          open ? 'translate-x-0' : 'invisible -translate-x-full'
        )}
      >
        <button
          type='button'
          onClick={() => visit('/home')}
          className={cn(
            focus,
            'flex h-14 shrink-0 items-center gap-3 border-b border-(--line) px-4 text-left'
          )}
        >
          <BrandLogo brand='cloudflare' size={28} />
          <span className='truncate font-medium'>{accountName}</span>
        </button>
        <div className='grid gap-2 border-b border-(--line) p-3'>
          <button
            type='button'
            onClick={() => {
              setOpen(false);
              setSearching(true);
            }}
            className={cn(
              focus,
              'flex h-9 items-center gap-3 rounded-lg border border-(--line) bg-(--card) px-3 text-(--muted)'
            )}
          >
            <Search size={15} /> <span className='flex-1 text-left'>Quick search…</span>
            <span className='text-xs text-(--faint)'>⌘K</span>
          </button>
          {site && (
            <button
              type='button'
              onClick={() => visit('/domains')}
              className={cn(focus, row, 'bg-(--hover) font-medium')}
            >
              <CornerUpLeft size={15} className='text-(--muted)' /> Back to Domains
            </button>
          )}
        </div>
        <nav
          aria-label={site ? site.name : 'Account'}
          className='min-h-0 flex-1 space-y-0.5 overflow-y-auto p-3'
        >
          {items.map(({ label, to, icon: Icon, children: inner }) => {
            const inside = inner?.some((c) => c.to === here);
            const active = here === to && !inner;
            return (
              <div key={label}>
                <button
                  type='button'
                  aria-current={active ? 'page' : undefined}
                  onClick={() => visit(to)}
                  className={cn(
                    focus,
                    row,
                    'text-(--soft) hover:bg-(--hover)',
                    active && 'bg-(--chosen) font-medium text-(--ink)!'
                  )}
                >
                  {Icon && <Icon size={16} strokeWidth={1.6} className='text-(--muted)' />} {label}
                </button>
                {inner && inside && (
                  <div className='my-0.5 ml-5 space-y-0.5 border-l border-(--line) pl-3'>
                    {inner.map((child) => (
                      <button
                        key={child.to}
                        type='button'
                        aria-current={child.to === here ? 'page' : undefined}
                        onClick={() => visit(child.to)}
                        className={cn(
                          focus,
                          row,
                          'text-(--soft) hover:bg-(--hover)',
                          child.to === here && 'bg-(--chosen) font-medium text-(--ink)!'
                        )}
                      >
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--line) px-3 @3xl:px-6'>
          <button
            type='button'
            aria-label='Menu'
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className={cn(focus, 'rounded-lg p-2 @3xl:hidden')}
          >
            <MenuIcon size={20} />
          </button>
          {site ? (
            <>
              <Menu
                label='Domains'
                align='start'
                className={menuLook}
                itemClassName={itemLook}
                items={[
                  ...sites.map((s) => ({
                    label: s.name,
                    checked: s.id === site.id,
                    onSelect: () => go(`/${s.name}`)
                  })),
                  { label: 'Add a domain', onSelect: () => go('/add-site') }
                ]}
                trigger={
                  <button
                    type='button'
                    className={cn(
                      focus,
                      'flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-[15px] font-medium hover:bg-(--hover)'
                    )}
                  >
                    <span className='truncate'>{site.name}</span>{' '}
                    <ChevronsUpDown size={14} className='shrink-0' />
                  </button>
                }
              />
              <button
                type='button'
                aria-label={site.starred ? 'Unstar' : 'Star'}
                aria-pressed={site.starred}
                onClick={() => changeSite(site.id, { starred: !site.starred })}
                className={cn(focus, 'rounded-lg p-1.5')}
              >
                <Star
                  size={17}
                  strokeWidth={1.7}
                  className={site.starred ? 'fill-[#f5b301] text-[#f5b301]' : ''}
                />
              </button>
              <Pill>{site.plan === 'pro' ? 'Pro' : 'Free'}</Pill>
            </>
          ) : (
            <span className='truncate text-[15px] font-medium'>{title}</span>
          )}
          <span className='ml-auto flex items-center'>
            <button
              type='button'
              onClick={() => go('/support')}
              className={cn(focus, 'flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-(--hover)')}
            >
              <CircleHelp size={16} /> <span className='hidden @lg:inline'>Support</span>
            </button>
            <Menu
              label='Profile'
              align='end'
              className={menuLook}
              itemClassName={itemLook}
              items={[
                {
                  label: account?.displayName ?? '',
                  description: account?.email,
                  onSelect: () => go('/home')
                },
                { label: 'Billing', onSelect: () => go('/billing') },
                { label: 'Log out', icon: <LogOut size={15} />, onSelect: () => signOut(SERVICE) }
              ]}
              trigger={
                <button
                  type='button'
                  aria-label='Profile'
                  className={cn(focus, 'rounded-lg p-2 hover:bg-(--hover)')}
                >
                  <User size={18} />
                </button>
              }
            />
          </span>
        </header>
        <main className='min-h-0 flex-1 overflow-y-auto'>{children}</main>
      </div>
      {searching && <QuickSearch go={go} site={site} onClose={() => setSearching(false)} />}
    </div>
  );
}

export function Page({
  title,
  text,
  side,
  wide,
  children
}: {
  title: string;
  text?: ReactNode;
  side?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <div className='flex flex-wrap items-start justify-between gap-4 border-b border-(--line) px-4 py-6 @3xl:px-6'>
        <div className='min-w-0 flex-1 basis-72'>
          <h1 className='text-2xl leading-tight font-semibold tracking-[-0.025em] break-words @3xl:text-[30px]'>
            {title}
          </h1>
          {text && <p className='mt-2 max-w-3xl leading-6 text-(--muted)'>{text}</p>}
        </div>
        {side}
      </div>
      <div
        className={cn(
          'mx-auto grid grid-cols-[minmax(0,1fr)] gap-5 px-4 py-6 @3xl:px-10 @3xl:py-8',
          wide ? 'max-w-[1400px]' : 'max-w-5xl'
        )}
      >
        {children}
      </div>
    </>
  );
}
