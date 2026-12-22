import { useState } from 'react';
import { clock, DAY, useNow } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { useTraffic } from '../../../../engine';
import { freeName } from '../../../../engine/hosted/files';
import { hostedLogs } from '../../../../engine/hosted/state';
import { bytes, Button, Card, Page, Select, stamp } from './kit';
import type { Hit } from '../../../../engine/hosted/state';
import type { PageProps } from './kit';

const useHits = (id: string): Hit[] => hostedLogs.use((s) => ({ list: s.hits[id] })).list ?? [];

function Which({
  account,
  value,
  onChange
}: Pick<PageProps, 'account'> & { value: string; onChange: (v: string) => void }): React.JSX.Element {
  return (
    <Select aria-label='Domain' value={value} onChange={(e) => onChange(e.target.value)}>
      {account.domains.map((d) => (
        <option key={d.name}>{d.name}</option>
      ))}
    </Select>
  );
}
const belongs = (hit: { host: string }, domain: string): boolean => hit.host.replace(/^www\./, '') === domain;

export function Visitors({ account, open }: PageProps): React.JSX.Element {
  const [domain, setDomain] = useState(account.domain);
  const list = useHits(account.id)
    .filter((h) => belongs(h, domain))
    .slice(-200)
    .reverse();
  return (
    <Page title='Visitors' open={open} text='The latest requests the web server answered for a domain.'>
      <Card
        title={`Latest requests: ${domain}`}
        flush
        action={<Which account={account} value={domain} onChange={setDomain} />}
      >
        <div className='overflow-x-auto'>
          <table className='w-full min-w-[640px] text-left text-[13px]'>
            <thead className='bg-[#f3f5fa]'>
              <tr className='h-10'>
                {['IP', 'URL', 'Time', 'Size', 'Status', 'Referring URL'].map((h) => (
                  <th key={h} className='px-3 font-semibold'>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((h, i) => (
                <tr key={`${h.at}-${i}`} className='border-t border-[#edf0f5] align-top'>
                  <td className='px-3 py-2 whitespace-nowrap'>{h.ip}</td>
                  <td className='max-w-60 px-3 py-2 break-all'>{h.path}</td>
                  <td className='px-3 py-2 whitespace-nowrap'>{stamp(h.at)}</td>
                  <td className='px-3 py-2 whitespace-nowrap'>{bytes(h.bytes)}</td>
                  <td className='px-3 py-2'>{h.status}</td>
                  <td className='max-w-48 px-3 py-2 break-all'>{h.referer || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!list.length && (
          <p className='py-8 text-center text-sm text-[#667085]'>Nobody has opened {domain} yet.</p>
        )}
      </Card>
    </Page>
  );
}

export function Errors({ account, open }: PageProps): React.JSX.Element {
  const list = (hostedLogs.use((s) => ({ list: s.errors[account.id] })).list ?? []).slice(-300).reverse();
  return (
    <Page
      title='Errors'
      open={open}
      text='The last 300 messages in the error log of your websites, newest first.'
    >
      <Card flush>
        {list.length ? (
          <pre className='max-h-[60vh] overflow-auto p-4 font-mono text-[12px] leading-5 break-all whitespace-pre-wrap'>
            {list.map((e) => `[${new Date(e.at).toUTCString()}] [error] [${e.host}] ${e.text}`).join('\n')}
          </pre>
        ) : (
          <p className='py-8 text-center text-sm text-[#667085]'>No errors.</p>
        )}
      </Card>
    </Page>
  );
}

/** Totals of people come from the count of visitors, the rest from the server's own log. */
export function Awstats({ account, open }: PageProps): React.JSX.Element {
  const [domain, setDomain] = useState(account.domain);
  const now = useNow(60_000);
  const { series, totals } = useTraffic(`${account.id}:${domain}`, 30 * DAY, 30);
  const hits = useHits(account.id).filter((h) => belongs(h, domain) && now - h.at < 30 * DAY);
  const most = Math.max(1, ...series.map((s) => s.pageviews));
  const top = (record: Record<string, number>): [string, number][] =>
    Object.entries(record)
      .filter(([, n]) => n >= 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  const missing = hits.filter((h) => h.status === 404).length;
  const cards: [string, string][] = [
    ['Unique visitors', Math.round(totals.visitors).toLocaleString('en-US')],
    ['Pages', Math.round(totals.pageviews).toLocaleString('en-US')],
    ['Bandwidth in the log', bytes(hits.reduce((sum, h) => sum + h.bytes, 0))],
    ['Not found (404)', missing.toLocaleString('en-US')]
  ];
  return (
    <Page title='Awstats' open={open} text='Statistics of the last 30 days.'>
      <Card
        title={`Statistics for ${domain}`}
        action={<Which account={account} value={domain} onChange={setDomain} />}
      >
        <dl className='grid grid-cols-2 gap-4 @3xl:grid-cols-4'>
          {cards.map(([label, value]) => (
            <div key={label} className='rounded bg-[#f3f5fa] p-3.5'>
              <dt className='text-xs text-[#667085]'>{label}</dt>
              <dd className='mt-1 text-xl tabular-nums'>{value}</dd>
            </div>
          ))}
        </dl>
        <div
          className='mt-6 flex h-36 items-end gap-[3px]'
          role='img'
          aria-label={`Pages per day, at most ${Math.round(most)}`}
        >
          {series.map((s) => (
            <span
              key={s.at}
              title={`${new Date(s.at).toLocaleDateString('en-US')}: ${Math.round(s.pageviews)} pages`}
              className='flex-1 rounded-t bg-[#4477dd]'
              style={{ height: `${(s.pageviews / most) * 100}%`, minHeight: s.pageviews >= 1 ? 3 : 0 }}
            />
          ))}
        </div>
        <p className='mt-1 flex justify-between text-xs text-[#667085]'>
          <span>
            {new Date(now - 30 * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </span>
          <span>Pages per day</span>
          <span>Today</span>
        </p>
      </Card>
      <div className='grid gap-5 @3xl:grid-cols-3'>
        {(
          [
            ['Links from', totals.referrers],
            ['Countries', totals.countries],
            ['Pages-URL', totals.pages]
          ] as [string, Record<string, number>][]
        ).map(([title, record]) => (
          <Card key={title} title={title} flush>
            <ul className='divide-y divide-[#edf0f5] text-sm'>
              {top(record).map(([name, n]) => (
                <li key={name} className='flex justify-between gap-3 px-4 py-2.5'>
                  <span className='min-w-0 truncate'>{name}</span>
                  <span className='tabular-nums'>{Math.round(n).toLocaleString('en-US')}</span>
                </li>
              ))}
              {!top(record).length && <li className='px-4 py-5 text-center text-[#667085]'>Nothing yet</li>}
            </ul>
          </Card>
        ))}
      </div>
    </Page>
  );
}

export function RawAccess({ account, open }: PageProps): React.JSX.Element {
  const hits = useHits(account.id);
  const save = async (domain: string): Promise<void> => {
    const lines = hits
      .filter((h) => belongs(h, domain))
      .map(
        (h) =>
          `${h.ip} - - [${new Date(h.at).toUTCString()}] "${h.method} ${h.path} HTTP/2.0" ${h.status} ${h.bytes} "${h.referer || '-'}" "${h.agent}"`
      );
    const { gzipSync, strToU8 } = await import('fflate');
    const file = `${domain}-${new Date(clock.now()).toISOString().slice(0, 7)}.gz`;
    await vfs.write(
      'phone',
      await freeName('phone', `/Download/${file}`),
      gzipSync(strToU8(`${lines.join('\n')}\n`))
    );
    toast(`${file} downloaded`);
  };
  return (
    <Page
      title='Raw Access'
      open={open}
      text='The raw log of the web server, one line for each request, as a gzip file.'
    >
      <Card title='Download Current Raw Access Logs' flush>
        <ul className='divide-y divide-[#e3e7ef]'>
          {account.domains.map((d) => {
            const n = hits.filter((h) => belongs(h, d.name)).length;
            return (
              <li key={d.name} className='flex items-center gap-3 px-4 py-3 text-sm @3xl:px-6'>
                <span className='min-w-0 flex-1 break-all'>
                  {d.name}
                  <span className='block text-[#667085]'>{n.toLocaleString('en-US')} lines</span>
                </span>
                <Button look='plain' className='min-h-9' disabled={!n} onClick={() => void save(d.name)}>
                  Download
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>
    </Page>
  );
}
