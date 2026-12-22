import { useState } from 'react';
import { isActive, useIncidents } from '../shared/incidents';
import cn from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronDown, XCircle } from 'lucide-react';
import { world } from '@/kernel/world';
import { openUrl } from '@/os/api';
import { duration } from '@/ui/format';
import { allRegions, compute, regionById } from '../../engine';
import { RunpodMark } from '../runpod/brand';
import { percentText, uptimeDays } from '../shared/uptime';
import type { Hazard } from '@/contracts/compute';
import type { SurfaceProps } from '@/contracts/module';
import type { Outage, UptimeDay } from '../shared/uptime';

const DAYS = 90;
const BAR: Record<UptimeDay['state'], string> = {
  up: 'bg-[#2fa66a]',
  degraded: 'bg-[#f0b429]',
  down: 'bg-[#e5484d]',
  none: 'bg-neutral-200'
};
const PHASE = {
  announced: 'Scheduled',
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved'
};

/** Weather that hit nothing is no incident; neither is trouble at another provider or at the player's own sites. */
function concernsRunpod(h: Hazard): boolean {
  if (h.datacenterId || regionById(h.regionId ?? '')?.kind !== 'runpod') return false;
  if (h.machineIds.length) return h.machineIds.some((id) => compute.machine(id)?.provider === 'runpod');
  return ['grid_failure', 'fiber_cut', 'cooling_failure'].includes(h.kind);
}
const impactOf = (h: Hazard): Outage['impact'] =>
  h.kind === 'maintenance' || h.severity === 'minor' ? 'degraded' : 'down';

const utc = (at: number): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short'
  });

function Bars({ days }: { days: UptimeDay[] }): React.JSX.Element {
  return (
    <div className='flex h-8 gap-[1.5px] @lg:gap-[2.5px]' aria-hidden>
      {days.map((d, i) => (
        <span
          key={d.at}
          title={`${new Date(d.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: ${
            d.state === 'none'
              ? 'no data'
              : d.state === 'down'
                ? `${duration(d.downMs)} of downtime`
                : d.state === 'degraded'
                  ? 'degraded or under maintenance'
                  : 'operational'
          }`}
          className={cn('min-w-0 flex-1 rounded-[1.5px]', BAR[d.state], i < DAYS / 2 && 'hidden @lg:block')}
        />
      ))}
    </div>
  );
}

function Service({
  name,
  place,
  incidents,
  now
}: {
  name: string;
  place: string;
  incidents: Hazard[];
  now: number;
}): React.JSX.Element {
  const since = world.get().bornAt || now;
  const { days, percent } = uptimeDays(
    incidents.map((h) => ({ from: h.startsAt, to: h.endsAt, impact: impactOf(h) })),
    { since, now, days: DAYS }
  );
  const open = incidents.filter((h) => isActive(h, now));
  const state = open.some((h) => impactOf(h) === 'down') ? 'down' : open.length ? 'degraded' : 'up';
  return (
    <li className='border-t border-neutral-200 px-5 py-4 first:border-0'>
      <div className='mb-2 flex items-baseline justify-between gap-3 text-sm'>
        <span className='flex min-w-0 items-center gap-2'>
          {state === 'up' ? (
            <CheckCircle2
              size={15}
              className='shrink-0 self-center text-[#2fa66a]'
              aria-label='Operational'
            />
          ) : state === 'degraded' ? (
            <AlertTriangle size={15} className='shrink-0 self-center text-[#c98a00]' aria-label='Degraded' />
          ) : (
            <XCircle size={15} className='shrink-0 self-center text-[#e5484d]' aria-label='Downtime' />
          )}
          <span className='font-medium text-neutral-900'>{name}</span>
          <span className='truncate text-neutral-500'>{place}</span>
        </span>
        <span className='shrink-0 text-neutral-500 tabular-nums'>{percentText(percent)} uptime</span>
      </div>
      <Bars days={days} />
    </li>
  );
}

function Incident({ hazard }: { hazard: Hazard }): React.JSX.Element {
  const region = regionById(hazard.regionId ?? '');
  return (
    <article className='rounded-lg border border-neutral-200 bg-white p-5'>
      <h3 className='font-semibold text-neutral-900'>{hazard.title}</h3>
      <p className='mt-0.5 text-sm text-neutral-500'>
        {region ? `${region.id} (${region.city})` : 'All regions'}, {utc(hazard.startsAt)}
        {hazard.endsAt && ` to ${utc(hazard.endsAt)}`}
      </p>
      <ol className='mt-3 grid gap-3 border-l-2 border-neutral-200 pl-4 text-sm'>
        {[...(hazard.updates ?? [])].reverse().map((u) => (
          <li key={`${u.at}-${u.status}`}>
            <span className='font-medium text-neutral-900'>{PHASE[u.status]}</span>{' '}
            <time className='text-neutral-500'>{utc(u.at)}</time>
            <p className='text-neutral-700'>{u.text}</p>
          </li>
        ))}
      </ol>
      {hazard.sourceUrl && (
        <button
          type='button'
          className='mt-3 text-sm text-violet-700 hover:underline'
          onClick={() => openUrl(hazard.sourceUrl ?? '')}
        >
          Official alert
        </button>
      )}
    </article>
  );
}

/** The provider's public status page, from the same incidents that take machines down. */
export default function Status({ path, navigate }: SurfaceProps): React.JSX.Element {
  const { hazards, now } = useIncidents();
  const [open, setOpen] = useState(true);
  const incidents = hazards.filter(concernsRunpod);
  const active = incidents.filter((h) => isActive(h, now));
  const planned = incidents.filter((h) => h.startsAt > now);
  const past = incidents.filter((h) => (h.endsAt ?? Infinity) <= now);
  const down = active.some((h) => impactOf(h) === 'down');
  const regions = allRegions().filter((r) => r.kind === 'runpod');
  const history = path.startsWith('/incidents');
  return (
    <div className='light thin-scrollbar h-full overflow-y-auto bg-white font-sans text-neutral-800 @container'>
      <div className='mx-auto w-full max-w-[820px] px-5 py-6'>
        <header className='flex items-center gap-6 text-sm'>
          <button
            type='button'
            aria-label='Runpod'
            className='text-[#673ab7]'
            onClick={() => openUrl('https://www.runpod.io/', { newTab: false })}
          >
            <RunpodMark size={30} />
          </button>
          <nav className='flex gap-5'>
            {(
              [
                ['/', 'Status'],
                ['/incidents', 'Previous incidents']
              ] as const
            ).map(([to, label]) => (
              <button
                key={to}
                type='button'
                aria-current={history === (to !== '/') ? 'page' : undefined}
                onClick={() => navigate(to)}
                className='py-1 text-neutral-500 hover:text-neutral-900 aria-[current]:font-medium aria-[current]:text-neutral-900'
              >
                {label}
              </button>
            ))}
          </nav>
        </header>

        {history ? (
          <main className='grid gap-4 py-10'>
            <h1 className='text-2xl font-semibold text-neutral-900'>Previous incidents</h1>
            {past.length ? (
              past.map((h) => <Incident key={h.id} hazard={h} />)
            ) : (
              <p className='text-neutral-500'>No incidents reported.</p>
            )}
          </main>
        ) : (
          <main className='py-12'>
            <div className='mb-10 text-center'>
              <span className='mb-4 inline-block'>
                {down ? (
                  <XCircle size={44} className='text-[#e5484d]' />
                ) : active.length ? (
                  <AlertTriangle size={44} className='text-[#f0b429]' />
                ) : (
                  <CheckCircle2 size={44} className='text-[#2fa66a]' />
                )}
              </span>
              <h1 className='text-2xl font-semibold text-neutral-900 @lg:text-3xl'>
                {down
                  ? 'Some services are down'
                  : active.length
                    ? 'Some services are degraded'
                    : 'All services are online'}
              </h1>
              <p className='mt-2 text-sm text-neutral-500'>Last updated on {utc(now)}</p>
            </div>

            {[...active, ...planned].length > 0 && (
              <section className='mb-8 grid gap-3'>
                {[...active, ...planned].map((h) => (
                  <Incident key={h.id} hazard={h} />
                ))}
              </section>
            )}

            <section className='overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-[0_1px_3px_rgb(0_0_0/0.05)]'>
              <button
                type='button'
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className='flex w-full items-center gap-2 bg-neutral-50 px-5 py-3.5 text-left text-sm font-semibold text-neutral-900'
              >
                <ChevronDown size={16} className={cn('transition-transform', !open && '-rotate-90')} /> GPU
                Cloud
                <span
                  className={cn(
                    'ml-auto font-medium',
                    down ? 'text-[#e5484d]' : active.length ? 'text-[#c98a00]' : 'text-[#2fa66a]'
                  )}
                >
                  {down ? 'Downtime' : active.length ? 'Degraded' : 'Operational'}
                </span>
              </button>
              {open && (
                <ul className='border-t border-neutral-200'>
                  {regions.map((r) => (
                    <Service
                      key={r.id}
                      name={r.id}
                      place={r.city}
                      now={now}
                      incidents={incidents.filter((h) => h.regionId === r.id)}
                    />
                  ))}
                </ul>
              )}
              <p className='flex justify-between border-t border-neutral-200 px-5 py-2.5 text-xs text-neutral-500'>
                <span className='hidden @lg:inline'>{DAYS} days ago</span>
                <span className='@lg:hidden'>{DAYS / 2} days ago</span>
                <span>Grey: before this world began</span>
                <span>Today</span>
              </p>
            </section>
          </main>
        )}
      </div>
    </div>
  );
}
