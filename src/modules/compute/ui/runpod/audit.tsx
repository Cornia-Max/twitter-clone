import { useState } from 'react';
import { ArrowDownToLine, ScrollText } from 'lucide-react';
import { dateTime, download } from '../shared/labels';
import { toCsv } from '../shared/spend';
import { Button, Card, Empty, Input, Page, Select } from './kit';
import { consoleState } from './state';
import type { AuditEntry } from './state';

const RESOURCES: AuditEntry['resource'][] = [
  'Pod',
  'Template',
  'Network Volume',
  'API Key',
  'SSH Key',
  'Billing',
  'User'
];
const PAGE = 25;

export function AuditLog(): React.JSX.Element {
  const entries = consoleState.use((s) => s.audit);
  const [resource, setResource] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const wanted = query.trim().toLowerCase();
  const found = entries.filter(
    (e) =>
      (!resource || e.resource === resource) &&
      (!wanted || `${e.action} ${e.target} ${e.actor}`.toLowerCase().includes(wanted))
  );
  return (
    <Page
      title='Audit Logs'
      about='Every change made from this account.'
      action={
        <Button
          disabled={!found.length}
          onClick={() =>
            download(
              'runpod-audit-logs.csv',
              toCsv([
                ['timestamp', 'actor', 'resource', 'action', 'target'],
                ...found.map((e) => [new Date(e.at).toISOString(), e.actor, e.resource, e.action, e.target])
              ])
            )
          }
        >
          <ArrowDownToLine size={14} /> Export
        </Button>
      }
    >
      {entries.length === 0 ? (
        <Empty icon={<ScrollText size={30} />} title='Nothing logged yet'>
          Deploying a Pod, creating a key or paying shows up here.
        </Empty>
      ) : (
        <>
          <div className='mb-3 flex flex-wrap gap-2'>
            <Input
              aria-label='Search audit logs'
              placeholder='Search'
              className='flex-1 basis-48'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select aria-label='Resource' value={resource} onChange={(e) => setResource(e.target.value)}>
              <option value=''>All resources</option>
              {RESOURCES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </div>
          <Card className='overflow-hidden'>
            {found.length === 0 && (
              <p className='px-4 py-10 text-center text-sm text-neutral-400'>Nothing matches your filters.</p>
            )}
            <ul className='divide-y divide-(--rp-line) text-[13px]'>
              {found.slice(0, shown).map((e) => (
                <li
                  key={e.id}
                  className='grid grid-cols-1 gap-x-4 gap-y-0.5 px-4 py-2.5 @3xl:grid-cols-[170px_1fr_1fr_1.2fr] @3xl:items-center'
                >
                  <time className='text-neutral-500 tabular-nums'>{dateTime(e.at)}</time>
                  <span className='text-neutral-100'>{e.action}</span>
                  <span className='truncate text-neutral-300'>{e.target}</span>
                  <span className='truncate text-neutral-500'>{e.actor}</span>
                </li>
              ))}
            </ul>
          </Card>
          {found.length > shown && (
            <Button className='mt-3' onClick={() => setShown(shown + PAGE)}>
              Show more
            </Button>
          )}
        </>
      )}
    </Page>
  );
}
