import { Suspense, useState } from 'react';
import cn from 'clsx';
import {
  AtSign,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronsUpDown,
  FileText,
  Flag,
  Handshake,
  House,
  Landmark,
  ListTodo,
  LogOut,
  Map as MapIcon,
  Menu as MenuIcon,
  PanelsTopLeft,
  Scale,
  Swords,
  Search,
  ShieldAlert,
  ShipWheel,
  UserRoundX,
  Users,
  UsersRound,
  WandSparkles
} from 'lucide-react';
import { findOrg } from '@/world/orgs';
import { playerName, getPlayer } from '@/world/player';
import { openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { doorsOf } from '@/world/console-sections';
import { activeSeat, useSeats } from '@/world/seats';
import { workAddress } from '../engine/opening';
import { consoleUrl, edit, hq, keyOf, logged, runs, talks, trust, unread } from '../engine/state';
import { Finder } from './finder';
import { FirmLogo } from './logo';
import { Opening } from './opening';
import { Autopilot } from './sections/autopilot';
import { Board } from './sections/board';
import { Brand } from './sections/brand';
import { Finance } from './sections/finance';
import { Front } from './sections/front';
import { Home } from './sections/home';
import { Legal } from './sections/legal';
import { Levers, useLeverCount } from './sections/levers';
import { Partners, usePartnerRows } from './sections/partners';
import { Offices } from './sections/offices';
import { Ownership } from './sections/ownership';
import { People } from './sections/people';
import { Policy } from './sections/policy';
import { Requests } from './sections/requests';
import { Accounts, Review } from './sections/review';
import { Roadmap } from './sections/roadmap';
import { Security } from './sections/security';
import { Social } from './sections/social';
import { accentOf, Console, HOVER, IconButton, INK, LINE, QUIET } from './kit';
import type { ComponentType } from 'react';
import type { ConsoleDoor } from '@/world/console-sections';
import type { LucideIcon } from 'lucide-react';
import type { ConsoleContext } from './kit';
import type { Firm } from '../engine/state';

interface Section {
  id: string;
  label: string;
  icon: LucideIcon;
  page: ComponentType;
  group: string;
  only?: 'platform' | 'seat' | 'owner' | 'held';
}
export const SECTIONS: Section[] = [
  { id: '', label: 'Home', icon: House, page: Home, group: '' },
  { id: 'requests', label: 'Requests', icon: ListTodo, page: Requests, group: '' },
  { id: 'autopilot', label: 'Autopilot', icon: ShipWheel, page: Autopilot, group: '' },
  { id: 'partners', label: 'Partners', icon: Handshake, page: Partners, group: '' },
  { id: 'people', label: 'People', icon: Users, page: People, group: 'Company' },
  { id: 'offices', label: 'Offices', icon: Building2, page: Offices, group: 'Company' },
  { id: 'finance', label: 'Finance', icon: Landmark, page: Finance, group: 'Company' },
  {
    id: 'ownership',
    label: 'Ownership',
    icon: BriefcaseBusiness,
    page: Ownership,
    group: 'Company',
    only: 'owner'
  },
  { id: 'board', label: 'Board', icon: UsersRound, page: Board, group: 'Company', only: 'seat' },
  { id: 'roadmap', label: 'Roadmap', icon: MapIcon, page: Roadmap, group: 'Product' },
  {
    id: 'front',
    label: 'Change the website',
    icon: WandSparkles,
    page: Front,
    group: 'Product',
    only: 'held'
  },
  { id: 'brand', label: 'Website and brand', icon: PanelsTopLeft, page: Brand, group: 'Product' },
  { id: 'social', label: 'X account', icon: AtSign, page: Social, group: 'Product' },
  { id: 'review', label: 'Review queue', icon: Flag, page: Review, group: 'Users', only: 'platform' },
  { id: 'accounts', label: 'Accounts', icon: UserRoundX, page: Accounts, group: 'Users', only: 'platform' },
  { id: 'policy', label: 'Policy', icon: FileText, page: Policy, group: 'Users', only: 'platform' },
  { id: 'levers', label: 'Leverage', icon: Swords, page: Levers, group: 'Risk' },
  { id: 'legal', label: 'Legal', icon: Scale, page: Legal, group: 'Risk' },
  { id: 'security', label: 'Security', icon: ShieldAlert, page: Security, group: 'Risk' }
];
export const sectionsOf = (firm: Firm): Section[] =>
  SECTIONS.filter(({ only }) =>
    only === 'platform'
      ? firm.platform
      : only === 'held'
        ? firm.kind === 'held'
        : !only || (only === 'seat') === !!activeSeat(firm.id)
  );

function useCounts(firm: Firm): Record<string, number> {
  const threads = talks.use((s) => s.byId);
  const cases = trust.use((s) => s.cases);
  const partners = usePartnerRows(firm.id);
  const levers = useLeverCount(firm.id);
  const mine = Object.values(threads).filter((t) => t.firmId === firm.id);
  const news = (kind: string): number => mine.filter((t) => t.kind === kind && unread(t)).length;
  return {
    levers,
    requests: mine.filter((t) => t.order?.stage === 'proposed' || (t.kind === 'order' && unread(t))).length,
    partners: partners.filter(({ stage }) => stage === 'sign' || stage === 'answered').length,
    people: news('person'),
    board: news('board'),
    social: news('contact') + firm.posts.filter(({ status }) => status === 'draft').length,
    accounts: news('appeal'),
    review: cases.filter((c) => c.firmId === firm.id && c.status === 'open').length,
    security: firm.incidents.filter(({ status }) => status === 'open').length,
    ownership: firm.bids.filter(({ status }) => status === 'open').length
  };
}

function Nav({
  firm,
  current,
  go,
  className
}: {
  firm: Firm;
  current: string;
  go: (path: string) => void;
  className?: string;
}): React.JSX.Element {
  const counts = useCounts(firm);
  const sections: (Pick<Section, 'id' | 'label' | 'group'> &
    Pick<ConsoleDoor, 'icon'> & { open?: () => void })[] = [...sectionsOf(firm), ...doorsOf(firm.id)];
  return (
    <nav aria-label={firm.tool} className={cn('space-y-3.5 text-[13px]', className)}>
      {[...new Set(sections.map(({ group }) => group))].map((group) => (
        <div key={group}>
          {group && <div className={cn('mb-1 px-2.5 text-[11.5px] font-medium', QUIET)}>{group}</div>}
          {sections
            .filter((s) => s.group === group)
            .map(({ id, label, icon: Icon, open }) => (
              <button
                key={id}
                type='button'
                aria-current={id === current ? 'page' : undefined}
                onClick={() => (open ? open() : go(`/${id}`))}
                className={cn(
                  'flex h-[30px] w-full items-center gap-2.5 rounded-[5px] px-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60 @max-[48rem]/console:h-10',
                  id === current
                    ? cn('bg-[color-mix(in_oklab,var(--ac)_12%,transparent)] font-medium', INK)
                    : HOVER
                )}
              >
                <Icon size={15} strokeWidth={1.8} className={id === current ? '' : QUIET} />
                <span className='min-w-0 flex-1 truncate'>{label}</span>
                {!!counts[id] && <span className={cn('text-[12px] tabular-nums', QUIET)}>{counts[id]}</span>}
              </button>
            ))}
        </div>
      ))}
    </nav>
  );
}

/** What the organisation is called outside this world, whatever its owner renamed it to. */
const realNameOf = (firm: Firm): string => (firm.domain && findOrg(firm.domain)?.name) || firm.name;

export function Shell({
  firm,
  parts,
  go,
  back,
  onSwitch
}: {
  firm: Firm;
  parts: string[];
  go: ConsoleContext['go'];
  back: () => void;
  /** In the app one console leads to the next; on the web each has its own address. */
  onSwitch?: (key: string | null) => void;
}): React.JSX.Element {
  const [drawer, setDrawer] = useState(false);
  const [finding, setFinding] = useState(false);
  useSeats();
  const firms = Object.values(hq.use((s) => s.firms)).filter(({ id }) => runs(id));
  const section = sectionsOf(firm).find(({ id }) => id === (parts[0] ?? ''));
  const SectionPage = section?.page;
  const signOut = (): void => {
    logged(firm.id, playerName(), 'Signed out');
    edit(firm.id, (f) => void delete f.signedInUntil);
  };
  const switcher = (
    <Menu
      align='start'
      label='Companies'
      trigger={
        <button
          type='button'
          className={cn(
            'flex h-9 max-w-full min-w-0 items-center gap-2 rounded-[5px] px-1.5 text-left',
            HOVER
          )}
        >
          <FirmLogo firm={firm} size={22} />
          <span className='truncate text-[14px] font-semibold'>{firm.tool}</span>
          <ChevronsUpDown size={13} className={QUIET} />
        </button>
      }
      items={[
        ...firms.map((f) => ({
          label: f.name,
          description: f.domain ? `admin.${f.domain}` : f.tool,
          icon: <FirmLogo firm={f} size={18} />,
          hint: f.id === firm.id ? <Check size={14} /> : undefined,
          onSelect: () => {
            if (f.id === firm.id) go('/');
            else if (onSwitch) onSwitch(keyOf(f));
            else if (f.domain) openUrl(consoleUrl(f));
          }
        })),
        'divider',
        onSwitch && { label: 'All companies', onSelect: () => onSwitch(null) },
        !!firm.domain && { label: 'Sign out', icon: <LogOut size={15} />, onSelect: signOut }
      ]}
    />
  );

  return (
    <Console value={{ firm, go, back, rest: parts.slice(1) }}>
      <div
        style={accentOf(firm.accent)}
        className='flex h-full flex-col bg-[#f7f8f9] font-sans text-[13px] text-[#1b1d21] @container/console dark:bg-[#131417] dark:text-[#e8eaed]'
      >
        <div className='h-[3px] shrink-0 bg-[var(--ac)]' />
        <header
          className={cn(
            'flex h-12 shrink-0 items-center gap-2 border-b bg-white px-2.5 dark:bg-[#17181b]',
            LINE
          )}
        >
          <IconButton label='Sections' className='@3xl/console:hidden' onClick={() => setDrawer(true)}>
            <MenuIcon size={18} />
          </IconButton>
          <div className='min-w-0 @3xl/console:w-[196px]'>{switcher}</div>
          <button
            type='button'
            onClick={() => setFinding(true)}
            className={cn(
              'ml-auto flex h-8 w-full max-w-[420px] items-center gap-2 rounded-[5px] border px-2.5 text-left @max-[48rem]/console:w-9 @max-[48rem]/console:border-transparent @3xl/console:mr-auto @3xl/console:ml-0',
              LINE,
              QUIET,
              HOVER
            )}
            aria-label='Search people, requests, accounts'
          >
            <Search size={15} className='shrink-0' />
            <span className='truncate @max-[48rem]/console:hidden'>Search people, requests, accounts</span>
          </button>
          {firm.real && <SimMark provenance='simulated' />}
          <span title={firm.domain ? workAddress(firm) : playerName()} className='shrink-0 pr-1'>
            <Avatar src={getPlayer()?.avatarUrl} name={playerName()} size={26} />
          </span>
        </header>
        <div className='flex min-h-0 flex-1'>
          <aside
            className={cn(
              'hidden w-[216px] shrink-0 overflow-y-auto border-r bg-white px-2.5 py-3 @3xl/console:block dark:bg-[#17181b]',
              LINE
            )}
          >
            <Nav firm={firm} current={section?.id ?? '-'} go={go} />
          </aside>
          <main key={parts.join('/')} className='min-w-0 flex-1 overflow-y-auto'>
            <Suspense>
              {firm.stage === 'opening' && section?.id !== 'front' ? (
                <Opening />
              ) : SectionPage ? (
                <SectionPage />
              ) : (
                <div className='p-8 text-center'>
                  <h1 className='text-[15px] font-semibold'>There is no such page</h1>
                  <button type='button' className={cn('mt-2 underline', INK)} onClick={() => go('/')}>
                    Go to Home
                  </button>
                </div>
              )}
            </Suspense>
            {firm.real && firm.stage === 'ready' && (
              <p
                className={cn('mx-auto max-w-[70ch] px-4 pb-6 text-center text-[11.5px] text-pretty', QUIET)}
              >
                Simulated. {realNameOf(firm)} is a real organisation; the people, messages, users and books in
                this console are invented, and it has nothing to do with them.
              </p>
            )}
          </main>
        </div>
        <Dialog
          open={drawer}
          onClose={() => setDrawer(false)}
          label='Sections'
          placement='left'
          style={accentOf(firm.accent)}
          className='w-[272px] bg-white p-3 font-sans text-[#1b1d21] @container/console dark:bg-[#17181b] dark:text-[#e8eaed]'
        >
          <div className='mb-3 flex items-center gap-2 px-1.5 pt-1'>
            <FirmLogo firm={firm} size={22} />
            <span className='truncate text-[14px] font-semibold'>{firm.name}</span>
          </div>
          <Nav
            firm={firm}
            current={section?.id ?? '-'}
            go={(path) => {
              setDrawer(false);
              go(path);
            }}
          />
        </Dialog>
        {finding && <Finder onClose={() => setFinding(false)} />}
      </div>
    </Console>
  );
}
