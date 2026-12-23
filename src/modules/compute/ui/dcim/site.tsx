import { useMemo, useState } from 'react';
import cn from 'clsx';
import { Check } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import {
  compute,
  datacenter,
  regionById,
  useClimate,
  useNodes,
  useSiteBills,
  useStock,
  useWorkOrders
} from '../../engine';
import { isActive, useIncidents } from '../shared/incidents';
import { cityOf, countryName, dateOnly, dateTime, isUp } from '../shared/labels';
import { onHouseholdBill } from '../../engine/datacenter/sites';
import { Costs } from './costs';
import { Hardware } from './hardware';
import { HazardRow } from './hazards';
import { byProgress, Floor } from './building/floor';
import { holdingOfSite, property, useBook } from './building/use';
import { Badge, Button, Empty, Meter, Note, Panel, Stat, Stats, Tabs } from './kit';
import { availability, concerns, kw } from './logic';
import { NodeTable } from './nodes';
import { SITE_STATUS } from './overview';
import { PlantPanels } from './building/chain';
import { Power } from './power';
import { Racks } from './racks';
import { SiteSettings } from './site-settings';
import { MaintenanceDialog, Technicians, WorkList } from './work';
import type { NodeDay } from './logic';
import type { OwnedNode, Site } from '@/contracts/compute';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'racks', label: 'Racks' },
  { id: 'power', label: 'Power and cooling' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'work', label: 'Work orders' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'costs', label: 'Costs' },
  { id: 'settings', label: 'Settings' }
] as const;
type Tab = (typeof TABS)[number]['id'];

const barColour = (day: NodeDay): string =>
  day.share === null
    ? '#2c2f36'
    : day.share >= 0.9999
      ? '#73bf69'
      : day.share >= 0.95
        ? '#ff9830'
        : '#f2495c';
const percent = (share: number): string => `${(Math.floor(share * 1e5) / 1000).toFixed(2)}%`;

export function AvailabilityBars({
  nodes,
  now,
  days = 30
}: {
  nodes: OwnedNode[];
  now: number;
  days?: number;
}): React.JSX.Element {
  const result = useMemo(() => availability(nodes, compute.uptimeMs, now, days), [nodes, now, days]);
  return (
    <div>
      <div className='flex h-8 gap-[2px]'>
        {result.days.map((d) => (
          <span
            key={d.at}
            className='flex-1 rounded-[1px]'
            style={{ background: barColour(d) }}
            title={`${dateOnly(d.at)}: ${d.share === null ? 'no servers' : `${percent(d.share)} available`}`}
          />
        ))}
      </div>
      <p className='mt-1.5 flex justify-between text-xs text-[#8e8f9a]'>
        <span>{days} days ago</span>
        <span className='text-[#e6e6f0]'>
          {result.share === null ? 'No servers yet' : `${percent(result.share)} available`}
        </span>
        <span>Today</span>
      </p>
    </div>
  );
}

function Delivery({ site, now }: { site: Site; now: number }): React.JSX.Element {
  const done = Math.min(1, Math.max(0, (now - site.createdAt) / Math.max(1, site.readyAt - site.createdAt)));
  return (
    <Panel title={`Handover on ${dateOnly(site.readyAt)}`}>
      <Meter share={done} label='Progress' warnAt={2} badAt={3} />
      <ol className='mt-4 grid grid-cols-1 gap-3 text-[13px] @2xl:grid-cols-2 @5xl:grid-cols-5'>
        {[{ title: 'Signed', at: site.createdAt }, ...site.milestones].map((m) => {
          const reached = m.at <= now;
          return (
            <li key={m.title} className='flex items-start gap-2'>
              <span
                className={cn(
                  'mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border',
                  reached ? 'border-[#73bf69] bg-[#73bf69] text-black' : 'border-[#6e7079]'
                )}
              >
                {reached && <Check size={11} strokeWidth={3} />}
              </span>
              <span>
                <span className={cn('block', reached ? 'text-white' : 'text-[#9fa0ab]')}>{m.title}</span>
                <span className='text-xs text-[#8e8f9a]'>
                  {reached ? dateOnly(m.at) : `expected ${dateOnly(m.at)}`}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className='mt-4 text-xs text-[#8e8f9a]'>
        Hardware has lead times of its own. You can ask for quotes and order now so it arrives with the
        handover.
      </p>
    </Panel>
  );
}

/** A hall of one's own while it is being built. */
function Construction({
  site,
  now,
  go
}: {
  site: Site;
  now: number;
  go: (to: string) => void;
}): React.JSX.Element | null {
  const book = useBook();
  const holding = holdingOfSite(book, site.id);
  const project = holding?.projectId ? book.projects[holding.projectId] : undefined;
  const plan = holding && project && property()?.floorPlan(holding, project.plan, project.design);
  if (!holding || !project || !plan) return null;
  const running = project.tasks.filter((t) => t.startedAt && !t.doneAt);
  const waits = (trade: string): boolean => ['design', 'permit', 'supply', 'utility'].includes(trade);
  const names = (list: typeof running): string => list.map((t) => t.title).join(', ');
  const busy = running.filter((t) => !waits(t.trade));
  const waiting = running.filter((t) => waits(t.trade));
  return (
    <Panel
      title={`Ready about ${dateOnly(site.readyAt)}`}
      actions={
        <Button small tone='primary' onClick={() => go(`/property/hall/${holding.id}/works`)}>
          Building works
        </Button>
      }
    >
      <p className='mb-2 text-[13px] text-[#9fa0ab]'>
        {busy.length ? `On site now: ${names(busy)}. ` : 'Nobody is on site right now. '}
        {waiting.length > 0 && `Still open: ${names(waiting)}.`}
      </p>
      <Floor plan={plan} fill={byProgress(project, now)} className='max-h-[420px]' />
    </Panel>
  );
}

export function SitePage({
  site,
  tab,
  go
}: {
  site: Site;
  tab?: string;
  go: (to: string) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE / 2);
  const nodes = useNodes(site.id);
  const holding = holdingOfSite(useBook(), site.id);
  const climate = useClimate(site.id);
  const work = useWorkOrders({ siteId: site.id });
  const stock = useStock(site.id).filter((s) => s.kind === 'server' || s.kind === 'gpu');
  const bills = useSiteBills(site.id);
  const incidents = useIncidents();
  const hazards = incidents.hazards.filter((h) => concerns(h, site)).sort((a, b) => b.startsAt - a.startsAt);
  const [scheduling, setScheduling] = useState(false);
  const current: Tab = TABS.find((t) => t.id === tab)?.id ?? 'overview';
  const openWork = work.filter((w) => !['done', 'canceled'].includes(w.status));
  const unassigned = openWork.filter((w) => w.status === 'open');
  const active = hazards.filter((h) => isActive(h, incidents.now));
  const overdue = bills.filter((b) => b.status === 'failed');
  const region = regionById(site.regionId);
  const up = nodes.filter((n) => isUp(n.status)).length;
  const open = (next: Tab): void => go(`/site/${site.id}${next === 'overview' ? '' : `/${next}`}`);

  return (
    <>
      <header className='border-b border-[#25272d] bg-[#181b1f] px-3 pt-3 @3xl:px-4'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <h1 className='text-lg font-medium text-white'>{site.name}</h1>
          <Badge colour={SITE_STATUS[site.status].colour}>{SITE_STATUS[site.status].label}</Badge>
        </div>
        <p className='mb-1 text-xs text-[#8e8f9a]'>
          {[
            site.operator,
            holding?.listing.area ??
              (region && `${cityOf(site.regionId)}, ${countryName(region.countryCode)}`),
            `${kw(site.powerKw)}, ${site.racks} ${site.racks === 1 ? 'rack' : 'racks'}`
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <Tabs
          label='Site'
          value={current}
          onChange={open}
          tabs={TABS.map((t) => ({
            ...t,
            count:
              t.id === 'work'
                ? unassigned.length
                : t.id === 'incidents'
                  ? active.length
                  : t.id === 'costs'
                    ? overdue.length
                    : 0
          }))}
        />
      </header>
      <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
        {overdue.length > 0 && (
          <Note
            tone='error'
            action={
              <Button small tone='primary' onClick={() => open('costs')}>
                Pay now
              </Button>
            }
          >
            {usd(overdue.reduce((sum, b) => sum + b.totalCents, 0))} is overdue.{' '}
            {site.status === 'suspended'
              ? 'Power to your equipment is disconnected.'
              : `Power is disconnected on ${dateOnly(Math.min(...overdue.map((b) => b.at)) + 15 * DAY)}.`}
          </Note>
        )}
        {site.status === 'building' &&
          (site.plant ? <Construction site={site} now={now} go={go} /> : <Delivery site={site} now={now} />)}
        {current === 'overview' && (
          <>
            {site.status !== 'building' && (
              <Stats>
                <Stat
                  label='Servers online'
                  value={up}
                  unit={`/ ${nodes.length}`}
                  level={nodes.length ? (up === nodes.length ? 'good' : 'bad') : 'plain'}
                />
                <Stat label='IT load' value={kw(climate?.itKw ?? 0)} unit={`/ ${kw(site.powerKw)}`} />
                <Stat
                  label='Inlet air'
                  value={climate?.inletC.toFixed(1) ?? '-'}
                  unit='°C'
                  level={
                    (climate?.inletC ?? 0) >= 35 ? 'bad' : (climate?.inletC ?? 0) > 27 ? 'warning' : 'good'
                  }
                />
                <Stat
                  label='Outside'
                  value={climate?.outsideC.toFixed(1) ?? '-'}
                  unit='°C'
                  detail={holding?.listing.place.city ?? cityOf(site.regionId)}
                />
                <Stat
                  label='Open tickets'
                  value={unassigned.length}
                  level={unassigned.length ? 'warning' : 'good'}
                />
                <Stat
                  label={onHouseholdBill(site) ? 'Used this month' : 'Next invoice'}
                  unit={onHouseholdBill(site) ? 'kWh' : undefined}
                  value={
                    onHouseholdBill(site)
                      ? Math.round(datacenter.runningBill(site.id)?.kwh ?? 0).toLocaleString('en-US')
                      : new Date(site.nextBillAt).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric'
                        })
                  }
                />
              </Stats>
            )}
            {site.status === 'active' && !nodes.length && (
              <Panel flush>
                <Empty
                  action={
                    <Button tone='primary' onClick={() => open('hardware')}>
                      {stock.length ? 'Install hardware' : 'Buy hardware'}
                    </Button>
                  }
                >
                  {stock.length
                    ? 'The racks are empty. There is hardware in storage waiting to be installed.'
                    : 'The racks are empty. Order servers, or bring cards you already own.'}
                </Empty>
              </Panel>
            )}
            {nodes.length > 0 && (
              <>
                <Panel title='Availability'>
                  <AvailabilityBars nodes={nodes} now={now} />
                </Panel>
                <Panel title='Servers' flush>
                  <NodeTable nodes={nodes} go={go} hideSite />
                </Panel>
              </>
            )}
            {openWork.length > 0 && (
              <Panel title='Tickets and jobs' flush>
                <WorkList orders={openWork} go={go} hideSite />
              </Panel>
            )}
            {active.length > 0 && (
              <Panel title='Active incidents' flush>
                <ul className='divide-y divide-[#25272d] border-t border-[#25272d]'>
                  {active.map((h) => (
                    <HazardRow key={h.id} hazard={h} now={incidents.now} />
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}
        {current === 'racks' && <Racks site={site} nodes={nodes} go={go} />}
        {current === 'power' &&
          (site.status === 'building' ? (
            <Panel flush>
              <Empty>Measurements start with the handover on {dateOnly(site.readyAt)}.</Empty>
            </Panel>
          ) : (
            <>
              <PlantPanels key={site.id} site={site} />
              <Power site={site} nodes={nodes} />
            </>
          ))}
        {current === 'hardware' && <Hardware site={site} />}
        {current === 'work' && (
          <>
            <Technicians site={site} onSchedule={() => setScheduling(true)} />
            <Panel title='Work orders' flush>
              {work.length ? (
                <WorkList
                  hideSite
                  go={go}
                  orders={[...openWork, ...work.filter((w) => !openWork.includes(w))].slice(0, 60)}
                />
              ) : (
                <Empty>No work orders yet.</Empty>
              )}
            </Panel>
          </>
        )}
        {current === 'incidents' && (
          <Panel title='Incidents and hazards' flush>
            {hazards.length ? (
              <ul className='divide-y divide-[#25272d] border-t border-[#25272d]'>
                {hazards.slice(0, 80).map((h) => (
                  <HazardRow key={h.id} hazard={h} now={incidents.now} />
                ))}
              </ul>
            ) : (
              <Empty>Nothing has happened since {dateTime(site.createdAt)}.</Empty>
            )}
          </Panel>
        )}
        {current === 'costs' && <Costs site={site} nodes={nodes} go={go} />}
        {current === 'settings' && <SiteSettings site={site} nodes={nodes} go={go} />}
      </div>
      {scheduling && <MaintenanceDialog site={site} onClose={() => setScheduling(false)} />}
    </>
  );
}
