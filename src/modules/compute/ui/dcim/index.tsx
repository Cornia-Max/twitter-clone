import { useState } from 'react';
import cn from 'clsx';
import {
  Building2,
  CloudLightning,
  LayoutDashboard,
  Menu as MenuIcon,
  Plus,
  Server,
  SquareActivity,
  Wrench
} from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { Dialog } from '@/ui/dialog';
import { useNodes, useSites, useWorkOrders } from '../../engine';
import { DealPage } from './building/deal';
import { HallPage } from './building/hall';
import { PropertyPage } from './building/list';
import { useBook } from './building/use';
import { Button, Empty, FOCUS } from './kit';
import { HazardsPage } from './hazards';
import { NodePage } from './node';
import { NodesPage } from './nodes';
import { Overview } from './overview';
import { Plans } from './plans';
import { SitePage } from './site';
import { WorkPage } from './work';
import type { LucideIcon } from 'lucide-react';
import type { SurfaceProps } from '@/contracts/module';

const PAGES: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/property', label: 'Buildings', icon: Building2 },
  { to: '/nodes', label: 'Servers', icon: Server },
  { to: '/work', label: 'Work orders', icon: Wrench },
  { to: '/hazards', label: 'Weather and hazards', icon: CloudLightning }
];
const DOTS = {
  building: '#5794f2',
  active: '#73bf69',
  past_due: '#ff9830',
  suspended: '#f2495c',
  closed: '#6e7079'
};

function Navigation({ path, go }: { path: string; go: (to: string) => void }): React.JSX.Element {
  const sites = useSites().filter((s) => s.status !== 'closed');
  const open = useWorkOrders({ open: true }).filter((w) => w.status === 'open').length;
  const row =
    'flex h-9 w-full items-center gap-2.5 px-4 text-left text-[13px] text-[#ccccdc] hover:bg-white/5 aria-[current]:bg-[#22252b] aria-[current]:text-white aria-[current]:shadow-[inset_2px_0_0_#ff780a]';
  return (
    <nav aria-label='Main' className='thin-scrollbar h-full w-56 overflow-y-auto bg-[#181b1f] py-2 font-sans'>
      {PAGES.map(({ to, label, icon: Icon }) => (
        <button
          key={to}
          type='button'
          aria-current={(to === '/property' ? path.startsWith(to) : path === to) ? 'page' : undefined}
          onClick={() => go(to)}
          className={cn(row, FOCUS)}
        >
          <Icon size={16} className='shrink-0 text-[#9fa0ab]' />
          <span className='flex-1 truncate'>{label}</span>
          {to === '/work' && open > 0 && (
            <span className='rounded-[2px] bg-[#f2495c]/20 px-1.5 text-[11px] text-[#ff8b99]'>{open}</span>
          )}
        </button>
      ))}
      <p className='flex items-center justify-between py-1 pt-4 pr-2 pl-4 text-xs text-[#8e8f9a]'>
        Sites
        <Button small tone='ghost' aria-label='New site' onClick={() => go('/sites/new')}>
          <Plus size={14} />
        </Button>
      </p>
      {sites.map((site) => (
        <button
          key={site.id}
          type='button'
          aria-current={path.startsWith(`/site/${site.id}`) ? 'page' : undefined}
          onClick={() => go(`/site/${site.id}`)}
          className={cn(row, FOCUS)}
        >
          <span
            className='size-2 shrink-0 rounded-full'
            style={{ background: DOTS[site.status] }}
            aria-hidden
          />
          <span className='truncate'>{site.name}</span>
        </button>
      ))}
      {sites.length === 0 && <p className='px-4 py-1 text-xs text-[#8e8f9a]'>None yet</p>}
    </nav>
  );
}

function Clock(): React.JSX.Element {
  const now = useNow(SECOND);
  return (
    <time className='text-xs text-[#9fa0ab] tabular-nums'>
      {new Date(now).toLocaleTimeString('en-GB', { timeZone: 'UTC' })} UTC
    </time>
  );
}

/** Data centre infrastructure management for the hardware the player owns. */
export default function Datacenter({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [drawer, setDrawer] = useState(false);
  const { pathname, searchParams } = new URL(path, 'https://dcim.local');
  const route = pathname.replace(/\/+$/, '') || '/';
  const [, first, id, tab, section] = route.split('/');
  const sites = useSites();
  const nodes = useNodes();
  const go = (to: string): void => {
    setDrawer(false);
    navigate(to);
  };
  const site = first === 'site' ? sites.find((s) => s.id === id) : undefined;
  const node = first === 'machine' ? nodes.find((n) => n.id === id) : undefined;
  const nodeSite = node && sites.find((s) => s.id === node.datacenterId);
  const book = useBook();
  const listing =
    first === 'property'
      ? id === 'deal'
        ? book.listings[book.pursuits[tab]?.listingId]
        : book.holdings[tab]?.listing
      : undefined;
  const crumbs: [string, string][] = listing
    ? [
        ['Buildings', '/property'],
        [listing.address, `/property/${id}/${tab}`]
      ]
    : site
      ? [[site.name, `/site/${site.id}`]]
      : node
        ? [
            [nodeSite?.name ?? '', `/site/${node.datacenterId}/racks`],
            [node.name, route]
          ]
        : route === '/sites/new'
          ? [['New site', route]]
          : [[PAGES.find((p) => p.to === route)?.label ?? 'Overview', route]];

  const page = (): React.JSX.Element => {
    if (site) return <SitePage key={site.id} site={site} tab={tab} go={go} />;
    if (node) return <NodePage key={node.id} node={node} go={go} />;
    if (first === 'machine' || first === 'site')
      return (
        <Empty action={<Button onClick={() => go('/')}>Back to the overview</Button>}>
          {first === 'site' ? 'This site does not exist.' : 'This server is no longer in service.'}
        </Empty>
      );
    if (first === 'property' && id === 'deal') return <DealPage key={tab} id={tab} go={go} />;
    if (first === 'property' && id === 'hall')
      return <HallPage key={tab} id={tab} tab={section} query={searchParams} go={go} />;
    if (first === 'property') return <PropertyPage go={go} />;
    if (route === '/sites/new') return <Plans initialRegion={searchParams.get('region') ?? ''} go={go} />;
    if (route === '/nodes') return <NodesPage go={go} />;
    if (route === '/work') return <WorkPage go={go} />;
    if (route === '/hazards') return <HazardsPage go={go} />;
    return <Overview go={go} />;
  };

  return (
    <div className='flex h-full flex-col bg-[#111217] font-sans text-[#ccccdc] [color-scheme:dark] @container'>
      <header className='flex h-11 shrink-0 items-center gap-2 border-b border-[#25272d] bg-[#181b1f] px-2 @4xl:px-4'>
        <Button
          tone='ghost'
          className='px-1.5! @4xl:hidden'
          aria-label='Menu'
          onClick={() => setDrawer(true)}
        >
          <MenuIcon size={18} />
        </Button>
        <button
          type='button'
          onClick={() => go('/')}
          className={cn('flex items-center gap-2 text-sm font-semibold text-white', FOCUS)}
        >
          <SquareActivity size={20} className='text-[#ff780a]' />
          <span className='hidden @lg:inline'>DCIM</span>
        </button>
        <ol className='flex min-w-0 flex-1 items-center text-[13px]' aria-label='Breadcrumb'>
          {crumbs.map(([label, to], i) => (
            <li key={to} className='flex min-w-0 items-center'>
              <span className='px-1.5 text-[#6e7079]' aria-hidden>
                /
              </span>
              <button
                type='button'
                onClick={() => go(to)}
                className={cn(
                  'truncate',
                  i === crumbs.length - 1 ? 'text-white' : 'text-[#9fa0ab] hover:text-white'
                )}
              >
                {label}
              </button>
            </li>
          ))}
        </ol>
        <Clock />
      </header>
      <div className='flex min-h-0 flex-1'>
        <aside className='hidden shrink-0 border-r border-[#25272d] @4xl:block'>
          <Navigation path={route} go={go} />
        </aside>
        <main
          key={`${first}/${id ?? ''}/${first === 'property' ? tab : ''}`}
          className='thin-scrollbar min-w-0 flex-1 overflow-y-auto @container'
        >
          {page()}
        </main>
      </div>
      <Dialog open={drawer} onClose={() => setDrawer(false)} label='Menu' placement='left'>
        <Navigation path={route} go={go} />
      </Dialog>
    </div>
  );
}
