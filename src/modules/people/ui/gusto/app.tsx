import { useState } from 'react';
import cn from 'clsx';
import {
  BarChart3,
  CalendarClock,
  Clock3,
  FileText,
  HandCoins,
  Heart,
  House,
  Landmark,
  Menu as MenuIcon,
  Search,
  Settings,
  UsersRound
} from 'lucide-react';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { currentAccount, signOut, useAccount } from '@/world/accounts';
import { useCompany, useEmployees } from '@/world/company';
import { getActor } from '@/world/actors';
import { payroll } from '../../engine/state';
import { Benefits } from './benefits';
import { Contractors } from './contractors';
import { SignIn, Setup } from './entry';
import { Home, useTodos } from './home';
import { GustoNav, Head, look, To, useNav, Wordmark } from './kit';
import { Pay, Payslip, Run } from './pay';
import { People } from './people';
import { Person } from './person';
import { Reports, Taxes } from './reports';
import { Preferences } from './settings';
import { TimeOff } from './time-off';
import type { SurfaceProps } from '@/contracts/module';

export const SERVICE = 'gusto';

/** app.gusto.com: payroll, the people and what they are owed. */
export default function Gusto({ path, navigate, back, surface }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const setup = payroll.use((s) => s.setup);
  const [at = ''] = path.split('?');
  const parts = at.split('/').filter(Boolean);
  return (
    <GustoNav.Provider value={{ path, navigate, back }}>
      <div className={cn(look.root, '@container h-full overflow-hidden bg-white')}>
        {!account ? (
          <SignIn />
        ) : !setup ? (
          <Setup />
        ) : (
          <Shell parts={parts} surface={surface}>
            <Screen key={at} parts={parts} />
          </Shell>
        )}
      </div>
    </GustoNav.Provider>
  );
}

function Screen({ parts: [first = 'home', id, section] }: { parts: string[] }): React.JSX.Element {
  switch (first) {
    case 'people':
      return id && id !== 'org-chart' && id !== 'dismissed' ? (
        <Person id={id} section={section} />
      ) : (
        <People view={id} />
      );
    case 'pay':
      return id === 'contractors' ? <Contractors /> : <Pay />;
    case 'payrolls':
      return id ? section ? <Payslip runId={id} employeeId={section} /> : <Run id={id} /> : <Pay />;
    case 'time-off':
      return <TimeOff />;
    case 'benefits':
      return <Benefits />;
    case 'taxes':
      return <Taxes />;
    case 'reports':
      return <Reports />;
    case 'settings':
    case 'setup':
      return <Preferences />;
    default:
      return <Home />;
  }
}

const SECTIONS = [
  { to: '/home', label: 'Home', icon: House, at: ['home'] },
  {
    to: '/people',
    label: 'People',
    icon: UsersRound,
    at: ['people'],
    children: [
      ['Org chart', '/people/org-chart'],
      ['Hiring', 'linkedin:/hiring']
    ]
  },
  {
    to: '/pay',
    label: 'Pay',
    icon: HandCoins,
    at: ['pay', 'payrolls'],
    children: [['Contractors', '/pay/contractors']]
  },
  { to: '/reports', label: 'Reports', icon: BarChart3, at: ['reports'] },
  { to: '/taxes', label: 'Taxes & compliance', icon: Landmark, at: ['taxes'] },
  { to: '/time-off', label: 'Time & attendance', icon: Clock3, at: ['time-off'] },
  { to: '/benefits', label: 'Benefits', icon: Heart, at: ['benefits'] },
  { to: 'docusign:/', label: 'Documents', icon: FileText, at: [] },
  { to: '/settings', label: 'Settings', icon: Settings, at: ['settings', 'setup'] }
];
function Sections({
  here,
  path,
  onGo
}: {
  here: string;
  path: string;
  onGo?: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  const go = (to: string): void => {
    onGo?.();
    if (to.startsWith('/')) navigate(to);
    else openApp(to.split(':')[0], to.slice(to.indexOf(':') + 1));
  };
  return (
    <nav aria-label='Main' className='py-3 text-[15px]'>
      {SECTIONS.map(({ to, label, icon: Icon, at, children }) => {
        const active = at.includes(here);
        return (
          <div key={to}>
            <button
              type='button'
              aria-current={active ? 'page' : undefined}
              onClick={() => go(to)}
              className={cn(
                'relative flex h-[38px] w-full items-center gap-3 px-4 text-left hover:text-(--g-teal)',
                active ? 'font-semibold text-(--g-teal)' : 'text-[#4d4d4d]'
              )}
            >
              {active && <span className='absolute inset-y-0.5 left-0 w-[3px] bg-(--g-teal)' />}
              <Icon size={20} strokeWidth={1.8} />
              {label}
            </button>
            {active &&
              children?.map(([name, link]) => (
                <button
                  key={link}
                  type='button'
                  onClick={() => go(link)}
                  className={cn(
                    'flex h-9 w-full items-center pl-12 text-left hover:text-(--g-teal)',
                    path.startsWith(link) ? 'font-semibold text-(--g-teal)' : 'text-[#4d4d4d]'
                  )}
                >
                  {name}
                </button>
              ))}
          </div>
        );
      })}
    </nav>
  );
}

function Shell({
  parts,
  children,
  surface
}: {
  parts: string[];
  children: React.ReactNode;
  surface: SurfaceProps['surface'];
}): React.JSX.Element {
  const { navigate, path } = useNav();
  const company = useCompany();
  const account = currentAccount(SERVICE);
  const plan = payroll.use((s) => s.setup?.plan);
  const [drawer, setDrawer] = useState(false);
  const todos = useTodos();
  const here = parts[0] ?? 'home';
  const atHome = here === 'home';
  const me = (
    <Menu
      align='end'
      trigger={
        <button
          type='button'
          aria-label='Account'
          className='flex items-center gap-2 rounded-md p-1 text-left'
        >
          <Avatar name={account?.displayName ?? ''} src={account?.avatarUrl} size={32} />
          <span className='hidden text-[13px] leading-4 @4xl:block'>
            <b className='block font-semibold'>{account?.displayName}</b>
            {company?.name}
          </span>
        </button>
      }
      items={[
        { label: 'Settings', onSelect: () => navigate('/settings') },
        { label: 'Sign out', onSelect: () => account && signOut(SERVICE) }
      ]}
    />
  );
  return (
    <div className='flex h-full flex-col'>
      <header
        className={cn(
          'flex h-[58px] shrink-0 items-center gap-3 border-b px-3 @4xl:px-4',
          atHome
            ? 'border-transparent bg-(--g-deep) text-white @4xl:border-(--g-line) @4xl:bg-white @4xl:text-(--g-text)'
            : 'border-(--g-line)'
        )}
      >
        <button
          type='button'
          aria-label='Menu'
          className='grid size-10 place-items-center rounded-md @4xl:hidden'
          onClick={() => setDrawer(true)}
        >
          <MenuIcon size={24} />
        </button>
        <button
          type='button'
          aria-label='Gusto home'
          className={cn(atHome && '[&_svg]:fill-white @4xl:[&_svg]:fill-[#f45d48]')}
          onClick={() => navigate('/home')}
        >
          <Wordmark />
        </button>
        <span className='hidden h-8 items-center rounded-md border border-(--g-edge) px-3 text-[13px] font-semibold @4xl:flex'>
          {plan === 'plus' ? 'Plus' : 'Simple'}
        </span>
        <span className='flex-1' />
        <PeopleSearch dark={atHome} />
        <button
          type='button'
          aria-label='Time off'
          className='hidden size-10 place-items-center rounded-md text-(--g-soft) hover:bg-(--g-box) @4xl:grid'
          onClick={() => navigate('/time-off')}
        >
          <CalendarClock size={22} />
        </button>
        {me}
      </header>
      <div className='flex min-h-0 flex-1'>
        <aside className='hidden w-[214px] shrink-0 overflow-y-auto border-r border-(--g-line) @4xl:block'>
          <Sections here={here} path={path} />
        </aside>
        <main className='min-w-0 flex-1 overflow-y-auto'>{children}</main>
      </div>
      {surface === 'app' && (
        <nav
          aria-label='Tabs'
          className='flex h-[60px] shrink-0 border-t border-(--g-line) bg-white @4xl:hidden'
        >
          {SECTIONS.filter(({ label }) => ['Home', 'People', 'Pay', 'Time & attendance'].includes(label)).map(
            ({ to, label, icon: Icon, at }) => (
              <button
                key={to}
                type='button'
                aria-current={at.includes(here) ? 'page' : undefined}
                onClick={() => navigate(to)}
                className={cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[12px]',
                  at.includes(here) ? 'font-semibold text-(--g-teal)' : 'text-(--g-soft)'
                )}
              >
                <Icon size={23} strokeWidth={at.includes(here) ? 2.2 : 1.8} />
                {label.replace('Time & attendance', 'Time off')}
                {to === '/home' && todos.some((t) => t.urgent) && (
                  <span className='absolute top-2 left-1/2 ml-2 size-2 rounded-full bg-(--g-coral)' />
                )}
              </button>
            )
          )}
        </nav>
      )}
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Menu'
        placement='left'
        className={cn(look.root, 'w-[280px] max-w-[85cqw] overflow-y-auto bg-white')}
      >
        <div className='flex h-[58px] items-center border-b border-(--g-line) px-4'>
          <Wordmark />
        </div>
        <Sections here={here} path={path} onGo={() => setDrawer(false)} />
      </Dialog>
    </div>
  );
}

function PeopleSearch({ dark }: { dark: boolean }): React.JSX.Element {
  const team = useEmployees();
  const [words, setWords] = useState('');
  const [open, setOpen] = useState(false);
  const found = words.trim()
    ? team
        .filter((e) =>
          `${getActor(e.actorId)?.name} ${e.title} ${e.department}`
            .toLowerCase()
            .includes(words.trim().toLowerCase())
        )
        .slice(0, 6)
    : [];
  return (
    <div
      className='relative min-w-0 @4xl:w-[300px]'
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <label
        className={cn(
          'flex h-10 items-center gap-2 rounded-md border px-3',
          dark ? 'border-white/50 @4xl:border-(--g-edge)' : 'border-(--g-edge)'
        )}
      >
        <Search size={18} className='shrink-0 opacity-70' />
        <input
          value={words}
          placeholder='Search people'
          aria-label='Search people'
          className='w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-current placeholder:opacity-70'
          onFocus={() => setOpen(true)}
          onChange={({ target }) => {
            setWords(target.value);
            setOpen(true);
          }}
        />
      </label>
      {open && words.trim() && (
        <div className='absolute top-12 right-0 z-20 w-[280px] max-w-[80cqw] rounded-md border border-(--g-line) bg-white py-1 text-(--g-text) shadow-lg @4xl:w-full'>
          {found.map((e) => (
            <span key={e.id} onClick={() => setOpen(false)}>
              <To to={`/people/${e.id}`} className='flex items-center gap-3 px-3 py-2 hover:bg-(--g-box)'>
                <Head id={e.actorId} size={32} />
                <span className='min-w-0 text-[14px] leading-5'>
                  <b className='block truncate font-semibold'>{getActor(e.actorId)?.name}</b>
                  <span className='block truncate text-(--g-soft)'>{e.title}</span>
                </span>
              </To>
            </span>
          ))}
          {!found.length && (
            <p className='px-3 py-2 text-[14px] text-(--g-soft)'>Nobody here is called that.</p>
          )}
        </div>
      )}
    </div>
  );
}
