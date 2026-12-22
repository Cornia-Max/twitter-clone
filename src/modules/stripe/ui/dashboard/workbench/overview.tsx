import { useState } from 'react';
import { BookOpen, ChevronRight, Code, Rocket, SquareTerminal, X } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { CopyButton } from '@/ui/code-block';
import { keysOf, maskKey } from '../../../engine/keys';
import { API_VERSION } from '../../../engine/api-objects';
import { dev } from '../../../engine/state';
import { useNav } from '../../kit/nav';
import { dayTime } from '../../kit/format';
import { useDashboard } from '../live';
import { Card, DARK_FIELD, LINE, LINK, Nothing } from './parts';

const SPANS = { 'Last 24 hours': 1, 'This week': 7, 'Last 4 weeks': 28 };
type Span = keyof typeof SPANS;

function Traffic({
  title,
  rows,
  now
}: {
  title: string;
  rows: { at: number; failed: boolean }[];
  now: number;
}): React.JSX.Element {
  const [span, setSpan] = useState<Span>('This week');
  const days = SPANS[span];
  const slots = days === 1 ? 24 : days === 7 ? 28 : 28;
  const size = (days * DAY) / slots;
  const from = now - days * DAY;
  const recent = rows.filter((r) => r.at > from);
  const count = (failed: boolean): { x: number; y: number }[] =>
    Array.from({ length: slots }, (_, i) => ({
      x: from + (i + 0.5) * size,
      y: recent.filter((r) => (!failed || r.failed) && Math.floor((r.at - from) / size) === i).length
    }));
  return (
    <Card
      title={title}
      action={
        <select
          aria-label='Time'
          value={span}
          onChange={(e) => setSpan(e.target.value as Span)}
          className={`${DARK_FIELD} h-7 w-36! text-[13px]!`}
        >
          {Object.keys(SPANS).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      }
    >
      <p className='mb-2 flex gap-4 text-[14px] text-[#8a93a3]'>
        <span>
          <span className='mr-1.5 inline-block size-2 rounded-full bg-[#7f75ff]' />
          <b className='font-semibold text-[#e6e9ee]'>{recent.length}</b> total
        </span>
        <span>
          <span className='mr-1.5 inline-block size-2 rounded-full bg-[#ff3d5f]' />
          <b className='font-semibold text-[#e6e9ee]'>{recent.filter((r) => r.failed).length}</b> failed
        </span>
      </p>
      <div className='dark'>
        <LineChart
          label={title}
          height={170}
          xType='time'
          yZero
          legend={false}
          strokeWidth={2}
          formatY={(y) => (Number.isInteger(y) ? String(y) : '')}
          series={[
            { name: 'Total', color: '#7f75ff', points: count(false) },
            { name: 'Failed', color: '#ff3d5f', points: count(true) }
          ]}
        />
      </div>
    </Card>
  );
}

const RESOURCES = [
  { label: 'Developer quick start', url: 'https://docs.stripe.com/development/quickstart', icon: Rocket },
  { label: 'Documentation', url: 'https://docs.stripe.com', icon: BookOpen },
  { label: 'API reference', url: 'https://docs.stripe.com/api', icon: Code },
  { label: 'Stripe CLI', url: 'https://docs.stripe.com/stripe-cli', icon: SquareTerminal }
];

export function useErrors(
  live: boolean
): { key: string; title: string; where: string; count: number; at: number; tab: string; id: string }[] {
  const { logs, deliveries, events } = dev.use((s) => ({
    logs: s.logs,
    deliveries: s.deliveries,
    events: s.events
  }));
  const groups = new Map<
    string,
    { key: string; title: string; where: string; count: number; at: number; tab: string; id: string }
  >();
  const add = (
    key: string,
    item: { title: string; where: string; at: number; tab: string; id: string }
  ): void => {
    const known = groups.get(key);
    if (known) known.count++;
    else groups.set(key, { ...item, key, count: 1 });
  };
  for (const log of logs)
    if (log.live === live && log.status >= 400) {
      let code = `HTTP ${log.status}`;
      try {
        const { error } = JSON.parse(log.response) as {
          error?: { code?: string; type?: string; param?: string };
        };
        code = [error?.code ?? error?.type ?? code, error?.param].filter(Boolean).join(' - ');
      } catch {
        // Long responses are cut off in the log.
      }
      const where = `${log.method} ${log.path.replace(/\/[a-z]+_[A-Za-z0-9]+/g, '/:id')}`;
      add(`${code}${where}`, { title: code, where, at: log.at, tab: 'logs', id: log.id });
    }
  for (const d of deliveries)
    if (d.status < 200 || d.status >= 300) {
      const event = events.find((e) => e.id === d.eventId);
      if (event?.live === live)
        add(`wh${event.type}${d.endpointId}`, {
          title: `Event delivery: ${event.type}`,
          where: d.status ? `HTTP ${d.status}` : d.body,
          at: d.at,
          tab: 'webhooks',
          id: d.endpointId
        });
    }
  return [...groups.values()].sort((a, b) => b.at - a.at);
}

export function ErrorList({
  onOpen,
  limit = 50
}: {
  onOpen: (tab: string, id: string) => void;
  limit?: number;
}): React.JSX.Element {
  const { live } = useDashboard();
  const errors = useErrors(live).slice(0, limit);
  if (!errors.length)
    return (
      <Nothing title='No recent errors'>Failed API requests and webhook deliveries appear here.</Nothing>
    );
  return (
    <ul>
      {errors.map((e) => (
        <li key={e.key} className={`border-t ${LINE}`}>
          <button
            type='button'
            onClick={() => onOpen(e.tab, e.id)}
            className='flex w-full gap-3 py-3.5 text-left hover:bg-[#1c1e24]'
          >
            <span className='grid size-6 shrink-0 place-items-center rounded bg-[#5a1229] text-[#ff5c80]'>
              <X size={14} />
            </span>
            <span className='min-w-0'>
              <span className='block text-[14px] font-semibold text-[#e6e9ee]'>{e.title}</span>
              <span className='block text-[13px] text-[#8a93a3]'>
                {e.count} {e.count === 1 ? 'error' : 'errors'} - last seen {dayTime(e.at)}
              </span>
              <span className='block truncate text-[13px] text-[#a6afbd]'>{e.where}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Overview({ open }: { open: (tab: string, id?: string) => void }): React.JSX.Element {
  const now = useNow(30_000);
  const { live } = useDashboard();
  const { go } = useNav();
  const { logs, deliveries, events } = dev.use((s) => ({
    keys: s.keys,
    logs: s.logs,
    deliveries: s.deliveries,
    events: s.events
  }));
  const keys = keysOf(live).filter((k) => !k.expiresAt || k.expiresAt > now);
  const mine = logs.filter((l) => l.live === live);
  const sent = deliveries.filter((d) => events.find((e) => e.id === d.eventId)?.live === live);
  const failures = mine.filter((l) => l.at > now - DAY && l.status >= 400).length;
  return (
    <div className='grid items-start gap-4 p-4 @3xl/bench:grid-cols-2 @6xl/bench:grid-cols-3'>
      <div className='space-y-4'>
        <Card title='Integration status'>
          <p className='flex items-center gap-2.5 text-[15px] font-medium text-[#e6e9ee]'>
            <span className={`size-2.5 rounded-full ${mine.length ? 'bg-[#3fa40d]' : 'bg-[#596171]'}`} />
            {mine.length ? (live ? 'Live' : 'Testing') : 'No requests yet'}
          </p>
          <p className='pl-5 text-[13px] text-[#8a93a3]'>
            {failures} recent {failures === 1 ? 'error' : 'errors'}
          </p>
        </Card>
        <Card
          title='API keys'
          action={
            <button
              type='button'
              onClick={() => go('/apikeys')}
              className='flex items-center text-[13px] hover:text-[#e6e9ee]'
            >
              Manage <ChevronRight size={15} />
            </button>
          }
        >
          {keys.length ? (
            keys.slice(0, 6).map((k) => (
              <p
                key={k.id}
                className='flex items-center justify-between gap-3 py-0.5 text-[14px] text-[#e6e9ee]'
              >
                <span className='truncate'>{k.name}</span>
                <span className='flex shrink-0 items-center gap-1.5 font-mono text-[13px] text-[#8a93a3]'>
                  {maskKey(k.token)}
                  {k.kind === 'publishable' && (
                    <CopyButton text={k.token} label='Copy key' size={13} className='hover:text-white' />
                  )}
                </span>
              </p>
            ))
          ) : (
            <p className='text-[14px] text-[#8a93a3]'>No keys yet.</p>
          )}
        </Card>
        <Card title='API versions'>
          <p className='flex items-center gap-3 text-[14px] text-[#e6e9ee]'>
            {API_VERSION}
            <span className='rounded bg-[#0a2a6b] px-1.5 py-0.5 text-[12px] font-medium text-[#4aa8ff]'>
              Default
            </span>
          </p>
        </Card>
      </div>
      <div className='space-y-4'>
        <Traffic
          title='API requests'
          now={now}
          rows={mine.map((l) => ({ at: l.at, failed: l.status >= 400 }))}
        />
        <Traffic
          title='Webhooks'
          now={now}
          rows={sent.map((d) => ({ at: d.at, failed: d.status < 200 || d.status >= 300 }))}
        />
      </div>
      <div className='px-1'>
        <p className='mb-2 text-[13px] font-medium text-[#8a93a3]'>Developer resources</p>
        {RESOURCES.map(({ label, url, icon: Icon }) => (
          <button
            key={label}
            type='button'
            onClick={() => openUrl(url)}
            className={`${LINK} flex items-center gap-2 py-1 text-[14px]`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
        <p className='mt-6 mb-2 text-[13px] font-medium text-[#8a93a3]'>Recent errors</p>
        <ErrorList limit={4} onOpen={open} />
      </div>
    </div>
  );
}
