import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { compute, datacenter, useHostPayouts, useNodes, useSites, useWorkOrders } from '../../engine';
import { HOST_FEE } from '../../engine/datacenter/rental';
import { isActive, useIncidents } from '../shared/incidents';
import { cityOf, dateOnly, isUp } from '../shared/labels';
import { Badge, Button, Cell, Empty, LinkButton, Meter, Panel, Stat, Stats, Table } from './kit';
import { HazardRow } from './hazards';
import { availability, concerns, dollars, economicsOf, kw } from './logic';
import { SiteMap } from './map';
import { WorkList } from './work';
import type { Site } from '@/contracts/compute';

export const SITE_STATUS: Record<Site['status'], { label: string; colour: string }> = {
  building: { label: 'In delivery', colour: '#5794f2' },
  active: { label: 'In service', colour: '#73bf69' },
  past_due: { label: 'Invoice overdue', colour: '#ff9830' },
  suspended: { label: 'Power cut', colour: '#f2495c' },
  closed: { label: 'Closed', colour: '#6e7079' }
};

export function Overview({ go }: { go: (to: string) => void }): React.JSX.Element {
  const now = useNow(MINUTE / 2);
  const all = useSites();
  const sites = all.filter((s) => s.status !== 'closed');
  const nodes = useNodes();
  const { hazards, now: at } = useIncidents();
  const work = useWorkOrders({ open: true });
  const { owedCents } = useHostPayouts();
  const live = useMemo(
    () => sites.map((site) => ({ site, climate: datacenter.climate(site.id, now) })),
    [sites, now]
  );
  const uptime = useMemo(() => availability(nodes, compute.uptimeMs, now, 30), [nodes, now]);

  if (!sites.length)
    return (
      <div className='mx-auto grid max-w-5xl grid-cols-1 gap-3 p-3 @3xl:p-4'>
        <Panel flush>
          <Empty
            action={
              <span className='flex flex-wrap justify-center gap-2'>
                <Button tone='primary' onClick={() => go('/sites/new')}>
                  <Plus size={15} /> Compare locations
                </Button>
                <Button onClick={() => go('/property')}>Buildings of your own</Button>
              </span>
            }
          >
            <h1 className='text-lg font-medium text-white'>No sites yet</h1>
            <p className='max-w-md'>
              Start with a wall outlet at home, rent a cabinet or cage in a colocation facility, or build your
              own data centre.
            </p>
          </Empty>
        </Panel>
      </div>
    );

  const itKw = live.reduce((sum, l) => sum + (l.climate?.itKw ?? 0), 0);
  const facilityKw = live.reduce((sum, l) => sum + (l.climate?.facilityKw ?? 0), 0);
  const gpus = nodes.reduce((sum, n) => sum + n.gpuCount, 0);
  const gpusUp = nodes.reduce(
    (sum, n) => sum + (isUp(n.status) ? n.gpuCount - (n.deadGpus?.length ?? 0) : 0),
    0
  );
  const down = nodes.filter((n) => !isUp(n.status)).length;
  const inService = live.filter((l) => l.site.status !== 'building');
  const money = live.map((l) =>
    economicsOf(
      l.site,
      nodes.filter((n) => n.datacenterId === l.site.id),
      l.climate?.itKw ?? 0,
      HOST_FEE
    )
  );
  const cash = money
    .filter((_, i) => live[i].site.status !== 'building')
    .reduce((sum, m) => sum + m.rentCents + m.energyCents + m.insuranceCents, 0);
  const income = money.reduce((sum, m) => sum + m.incomeHourlyCents, 0);
  const near = hazards.filter((h) => isActive(h, at) && sites.some((s) => concerns(h, s)));
  const open = work.filter((w) => w.status === 'open').length;

  return (
    <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
      <Stats>
        <Stat
          label='GPUs online'
          value={gpusUp}
          unit={`/ ${gpus}`}
          level={gpus === 0 ? 'plain' : gpusUp === gpus ? 'good' : 'warning'}
          detail={`${nodes.length} ${nodes.length === 1 ? 'server' : 'servers'}${down ? `, ${down} not online` : ''}`}
        />
        <Stat
          label='IT load'
          value={kw(itKw)}
          detail={`${kw(inService.reduce((s, l) => s + l.site.powerKw, 0))} available`}
        />
        <Stat
          label='Facility PUE'
          value={itKw > 0 ? (facilityKw / itKw).toFixed(2) : '-'}
          detail={`${kw(facilityKw)} at the meter`}
        />
        <Stat
          label='Availability, 30 days'
          value={uptime.share === null ? '-' : `${(Math.floor(uptime.share * 1e5) / 1000).toFixed(2)}%`}
          level={
            uptime.share === null
              ? 'plain'
              : uptime.share >= 0.999
                ? 'good'
                : uptime.share >= 0.98
                  ? 'warning'
                  : 'bad'
          }
          detail='All servers'
        />
        <Stat
          label='Running cost'
          value={dollars(cash)}
          unit='/mo'
          detail={
            income > 0
              ? `${usd(Math.round(income))}/hr rental income`
              : `${usd(Math.round(owedCents))} payout pending`
          }
        />
        <Stat
          label='Open tickets'
          value={open}
          level={open ? 'warning' : 'good'}
          detail={work.length > open ? `${work.length - open} in progress` : 'Nothing in progress'}
        />
      </Stats>
      <div className='grid grid-cols-1 gap-2 @5xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]'>
        <Panel
          title='Sites'
          flush
          actions={
            <Button small onClick={() => go('/hazards')}>
              Hazards
            </Button>
          }
        >
          <SiteMap sites={sites} hazards={hazards} now={at} onOpen={(site) => go(`/site/${site.id}`)} />
        </Panel>
        <Panel title='Active hazards near your sites' flush>
          {near.length ? (
            <ul className='divide-y divide-[#25272d] border-t border-[#25272d]'>
              {near.slice(0, 6).map((h) => (
                <HazardRow key={h.id} hazard={h} now={at} />
              ))}
            </ul>
          ) : (
            <Empty>No weather, seismic or grid alerts in the regions of your sites.</Empty>
          )}
        </Panel>
      </div>
      <Panel
        title='Locations'
        flush
        actions={
          <Button small tone='primary' onClick={() => go('/sites/new')}>
            <Plus size={13} /> New site
          </Button>
        }
      >
        <Table
          head={['Name', 'Region', 'Status', 'Servers', 'Power', 'Inlet', 'Outside', 'Cost per month']}
          right={[3, 5, 6, 7]}
        >
          {live.map(({ site, climate }, i) => (
            <tr key={site.id} className='hover:bg-white/3'>
              <Cell>
                <LinkButton onClick={() => go(`/site/${site.id}`)}>{site.name}</LinkButton>
              </Cell>
              <Cell>{cityOf(site.regionId)}</Cell>
              <Cell>
                <Badge colour={SITE_STATUS[site.status].colour}>{SITE_STATUS[site.status].label}</Badge>
                {site.status === 'building' && (
                  <span className='ml-2 text-xs text-[#8e8f9a]'>
                    {dateOnly(site.readyAt)}, {Math.max(1, Math.ceil((site.readyAt - now) / DAY))} days
                  </span>
                )}
              </Cell>
              <Cell right>{nodes.filter((n) => n.datacenterId === site.id).length}</Cell>
              <Cell>
                <span className='flex min-w-40 items-center gap-2'>
                  <Meter share={climate?.powerLoad ?? 0} label='Power used' />
                  <span className='text-xs whitespace-nowrap'>
                    {(climate?.itKw ?? 0).toFixed(1)} / {kw(site.powerKw)}
                  </span>
                </span>
              </Cell>
              <Cell right className={(climate?.inletC ?? 0) > 32 ? 'text-[#f2495c]!' : undefined}>
                {site.status === 'building' ? '-' : `${climate?.inletC.toFixed(1)}°C`}
              </Cell>
              <Cell right>{climate ? `${climate.outsideC.toFixed(1)}°C` : '-'}</Cell>
              <Cell right>
                {site.status === 'building'
                  ? 'From handover'
                  : dollars(money[i].rentCents + money[i].energyCents + money[i].insuranceCents)}
              </Cell>
            </tr>
          ))}
        </Table>
      </Panel>
      {work.length > 0 && (
        <Panel title='Tickets and jobs' flush>
          <WorkList orders={work} go={go} />
        </Panel>
      )}
    </div>
  );
}
