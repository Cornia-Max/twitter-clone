import { useState } from 'react';
import cn from 'clsx';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { duration } from '@/ui/format';
import { incidentsOf, PAGES, statusBook, uptime } from '../../engine/status';
import type { Incident } from '../../engine/status';

const COLOUR = { none: '#4aa564', minor: '#e6a531', major: '#e8743b', critical: '#d64545' } as const;
const WORDS = { minor: 'Partially degraded', major: 'Partial outage', critical: 'Major outage' } as const;
const STAGE = {
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved'
};
const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
const moment = (at: number): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
const RANK = ['minor', 'major', 'critical'] as const;
const worst = (list: Incident[]): Incident['impact'] | 'none' =>
  RANK.findLast((impact) => list.some((entry) => entry.impact === impact)) ?? 'none';

const DAYS = 90;
function Bars({
  host,
  component,
  incidents,
  now,
  since
}: {
  host: string;
  component: string;
  incidents: Incident[];
  now: number;
  since: number;
}): React.JSX.Element {
  const mine = incidents.filter(({ components }) => components.includes(component));
  const current = worst(mine.filter(({ to }) => to > now));
  const today = new Date(now).setHours(0, 0, 0, 0);
  const known = Math.max(1, Math.min(DAYS, (now - since) / DAY));
  const [shown, setShown] = useState<number | null>(null);
  const share = uptime(host, component, known, now);
  return (
    <li className='border-b border-current/12 px-4 py-4 last:border-0'>
      <div className='flex items-center justify-between gap-3 text-[15px]'>
        <span className='font-medium'>{component}</span>
        <span
          className='text-[13px]'
          style={{ color: `color-mix(in srgb, ${COLOUR[current]} 72%, currentColor)` }}
        >
          {current === 'none' ? 'Operational' : WORDS[current]}
        </span>
      </div>
      <div className='mt-2 flex h-8 gap-px @2xl/app:gap-[3px]' onPointerLeave={() => setShown(null)}>
        {Array.from({ length: DAYS }, (_, i) => {
          const from = today - (DAYS - 1 - i) * DAY;
          const hits = mine.filter((entry) => entry.from < from + DAY && entry.to > from);
          const before = from + DAY <= since;
          return (
            <span
              key={i}
              className={cn(
                'min-w-0 flex-1 rounded-[1px] hover:opacity-70',
                i < DAYS - 45 && 'hidden @2xl/app:block'
              )}
              style={{
                background: before ? 'color-mix(in srgb, currentColor 16%, transparent)' : COLOUR[worst(hits)]
              }}
              title={`${day(from)}: ${before ? 'no data' : hits.length ? hits.map(({ title }) => title).join('; ') : 'no downtime recorded'}`}
              onPointerEnter={() => setShown(i)}
            />
          );
        })}
      </div>
      <div className='mt-1.5 flex items-center justify-between gap-3 text-xs opacity-65'>
        <span>
          {shown === null ? (
            <>
              <span className='@2xl/app:hidden'>45</span>
              <span className='hidden @2xl/app:inline'>90</span> days ago
            </>
          ) : (
            day(today - (DAYS - 1 - shown) * DAY)
          )}
        </span>
        <span className='tabular-nums'>{(share * 100).toFixed(2)} % uptime</span>
        <span>Today</span>
      </div>
    </li>
  );
}

export function IncidentText({ incident, now }: { incident: Incident; now: number }): React.JSX.Element {
  const lasted = Math.min(now, incident.to) - incident.from;
  return (
    <article>
      <h3
        className='text-[16px] font-medium'
        style={{ color: `color-mix(in srgb, ${COLOUR[incident.impact]} 78%, currentColor)` }}
      >
        {incident.title}
      </h3>
      <p className='mt-0.5 text-[13px] opacity-65'>
        {incident.components.join(', ')}
        {/* What was put on the page after it was over has no length anybody measured. */}
        {lasted >= MINUTE && ` · ${incident.to > now ? 'ongoing for' : 'lasted'} ${duration(lasted)}`}
      </p>
      <ul className='mt-2 grid gap-2.5 text-[14px] leading-5'>
        {incident.updates.map((update) => (
          <li key={`${update.at}${update.stage}`}>
            <b className='font-semibold'>{STAGE[update.stage]}</b>{' '}
            <span className='opacity-80'>- {update.text}</span>
            <span className='block text-xs opacity-60'>{moment(update.at)}</span>
          </li>
        ))}
        {!incident.updates.length && <li className='opacity-70'>Reports of problems are coming in.</li>}
      </ul>
    </article>
  );
}

/** What works, what does not, and what has gone wrong lately. Every failure listed here really breaks the service it names. */
export function StatusBoard({ host }: { host: string }): React.JSX.Element | null {
  const now = useNow(30_000);
  const { since } = statusBook.use((s) => ({ since: s.since, notes: s.notes, caused: s.caused }));
  const [days, setDays] = useState(7);
  const page = PAGES.find((entry) => entry.host === host);
  if (!page) return null;
  const incidents = incidentsOf(host, DAYS, now);
  const running = incidents.filter(({ to }) => to > now);
  const state = worst(running);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const oldest = Math.max(1, Math.ceil((today - since) / DAY) + 1);
  return (
    <div>
      <div
        className='flex items-center gap-3 rounded-lg px-5 py-4 text-[18px] font-medium text-white'
        style={{
          background:
            state === 'none'
              ? '#3b8a52'
              : state === 'minor'
                ? '#9a6a00'
                : state === 'major'
                  ? '#b9501f'
                  : '#b93232'
        }}
      >
        {state === 'none' ? <CircleCheck size={22} /> : <CircleAlert size={22} />}
        {state === 'none' ? 'All Systems Operational' : WORDS[state]}
      </div>
      {running.length > 0 && (
        <div className='mt-5 grid gap-5 rounded-lg border border-current/15 p-5'>
          {running.map((incident) => (
            <IncidentText key={incident.id} incident={incident} now={now} />
          ))}
        </div>
      )}
      <p className='mt-8 mb-2 text-right text-[13px] opacity-65'>
        Uptime over the past <span className='@2xl/app:hidden'>45</span>
        <span className='hidden @2xl/app:inline'>90</span> days
      </p>
      <ul className='rounded-lg border border-current/15'>
        {page.components.map((component) => (
          <Bars
            key={component}
            host={host}
            component={component}
            incidents={incidents}
            now={now}
            since={since}
          />
        ))}
      </ul>
      <h2 className='mt-10 mb-1 text-[24px] leading-8 font-medium'>Past Incidents</h2>
      {Array.from({ length: Math.min(days, oldest) }, (_, i) => {
        const from = today - i * DAY;
        const list = incidents.filter(
          (entry) => entry.from >= from && entry.from < from + DAY && entry.to <= now
        );
        return (
          <section key={from} className='mt-6'>
            <h3 className='border-b border-current/15 pb-1.5 text-[16px] font-medium'>{day(from)}</h3>
            <div className='mt-3 grid gap-5'>
              {list.length ? (
                list.map((incident) => <IncidentText key={incident.id} incident={incident} now={now} />)
              ) : (
                <p className='opacity-65'>No incidents reported.</p>
              )}
            </div>
          </section>
        );
      })}
      {days < oldest && (
        <button
          type='button'
          className='mt-6 cursor-pointer underline underline-offset-2 opacity-80 hover:opacity-100'
          onClick={() => setDays(days + 21)}
        >
          Show older incidents
        </button>
      )}
      <p className='mt-10 text-xs opacity-60'>
        Incidents on this page happen in this world only. Records begin on {day(since)}.
      </p>
    </div>
  );
}
