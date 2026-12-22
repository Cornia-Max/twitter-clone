import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { DAY, MINUTE } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { duration } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { compute, datacenter, useSites } from '../../engine';
import { isActive, useIncidents } from '../shared/incidents';
import { cityOf, dateTime } from '../shared/labels';
import { Badge, Cell, Empty, FOCUS, Panel, Select, SEVERITY, Table } from './kit';
import { concerns } from './logic';
import { SiteMap } from './map';
import type { Hazard } from '@/contracts/compute';

const KIND: Record<Hazard['kind'], string> = {
  hurricane: 'Hurricane',
  storm: 'Storm',
  flood: 'Flood',
  heatwave: 'Heat',
  winter_storm: 'Winter storm',
  wildfire: 'Wildfire',
  earthquake: 'Earthquake',
  grid_failure: 'Power grid',
  fiber_cut: 'Fibre cut',
  cooling_failure: 'Cooling',
  hardware_failure: 'Hardware',
  maintenance: 'Maintenance'
};
const PHASE = {
  announced: 'Announced',
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved'
};

const when = (h: Hazard, now: number): string => {
  if (h.startsAt > now) return `starts in ${duration(h.startsAt - now)}`;
  if (isActive(h, now)) return now - h.startsAt < MINUTE ? 'just now' : `for ${duration(now - h.startsAt)}`;
  return `${dateTime(h.startsAt)}, lasted ${duration((h.endsAt ?? now) - h.startsAt)}`;
};

/** One incident; opens to its timeline. */
export function HazardRow({ hazard: h, now }: { hazard: Hazard; now: number }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const affected = h.machineIds.flatMap((id) => compute.machine(id)?.name ?? []);
  return (
    <li className='text-[13px]'>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn('flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-white/3', FOCUS)}
      >
        <span
          className='mt-1.5 size-2 shrink-0 rounded-full'
          style={{ background: isActive(h, now) ? SEVERITY[h.severity].colour : '#6e7079' }}
          aria-hidden
        />
        <span className='min-w-0 flex-1'>
          <span className='block text-[#e6e6f0]'>{h.title}</span>
          <span className='block text-xs text-[#8e8f9a]'>
            {KIND[h.kind]}
            {h.regionId ? `, ${cityOf(h.regionId)}` : ''}, {when(h, now)}
          </span>
        </span>
        <Badge colour={SEVERITY[h.severity].colour}>{SEVERITY[h.severity].label}</Badge>
        <ChevronDown size={15} className={cn('mt-0.5 shrink-0 text-[#8e8f9a]', open && 'rotate-180')} />
      </button>
      {open && (
        <div className='grid grid-cols-1 gap-2 pr-3 pb-3 pl-7.5 text-[#ccccdc]'>
          <p>{h.detail}</p>
          {affected.length > 0 && <p>Servers: {affected.join(', ')}</p>}
          {!!h.updates?.length && (
            <ol className='grid grid-cols-1 gap-2 border-l border-[#34363d] pl-3'>
              {[...h.updates].reverse().map((u) => (
                <li key={`${u.at}:${u.status}:${u.text}`}>
                  <span className='font-medium text-[#e6e6f0]'>{PHASE[u.status]}</span>
                  <span className='ml-2 text-xs text-[#8e8f9a]'>{dateTime(u.at)}</span>
                  <span className='block'>{u.text}</span>
                </li>
              ))}
            </ol>
          )}
          {h.source === 'live' && h.sourceUrl ? (
            <button
              type='button'
              className='flex items-center gap-1.5 justify-self-start text-xs text-[#6e9fff] hover:underline'
              onClick={() => openUrl(h.sourceUrl as string)}
            >
              {new URL(h.sourceUrl).host} <ExternalLink size={12} />
            </button>
          ) : (
            h.source === 'simulated' && (
              <SimMark provenance='simulated' className='justify-self-start text-xs text-[#8e8f9a]' />
            )
          )}
        </div>
      )}
    </li>
  );
}

export function HazardsPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const { hazards: all, now } = useIncidents();
  const [scope, setScope] = useState<'sites' | 'all'>('sites');
  const sites = useSites().filter((s) => s.status !== 'closed');
  const shown = all
    .filter((h) => scope === 'all' || sites.some((s) => concerns(h, s)))
    .sort((a, b) => b.startsAt - a.startsAt);
  const current = shown.filter((h) => isActive(h, now) || h.startsAt > now);
  const past = shown.filter((h) => !current.includes(h));
  return (
    <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
      <Panel flush>
        <SiteMap sites={sites} hazards={all} now={now} onOpen={(site) => go(`/site/${site.id}/incidents`)} />
      </Panel>
      {sites.length > 0 && (
        <Panel title='Weather at your sites' flush>
          <Table
            head={['Site', 'Region', 'Outside now', 'High, next 24 h', 'High, last 7 days']}
            right={[2, 3, 4]}
          >
            {sites.map((site) => {
              const sample = (from: number, to: number): number =>
                Math.max(
                  ...Array.from(
                    { length: 24 },
                    (_, i) => datacenter.climate(site.id, from + ((to - from) * i) / 23)?.outsideC ?? -99
                  )
                );
              return (
                <tr key={site.id}>
                  <Cell>{site.name}</Cell>
                  <Cell>{cityOf(site.regionId)}</Cell>
                  <Cell right>{datacenter.climate(site.id, now)?.outsideC.toFixed(1)}°C</Cell>
                  <Cell right>{sample(now, now + DAY).toFixed(1)}°C</Cell>
                  <Cell right>{sample(now - 7 * DAY, now).toFixed(1)}°C</Cell>
                </tr>
              );
            })}
          </Table>
        </Panel>
      )}
      <Panel
        title='Active and announced'
        flush
        actions={
          <Select
            aria-label='Scope'
            className='h-7! w-44!'
            value={scope}
            onChange={(e) => setScope(e.target.value as typeof scope)}
          >
            <option value='sites'>Near your sites</option>
            <option value='all'>All watched regions</option>
          </Select>
        }
      >
        {current.length ? (
          <ul className='divide-y divide-[#25272d] border-t border-[#25272d]'>
            {current.map((h) => (
              <HazardRow key={h.id} hazard={h} now={now} />
            ))}
          </ul>
        ) : (
          <Empty>Nothing active. Regions are watched while you have machines or a site in them.</Empty>
        )}
      </Panel>
      {past.length > 0 && (
        <Panel title='Past' flush>
          <ul className='divide-y divide-[#25272d] border-t border-[#25272d]'>
            {past.slice(0, 60).map((h) => (
              <HazardRow key={h.id} hazard={h} now={now} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
