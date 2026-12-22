import { useMemo, useState } from 'react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { LineChart } from '@/ui/charts';
import { datacenter } from '../../engine';
import { CHART, Meter, Panel, Select, Stat, Stats } from './kit';
import { kw } from './logic';
import type { OwnedNode, Site, SiteClimate } from '@/contracts/compute';

const SPANS = { '6h': 6 * HOUR, '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY };
type Span = keyof typeof SPANS;

/** Intake temperatures from which servers throttle and switch themselves off. */
const THROTTLE_C = 35;
const SHUTDOWN_C = 43;

export function Power({ site, nodes }: { site: Site; nodes: OwnedNode[] }): React.JSX.Element {
  const [span, setSpan] = useState<Span>('24h');
  const now = useNow(MINUTE);
  const samples = useMemo(() => {
    const from = Math.max(site.readyAt, now - SPANS[span]);
    if (from >= now) return [];
    return Array.from({ length: 121 }, (_, i) =>
      datacenter.climate(site.id, from + ((now - from) * i) / 120)
    ).filter((c): c is SiteClimate => !!c);
  }, [site.id, site.readyAt, now, span]);
  const climate = datacenter.climate(site.id, now);
  const line = (pick: (c: SiteClimate) => number): { x: number; y: number }[] =>
    samples.map((c) => ({ x: c.at, y: pick(c) }));
  const rated = nodes.reduce((sum, n) => sum + n.watts, 0) / 1000;
  const celsius = (y: number): string => `${Math.round(y)}°C`;
  const kilowatts = (y: number): string => `${y < 10 ? y.toFixed(1) : Math.round(y)} kW`;
  const inlet = climate?.inletC ?? 0;
  return (
    <div className={`grid grid-cols-1 gap-2 ${CHART}`}>
      <Stats>
        <Stat
          label='IT load'
          value={(climate?.itKw ?? 0).toFixed(1)}
          unit={`/ ${kw(site.powerKw)}`}
          detail={`${kw(rated)} rated`}
        />
        <Stat
          label='At the meter'
          value={kw(climate?.facilityKw ?? 0)}
          detail='Cooling and losses included'
        />
        <Stat
          label='PUE'
          value={climate?.pue.toFixed(2) ?? '-'}
          detail={`${site.pue.toFixed(2)} by design`}
        />
        <Stat
          label='Inlet air'
          value={inlet.toFixed(1)}
          unit='°C'
          level={inlet >= THROTTLE_C ? 'bad' : inlet > 27 ? 'warning' : 'good'}
          detail={`Servers throttle at ${THROTTLE_C}°C`}
        />
        <Stat
          label='Cooling in use'
          value={`${Math.round((climate?.coolingLoad ?? 0) * 100)}%`}
          level={
            (climate?.coolingLoad ?? 0) > 1 ? 'bad' : (climate?.coolingLoad ?? 0) > 0.85 ? 'warning' : 'plain'
          }
          detail={`${climate?.outsideC.toFixed(1) ?? '-'}°C outside`}
        />
        <Stat
          label='Backup power'
          value={site.upsMinutes || site.generatorHours ? `${site.upsMinutes} min` : 'None'}
          level={site.upsMinutes ? 'plain' : 'warning'}
          detail={site.generatorHours ? `then ${site.generatorHours} h of fuel` : 'No generator'}
        />
      </Stats>
      <Panel
        title='Power'
        actions={
          <Select
            aria-label='Period'
            className='h-7! w-36!'
            value={span}
            onChange={(e) => setSpan(e.target.value as Span)}
          >
            <option value='6h'>Last 6 hours</option>
            <option value='24h'>Last 24 hours</option>
            <option value='7d'>Last 7 days</option>
            <option value='30d'>Last 30 days</option>
          </Select>
        }
      >
        <LineChart
          label='IT load and power at the meter'
          height={220}
          yZero
          formatY={kilowatts}
          series={[
            { name: 'IT load', points: line((c) => c.itKw) },
            { name: 'At the meter', points: line((c) => c.facilityKw) }
          ]}
          empty='No measurements yet'
        />
      </Panel>
      <div className='grid grid-cols-1 gap-2 @3xl:grid-cols-2'>
        <Panel title='Temperature'>
          <LineChart
            label='Inlet and outside temperature'
            height={200}
            formatY={celsius}
            referenceLines={
              inlet > 29
                ? [
                    { y: THROTTLE_C, label: 'Throttling' },
                    { y: SHUTDOWN_C, label: 'Shutdown' }
                  ]
                : undefined
            }
            series={[
              { name: 'Inlet', points: line((c) => c.inletC) },
              { name: 'Outside', points: line((c) => c.outsideC) }
            ]}
            empty='No measurements yet'
          />
        </Panel>
        <Panel title='Cooling capacity in use'>
          <LineChart
            label='Cooling capacity in use'
            height={200}
            area
            formatY={(y) => `${Math.round(y)}%`}
            series={[{ name: 'Cooling', color: 'var(--chart-2)', points: line((c) => c.coolingLoad * 100) }]}
            empty='No measurements yet'
          />
        </Panel>
      </div>
      <Panel title='Feeds'>
        <dl className='grid grid-cols-1 gap-x-8 gap-y-3 text-[13px] @2xl:grid-cols-2'>
          <div>
            <dt className='mb-1 flex justify-between'>
              Feed used <span className='tabular-nums'>{Math.round((climate?.powerLoad ?? 0) * 100)}%</span>
            </dt>
            <dd>
              <Meter share={climate?.powerLoad ?? 0} label='Feed used' />
            </dd>
          </div>
          <div>
            <dt className='mb-1 flex justify-between'>
              Reserved by nameplate{' '}
              <span className='tabular-nums'>{Math.round((rated / site.powerKw) * 100)}%</span>
            </dt>
            <dd>
              <Meter share={rated / site.powerKw} label='Reserved by nameplate' badAt={1.01} />
            </dd>
          </div>
          <div className='flex justify-between'>
            <dt className='text-[#9fa0ab]'>Redundancy</dt>
            <dd>{site.redundancy === 'none' ? 'None' : site.redundancy}</dd>
          </div>
          <div className='flex justify-between'>
            <dt className='text-[#9fa0ab]'>Uplink</dt>
            <dd>
              {site.uplinkGbps} Gb/s over {site.fibreCarriers}{' '}
              {site.fibreCarriers === 1 ? 'carrier' : 'carriers'}
            </dd>
          </div>
        </dl>
      </Panel>
    </div>
  );
}
