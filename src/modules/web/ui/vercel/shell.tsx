import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Bell,
  Box,
  ChartLine,
  ChevronsUpDown,
  Gauge,
  Globe,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  Logs
} from 'lucide-react';
import { clock } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { signOut } from '@/world/accounts';
import { dismissNotifications, notifications } from '@/world/comms';
import { Dialog } from '@/ui/dialog';
import { timeAgo } from '@/ui/format';
import { useProjects } from '../../engine';
import { Agent, AgentButton } from './agent';
import { SERVICE, vercel } from './engine/state';
import { usePlan } from './engine/plan';
import { Dropdown, IconButton, Input, ring } from './kit/controls';
import { Orb, ProjectIcon, Triangle, V0Mark } from './kit/marks';
import { Pill } from './kit/surface';
import { useTheme } from './kit/theme';
import { useNav } from './nav';
import type { ReactNode } from 'react';
import type { HostingProject } from '@/contracts/web';

interface Item {
  id: string;
  label: string;
  icon: ReactNode;
  to: string;
}

const useItems = (project?: HostingProject): Item[] => {
  const { team, project: page } = useNav();
  if (project)
    return [
      {
        id: 'overview',
        label: 'Overview',
        icon: <ProjectIcon project={project} size={18} />,
        to: page(project)
      },
      { id: 'deployments', label: 'Deployments', icon: <Box size={16} />, to: page(project, 'deployments') },
      { id: 'logs', label: 'Logs', icon: <Logs size={16} />, to: page(project, 'logs') },
      { id: 'analytics', label: 'Analytics', icon: <ChartLine size={16} />, to: page(project, 'analytics') },
      { id: 'firewall', label: 'Firewall', icon: <Shield size={16} />, to: page(project, 'firewall') },
      { id: 'domains', label: 'Domains', icon: <Globe size={16} />, to: page(project, 'domains') },
      { id: 'settings', label: 'Settings', icon: <Settings size={16} />, to: page(project, 'settings') }
    ];
  return [
    { id: 'overview', label: 'Overview', icon: <LayoutGrid size={16} />, to: team() },
    { id: 'deployments', label: 'Deployments', icon: <Box size={16} />, to: team('deployments') },
    { id: 'domains', label: 'Domains', icon: <Globe size={16} />, to: team('domains') },
    { id: 'v0', label: 'v0', icon: <V0Mark size={18} />, to: 'https://v0.app/' },
    { id: 'usage', label: 'Usage', icon: <Gauge size={16} />, to: team('usage') },
    { id: 'support', label: 'Support', icon: <LifeBuoy size={16} />, to: '/support' },
    { id: 'settings', label: 'Settings', icon: <Settings size={16} />, to: team('settings') }
  ];
};

function Bells(): React.JSX.Element {
  const items = notifications.use((s) => s.items.filter((n) => n.appId === 'vercel').slice(0, 12));
  const { seen } = vercel.use((s) => ({ seen: s.seen }));
  const { go } = useNav();
  const fresh = items.some(({ at }) => at > seen);
  return (
    <Dropdown
      label='Notifications'
      align='start'
      trigger={
        <IconButton label='Notifications' className='relative'>
          <Bell size={16} />
          {fresh && <span className='absolute top-1.5 right-1.5 size-2 rounded-full bg-(--blue)' />}
        </IconButton>
      }
    >
      {(close) => (
        <div className='w-72'>
          <p className='px-2.5 py-2 font-medium'>Notifications</p>
          {!items.length && <p className='px-2.5 pb-3 text-(--muted)'>You are all caught up.</p>}
          {items.map((n) => (
            <button
              key={n.id}
              type='button'
              className={cn(ring, 'block w-full rounded-md px-2.5 py-2 text-left hover:bg-(--hover)')}
              onClick={() => {
                close();
                vercel.set((s) => void (s.seen = clock.now()));
                dismissNotifications(({ id }) => id === n.id);
                if (n.path) go(n.path);
              }}
            >
              <span className='flex justify-between gap-2'>
                <b className='truncate font-medium'>{n.title}</b>
                <span className='shrink-0 text-xs text-(--faint)'>{timeAgo(n.at)}</span>
              </span>
              <span className='line-clamp-2 text-(--muted)'>{n.body}</span>
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  );
}

function UserMenu(): React.JSX.Element {
  const { scope, go, team } = useNav();
  const { theme } = vercel.use((s) => ({ theme: s.theme }));
  const pick = (to: typeof theme) => () => vercel.set((s) => void (s.theme = to));
  return (
    <Dropdown
      label='Account'
      align='start'
      trigger={
        <button type='button' aria-label='Account' className={cn(ring, 'rounded-full')}>
          <Orb seed={scope.account.id} src={scope.account.avatarUrl} size={28} />
        </button>
      }
      items={[
        {
          label: scope.account.displayName,
          description: scope.account.email,
          onSelect: () => go(team('settings'))
        },
        'divider',
        {
          label: 'System theme',
          icon: <Monitor size={16} />,
          checked: theme === 'system',
          onSelect: pick('system')
        },
        {
          label: 'Light theme',
          icon: <Sun size={16} />,
          checked: theme === 'light',
          onSelect: pick('light')
        },
        { label: 'Dark theme', icon: <Moon size={16} />, checked: theme === 'dark', onSelect: pick('dark') },
        'divider',
        { label: 'Home Page', icon: <Triangle size={14} />, onSelect: () => go('/home') },
        { label: 'Docs', icon: <LifeBuoy size={16} />, onSelect: () => openUrl('https://vercel.com/docs') },
        {
          label: 'Log Out',
          icon: <LogOut size={16} />,
          onSelect: () => {
            signOut(SERVICE);
            go('/login', { replace: true });
          }
        }
      ]}
    />
  );
}

function Sidebar({
  project,
  active,
  onLeave
}: {
  project?: HostingProject;
  active: string;
  /** Closes the drawer on narrow screens. */
  onLeave?: () => void;
}): React.JSX.Element {
  const { scope, go, team, project: page, inApp } = useNav();
  const { plan, subscription } = usePlan();
  const projects = useProjects();
  const items = useItems(project);
  const [query, setQuery] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const wanted = query.trim().toLowerCase();
  const open = (to: string): void => {
    setQuery('');
    onLeave?.();
    if (to.startsWith('https:')) openUrl(to, { preferApp: inApp, newTab: inApp });
    else go(to);
  };

  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement;
      if (event.key !== 'f' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target.closest('input,textarea,select,[contenteditable=true]') || !field.current?.offsetParent)
        return;
      event.preventDefault();
      field.current.focus();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  const found: Item[] = wanted
    ? [
        ...items.filter(({ label }) => label.toLowerCase().includes(wanted)),
        ...projects
          .filter(({ name }) => name.includes(wanted))
          .map((p) => ({ id: p.id, label: p.name, icon: <ProjectIcon project={p} size={18} />, to: page(p) }))
      ]
    : items;

  return (
    <nav aria-label='Dashboard' className='flex h-full w-60 flex-col bg-(--page)'>
      <div className='p-3 pb-2'>
        <Dropdown
          label='Team'
          align='start'
          items={[
            {
              label: scope.name,
              icon: <Orb seed={scope.slug} />,
              checked: true,
              onSelect: () => open(team())
            },
            'divider',
            { label: 'Team Settings', icon: <Settings size={16} />, onSelect: () => open(team('settings')) },
            { label: 'Billing', icon: <Gauge size={16} />, onSelect: () => open(team('settings/billing')) }
          ]}
          trigger={
            <button
              type='button'
              className={cn(
                ring,
                'flex h-9 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-(--fill)'
              )}
            >
              <Orb seed={scope.slug} />
              <span className='min-w-0 truncate font-medium'>{scope.name}</span>
              <Pill tone={plan === 'pro' ? 'blue' : 'grey'}>
                {plan === 'pro'
                  ? subscription?.trialUntil &&
                    !subscription.failedAttempts &&
                    subscription.trialUntil >= subscription.nextAt
                    ? 'Pro Trial'
                    : 'Pro'
                  : 'Hobby'}
              </Pill>
              <ChevronsUpDown size={14} className='ml-auto shrink-0 text-(--faint)' />
            </button>
          }
        />
      </div>
      <form
        className='px-3 pb-3'
        onSubmit={(event) => {
          event.preventDefault();
          if (found[0]) open(found[0].to);
        }}
      >
        <Input
          ref={field}
          value={query}
          placeholder='Find…'
          aria-label='Find a page or project'
          before={<Search size={16} />}
          after={
            <kbd className='grid size-5 place-items-center rounded border border-(--edge) font-sans text-xs text-(--muted)'>
              F
            </kbd>
          }
          className='rounded-lg'
          onChange={(event) => setQuery(event.target.value)}
        />
      </form>
      <div className='min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3'>
        {found.map((item) => (
          <button
            key={item.id}
            type='button'
            aria-current={item.id === active ? 'page' : undefined}
            onClick={() => open(item.to)}
            className={cn(
              ring,
              'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm',
              item.id === active ? 'bg-(--chosen) text-(--ink)' : 'text-(--ink) hover:bg-(--fill)'
            )}
          >
            <span className='grid w-[18px] shrink-0 place-items-center text-(--soft)'>{item.icon}</span>
            <span className='truncate'>{item.label}</span>
          </button>
        ))}
        {!found.length && <p className='px-2.5 py-2 text-sm text-(--muted)'>No results for “{query}”.</p>}
      </div>
      <div className='flex items-center justify-between p-3'>
        <UserMenu />
        <Bells />
      </div>
    </nav>
  );
}

/** Sidebar, header line and the page. */
export function Shell({
  project,
  active,
  title,
  crumbs,
  tabs,
  children,
  wide,
  asking
}: {
  project?: HostingProject;
  active: string;
  title: string;
  crumbs?: ReactNode;
  tabs?: ReactNode;
  children: ReactNode;
  /** Uses the whole width, for logs. */
  wide?: boolean;
  /** The page itself is the conversation with v0, so nothing else opens it. */
  asking?: boolean;
}): React.JSX.Element {
  const theme = useTheme();
  const { go, project: page, team } = useNav();
  const projects = useProjects();
  const [drawer, setDrawer] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState(false);
  const top = useRef(0);

  return (
    <div
      data-page-title={`${title} – Vercel`}
      className={cn(theme, '@container relative flex h-full overflow-hidden bg-(--page) text-sm')}
    >
      <div className='hidden shrink-0 border-r border-(--edge) @4xl:block'>
        <Sidebar project={project} active={active} />
      </div>
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Navigation'
        placement='left'
        className={cn(theme, 'h-full border-r border-(--edge) bg-(--page) shadow-2xl')}
      >
        <Sidebar project={project} active={active} onLeave={() => setDrawer(false)} />
      </Dialog>
      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='shrink-0 border-b border-(--edge)'>
          <div className='flex h-12 items-center gap-2 px-3 @4xl:px-4'>
            <IconButton label='Open navigation' className='@4xl:hidden' onClick={() => setDrawer(true)}>
              <MenuIcon size={18} />
            </IconButton>
            {project ? (
              <Dropdown
                label='Projects'
                align='start'
                items={[
                  ...projects.slice(0, 12).map((p) => ({
                    label: p.name,
                    icon: <ProjectIcon project={p} size={20} />,
                    checked: p.id === project.id,
                    onSelect: () => go(page(p))
                  })),
                  'divider' as const,
                  { label: 'All Projects', icon: <LayoutGrid size={16} />, onSelect: () => go(team()) },
                  { label: 'Create Project', icon: <Plus size={16} />, onSelect: () => go('/new') }
                ]}
                trigger={
                  <button
                    type='button'
                    className={cn(
                      ring,
                      'flex h-8 min-w-0 items-center gap-2 rounded-md px-1.5 hover:bg-(--fill)'
                    )}
                  >
                    <ProjectIcon project={project} size={20} />
                    <span className='truncate font-medium'>{project.name}</span>
                    <ChevronsUpDown size={14} className='shrink-0 text-(--faint)' />
                  </button>
                }
              />
            ) : (
              <span className='truncate px-1.5 font-medium'>{title}</span>
            )}
            <div className='ml-auto flex min-w-0 items-center gap-2 @4xl:mr-4'>{crumbs}</div>
            {!asking && <AgentButton place='header' project={project} />}
          </div>
          {tabs && <div className='px-3 pb-2 @4xl:px-4'>{tabs}</div>}
        </header>
        <div
          ref={scroller}
          className='min-h-0 flex-1 overflow-y-auto'
          onScroll={({ currentTarget: el }) => {
            // Things inside the page that scroll by themselves are not meant.
            const { scrollTop } = el;
            if (Math.abs(scrollTop - top.current) < 6) return;
            setReading(scrollTop > top.current && scrollTop > 24);
            top.current = scrollTop;
          }}
        >
          <main
            className={cn('w-full', wide ? 'h-full' : 'mx-auto max-w-[1200px] px-4 py-6 @3xl:px-6 @3xl:py-8')}
          >
            {children}
          </main>
          {/* The last line of a page is not covered by the button. */}
          {!wide && !asking && <div aria-hidden className='h-16 @4xl:hidden' />}
        </div>
      </div>
      {!asking && <AgentButton place='corner' project={project} small={reading} />}
      <Agent project={project} where={`${title}, page "${active}" of Vercel`} />
    </div>
  );
}
