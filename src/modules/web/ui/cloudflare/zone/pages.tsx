import { useState } from 'react';
import cn from 'clsx';
import { Laptop, Server } from 'lucide-react';
import { clock, DAY, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { bytes, compact, count, duration, timeOfDay } from '@/ui/format';
import { useEdgeTraffic } from '../engine/analytics';
import { CERTIFICATE_LIFE, certificateAt, changeSite, purgeCache } from '../engine/zones';
import { Button, Card, Cloud, CopyLine, focus, longDay, Note, Pill, Select, Setting, Switch } from '../kit';
import { Page } from '../shell';
import { Activation, Fact } from './overview';
import type { EdgePoint } from '../engine/analytics';
import type { Site, SslMode } from '../engine/state';
import type { Go } from '../shell';

const RANGES = [
  { days: 1, label: 'Previous 24 hours', buckets: 24 },
  { days: 7, label: 'Previous 7 days', buckets: 28 },
  { days: 30, label: 'Previous 30 days', buckets: 30 },
  { days: 365, label: 'Previous 12 months', buckets: 52, pro: true }
] as const;

const country = new Intl.DisplayNames('en', { type: 'region' });
const countryName = (code: string): string => {
  try {
    return country.of(code) ?? code;
  } catch {
    return code;
  }
};

export function AnalyticsPage({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const [index, setIndex] = useState(0);
  const range = RANGES[index];
  const { series, totals, countries } = useEdgeTraffic(site, range.days * DAY, range.buckets);
  const ranked = Object.entries(countries)
    .filter(([, n]) => n >= 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const label = (at: number): string =>
    range.days === 1
      ? timeOfDay(at)
      : new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const chart = (
    title: string,
    lines: [name: string, color: string, get: (p: EdgePoint) => number][],
    format: (n: number) => string
  ): React.JSX.Element => (
    <Card className='p-5'>
      <h2 className='mb-3 text-base font-semibold'>{title}</h2>
      <LineChart
        label={title}
        height={220}
        area={lines.length === 1}
        yZero
        formatX={label}
        tooltipX={label}
        formatY={format}
        series={lines.map(([name, color, get]) => ({
          name,
          color,
          points: series.map((p) => ({ x: p.at, y: get(p) }))
        }))}
      />
    </Card>
  );
  const proxied = site.records.some((r) => r.proxied);
  return (
    <Page
      title='Traffic'
      text={`Requests to ${site.name} that went through Cloudflare.`}
      side={
        <Select
          aria-label='Time range'
          className='w-auto!'
          value={index}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {RANGES.map((r, i) => (
            <option key={r.label} value={i} disabled={'pro' in r && site.plan === 'free'}>
              {r.label}
              {'pro' in r && site.plan === 'free' ? ' (Pro)' : ''}
            </option>
          ))}
        </Select>
      }
    >
      {site.status !== 'active' && <Activation site={site} go={go} />}
      {site.status === 'active' && !proxied && (
        <Note kind='warning'>
          No record is proxied, so visitors go straight to your server and we see none of them. Turn on the
          orange cloud of a record to get analytics.
        </Note>
      )}
      <Card className='grid grid-cols-2 gap-6 p-5 @3xl:grid-cols-4'>
        <Fact label='Unique visitors' value={count(totals.visitors)} />
        <Fact label='Total requests' value={count(totals.requests)} />
        <Fact
          label='Percent cached'
          value={totals.requests ? `${((totals.cached / totals.requests) * 100).toFixed(1)}%` : '0%'}
          note={`${count(totals.cached)} requests`}
        />
        <Fact
          label='Total data served'
          value={bytes(totals.bytes)}
          note={`${bytes(totals.cachedBytes)} cached`}
        />
      </Card>
      {totals.requests > 0 ? (
        <>
          {chart(
            'Requests',
            [
              ['Cached', 'var(--chart-1)', (p) => p.cached],
              ['Uncached', '#f6821f', (p) => p.requests - p.cached]
            ],
            compact
          )}
          {chart('Unique visitors', [['Visitors', 'var(--chart-1)', (p) => p.visitors]], compact)}
          <Card className='p-5'>
            <h2 className='mb-3 text-base font-semibold'>Top traffic countries</h2>
            <ul className='grid gap-2.5'>
              {ranked.map(([code, n]) => (
                <li key={code} className='grid grid-cols-[minmax(0,1fr)_80px] items-center gap-3'>
                  <span className='relative flex h-8 items-center'>
                    <span
                      className='absolute inset-y-0 left-0 rounded bg-(--blue-soft)'
                      style={{ width: `${(n / ranked[0][1]) * 100}%` }}
                    />
                    <span className='relative truncate px-3'>{countryName(code)}</span>
                  </span>
                  <span className='text-right tabular-nums'>{count(n)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : (
        <Card className='px-5 py-14 text-center text-(--muted)'>No traffic in this time range.</Card>
      )}
    </Page>
  );
}

const MODES: { id: SslMode; name: string; text: string }[] = [
  {
    id: 'strict',
    name: 'Full (strict)',
    text: 'Encrypts all the way and checks the certificate of your server. Best for hosts with a valid certificate, such as Vercel.'
  },
  {
    id: 'full',
    name: 'Full',
    text: 'Encrypts all the way. The certificate of your server may be self-signed.'
  },
  {
    id: 'flexible',
    name: 'Flexible',
    text: 'Encrypts only between visitors and Cloudflare. Servers that redirect to HTTPS end in a redirect loop.'
  },
  { id: 'off', name: 'Off (not secure)', text: 'No encryption. Browsers warn visitors.' }
];

export function SslPage({ site }: { site: Site }): React.JSX.Element {
  const secure = site.ssl !== 'off';
  const end = site.ssl === 'full' || site.ssl === 'strict';
  const line = (on: boolean): React.JSX.Element => (
    <span className={cn('h-0.5 min-w-6 flex-1 rounded', on ? 'bg-(--good)' : 'bg-(--faint)')} />
  );
  const stop = (icon: React.ReactNode, text: string): React.JSX.Element => (
    <span className='grid justify-items-center gap-2 text-xs text-(--muted)'>
      <span className='grid size-12 place-items-center rounded-full border border-(--line) bg-(--page) text-(--ink)'>
        {icon}
      </span>
      {text}
    </span>
  );
  return (
    <Page
      title='SSL/TLS Overview'
      text='How connections between visitors, Cloudflare and your server are encrypted.'
    >
      <Card className='p-5'>
        <h2 className='text-base font-semibold'>
          Current encryption mode: {MODES.find(({ id }) => id === site.ssl)?.name}
        </h2>
        <div className='mx-auto my-8 flex max-w-xl items-center gap-3'>
          {stop(<Laptop size={20} />, 'Browser')}
          {line(secure)}
          {stop(<Cloud on size={28} />, 'Cloudflare')}
          {line(end)}
          {stop(<Server size={20} />, 'Origin server')}
        </div>
        <div role='radiogroup' aria-label='Encryption mode' className='grid gap-2'>
          {MODES.map(({ id, name, text }) => (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={site.ssl === id}
              onClick={() => {
                if (site.ssl === id) return;
                changeSite(site.id, { ssl: id }, `SSL mode changed to ${name}`);
                toast(`Encryption mode is now ${name}`);
              }}
              className={cn(
                focus,
                'flex gap-3 rounded-lg border p-3.5 text-left',
                site.ssl === id ? 'border-(--blue) bg-(--blue-soft)' : 'border-(--line) hover:bg-(--hover)'
              )}
            >
              <span
                className={cn(
                  'mt-0.5 size-4 shrink-0 rounded-full',
                  site.ssl === id ? 'border-5 border-(--blue) bg-white' : 'border border-(--edge)'
                )}
              />
              <span>
                <b className='block font-medium'>{name}</b>
                <span className='leading-6 text-(--muted)'>{text}</span>
              </span>
            </button>
          ))}
        </div>
      </Card>
    </Page>
  );
}

export function CertificatesPage({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const now = useNow(10_000);
  const at = certificateAt(site);
  const active = site.status === 'active' && at !== null && at <= now;
  // Renewed when a third of its life is left.
  const period = (CERTIFICATE_LIFE * 2) / 3;
  const issued = at === null ? 0 : at + Math.max(0, Math.floor((now - at) / period)) * period;
  return (
    <Page
      title='Edge Certificates'
      text='The certificate visitors see on proxied records. It is free, and renewed by itself.'
    >
      {site.status !== 'active' && <Activation site={site} go={go} />}
      <Card className='overflow-hidden'>
        <div className='grid grid-cols-[minmax(0,1.6fr)_1fr] gap-4 border-b border-(--line) px-5 py-3 font-medium @2xl:grid-cols-[minmax(0,1.6fr)_1fr_1fr_1fr]'>
          <span>Hosts</span>
          <span className='hidden @2xl:block'>Type</span>
          <span>Status</span>
          <span className='hidden @2xl:block'>Expires on</span>
        </div>
        <div className='grid grid-cols-[minmax(0,1.6fr)_1fr] items-center gap-4 px-5 py-4 @2xl:grid-cols-[minmax(0,1.6fr)_1fr_1fr_1fr]'>
          <span className='[overflow-wrap:anywhere]'>
            <span className='block'>*.{site.name}</span>
            <span className='block'>{site.name}</span>
          </span>
          <span className='hidden @2xl:block'>Universal</span>
          <span>
            {active ? (
              <Pill tone='good'>Active</Pill>
            ) : (
              <Pill tone='wait'>
                {site.status === 'active' ? 'Pending validation' : 'Waiting for nameservers'}
              </Pill>
            )}
          </span>
          <span className='hidden @2xl:block'>{active ? longDay(issued + CERTIFICATE_LIFE) : '—'}</span>
        </div>
      </Card>
      {site.status === 'active' && !active && at !== null && (
        <Note>
          The certificate authority is checking the domain. About {duration(Math.max(MINUTE, at - now))} left.
        </Note>
      )}
      <Setting
        title='Always Use HTTPS'
        text='Redirect all requests with scheme “http” to “https”.'
        side={
          <Switch
            on={!!site.alwaysHttps}
            label='Always Use HTTPS'
            onChange={(on) =>
              changeSite(site.id, { alwaysHttps: on }, `Always Use HTTPS turned ${on ? 'on' : 'off'}`)
            }
          />
        }
      />
    </Page>
  );
}

export function CachingPage({ site }: { site: Site }): React.JSX.Element {
  return (
    <Page
      title='Caching configuration'
      text='Images, styles and scripts of proxied records are kept close to your visitors.'
    >
      <Setting
        title='Purge Cache'
        text={
          <>
            Clear cached files to force Cloudflare to fetch a fresh version of them from your server.
            {site.purgedAt && (
              <span className='block'>Last purged {duration(clock.now() - site.purgedAt)} ago.</span>
            )}
          </>
        }
        side={
          <Button
            look='primary'
            disabled={site.status !== 'active'}
            onClick={() => {
              purgeCache(site.id);
              toast('Purge request sent. It takes up to 30 seconds.');
            }}
          >
            Purge Everything
          </Button>
        }
      />
    </Page>
  );
}

export function DnsSettingsPage({ site }: { site: Site }): React.JSX.Element {
  return (
    <Page title='DNS settings'>
      <Setting
        title='Cloudflare nameservers'
        text='To use Cloudflare, your domain must have these two nameservers at its registrar.'
      >
        <div className='grid max-w-md gap-2'>
          {site.nameservers.map((ns, i) => (
            <CopyLine key={ns} value={ns} label={`Copy nameserver ${i + 1}`} />
          ))}
        </div>
      </Setting>
      <Setting
        title='CNAME flattening'
        text='A CNAME at the root of the domain is answered with addresses, because DNS does not allow a CNAME next to other records there.'
        side={<Pill tone='good'>On at the root</Pill>}
      />
    </Page>
  );
}
