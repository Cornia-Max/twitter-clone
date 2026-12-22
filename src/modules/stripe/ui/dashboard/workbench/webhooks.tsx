import { useState } from 'react';
import { MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import { CopyButton } from '@/ui/code-block';
import { Menu } from '@/ui/menu';
import { createEndpoint, endpointProblem } from '../../../engine/api/account-api';
import { EVENT_TYPES } from '../../../engine/events';
import { dev } from '../../../engine/state';
import { dayTime, seconds } from '../../kit/format';
import { useDashboard } from '../live';
import { EventDetail } from './records';
import { DARK_FIELD, DarkButton, LINE, LINK, Nothing, Pairs, Row, Split, StatusTag } from './parts';
import type { Endpoint } from '../../../engine/types';

function EndpointForm({
  live,
  endpoint,
  onDone
}: {
  live: boolean;
  endpoint?: Endpoint;
  onDone: (id?: string) => void;
}): React.JSX.Element {
  const [url, setUrl] = useState(endpoint?.url ?? 'https://');
  const [description, setDescription] = useState(endpoint?.description ?? '');
  const [picked, setPicked] = useState<string[]>(endpoint?.events ?? []);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const all = picked.includes('*');
  const shown = EVENT_TYPES.filter((t) => t.includes(q.toLowerCase().trim()));
  const save = (): void => {
    const problem = endpointProblem(url.trim(), live);
    if (problem) return setError(problem);
    if (!picked.length) return setError('Select at least one event.');
    if (!endpoint)
      return onDone(
        createEndpoint(live, {
          url: url.trim(),
          events: picked,
          description: description.trim() || undefined
        }).id
      );
    dev.set(
      (s) =>
        void Object.assign(s.endpoints[endpoint.id], {
          url: url.trim(),
          events: picked,
          description: description.trim() || undefined
        })
    );
    onDone(endpoint.id);
  };
  return (
    <div className='mx-auto h-full max-w-[640px] overflow-y-auto p-5'>
      <h3 className='mb-4 text-[18px] font-semibold text-[#e6e9ee]'>
        {endpoint ? 'Edit destination' : 'Create an event destination'}
      </h3>
      {error && (
        <p role='alert' className='mb-4 rounded-md bg-[#3a0f1d] p-3 text-[14px] text-[#ff9db0]'>
          {error}
        </p>
      )}
      <label className='mb-4 block text-[14px] font-medium text-[#d3d8e0]'>
        Endpoint URL
        <input
          value={url}
          onChange={(e) => (setUrl(e.target.value), setError(''))}
          spellCheck={false}
          className={`${DARK_FIELD} mt-1.5 h-9`}
          placeholder='https://example.com/api/stripe/webhook'
        />
      </label>
      <label className='mb-4 block text-[14px] font-medium text-[#d3d8e0]'>
        Description <span className='font-normal text-[#8a93a3]'>(optional)</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={`${DARK_FIELD} mt-1.5 h-9`}
        />
      </label>
      <p className='mb-1.5 flex items-center justify-between text-[14px] font-medium text-[#d3d8e0]'>
        Events
        <label className='flex items-center gap-2 text-[13px] font-normal'>
          <input
            type='checkbox'
            checked={all}
            onChange={(e) => setPicked(e.target.checked ? ['*'] : [])}
            className='accent-[#7f75ff]'
          />
          Select all
        </label>
      </p>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder='Find event by name…'
        aria-label='Find event by name'
        className={`${DARK_FIELD} mb-2 h-8`}
      />
      <div className={`mb-5 max-h-64 overflow-y-auto rounded-md border ${LINE}`}>
        {shown.map((t) => (
          <label
            key={t}
            className={`flex items-center gap-2.5 border-b px-3 py-1.5 font-mono text-[13px] text-[#d3d8e0] last:border-0 ${LINE}`}
          >
            <input
              type='checkbox'
              disabled={all}
              checked={all || picked.includes(t)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, t] : picked.filter((p) => p !== t))}
              className='accent-[#7f75ff]'
            />
            {t}
          </label>
        ))}
        {!shown.length && <p className='p-3 text-[13px] text-[#8a93a3]'>No event matches.</p>}
      </div>
      <div className='flex gap-2'>
        <DarkButton
          className='h-8 border-transparent! bg-[#675dff] text-white! hover:bg-[#533afd]!'
          onClick={save}
        >
          {endpoint ? 'Save changes' : 'Create destination'}
        </DarkButton>
        <DarkButton className='h-8' onClick={() => onDone()}>
          Cancel
        </DarkButton>
      </div>
    </div>
  );
}

export function Webhooks({
  id,
  open
}: {
  id?: string;
  open: (tab: string, id?: string) => void;
}): React.JSX.Element {
  const { live } = useDashboard();
  const { endpoints, deliveries, events } = dev.use((s) => ({
    endpoints: s.endpoints,
    deliveries: s.deliveries,
    events: s.events
  }));
  const mine = Object.values(endpoints)
    .filter((e) => e.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  const [form, setForm] = useState<'new' | 'edit' | null>(null);
  const [tab, setTab] = useState<'Overview' | 'Event deliveries'>('Overview');
  const [shownSecret, setShown] = useState('');
  const [eventId, setEvent] = useState('');
  const endpoint = endpoints[id ?? ''] ?? mine[0];
  if (form)
    return (
      <EndpointForm
        live={live}
        endpoint={form === 'edit' ? endpoint : undefined}
        onDone={(made) => (setForm(null), made && open('webhooks', made))}
      />
    );
  if (!endpoint)
    return (
      <Nothing title='Add an event destination'>
        Send events from Stripe to an endpoint of your website, such as a function that fulfils orders.
        <div className='mt-4'>
          <DarkButton onClick={() => setForm('new')}>
            <Plus size={14} /> Add destination
          </DarkButton>
        </div>
      </Nothing>
    );
  const sent = deliveries.filter((d) => d.endpointId === endpoint.id);
  const latest = [...new Map([...sent].reverse().map((d) => [d.eventId, d])).values()].sort(
    (a, b) => b.at - a.at
  );
  const chosen = events.find((e) => e.id === (eventId || latest[0]?.eventId));
  const failed = sent.filter((d) => d.status < 200 || d.status >= 300).length;
  return (
    <div className='flex h-full flex-col @3xl/bench:flex-row'>
      <div
        className={`flex shrink-0 flex-col border-b @3xl/bench:w-72 @3xl/bench:border-r @3xl/bench:border-b-0 ${LINE}`}
      >
        <div className='max-h-40 flex-1 overflow-y-auto p-4 @3xl/bench:max-h-none'>
          <p className='mb-2 text-[13px] font-medium text-[#8a93a3]'>Hosted endpoints</p>
          {mine.map((e) => (
            <button
              key={e.id}
              type='button'
              onClick={() => (open('webhooks', e.id), setEvent(''))}
              className={`mb-1 block w-full rounded-lg p-3 text-left ${e.id === endpoint.id ? 'shadow-[0_0_0_1px_#7f75ff]' : 'hover:bg-[#1c1e24]'}`}
            >
              <span
                className={`block truncate text-[14px] font-medium ${e.id === endpoint.id ? 'text-[#a59dff]' : 'text-[#e6e9ee]'}`}
              >
                {e.url}
              </span>
              <span className='text-[13px] text-[#8a93a3]'>
                {e.enabled
                  ? `Listening for ${e.events.includes('*') ? 'all' : e.events.length} ${e.events.length === 1 && !e.events.includes('*') ? 'event' : 'events'}`
                  : 'Disabled'}
              </span>
            </button>
          ))}
        </div>
        <button
          type='button'
          onClick={() => setForm('new')}
          className={`flex items-center gap-2 border-t px-4 py-3 text-[14px] font-medium text-[#d3d8e0] hover:bg-[#1c1e24] ${LINE}`}
        >
          <Plus size={15} /> Create new endpoint
        </button>
      </div>
      <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
        <div className={`shrink-0 border-b px-5 pt-4 ${LINE}`}>
          <div className='flex items-start justify-between gap-3'>
            <h3 className='min-w-0 truncate text-[16px] font-semibold text-[#e6e9ee]'>{endpoint.url}</h3>
            <Menu
              align='end'
              trigger={
                <DarkButton aria-label='Endpoint actions'>
                  <MoreHorizontal size={15} />
                </DarkButton>
              }
              className='min-w-44 rounded-lg bg-[#262932] py-1.5 text-[14px] text-[#e6e9ee] shadow-[0_0_0_1px_#3a3e49,0_12px_32px_#000]'
              itemClassName='px-4 py-1.5 hover:bg-[#31343f] data-[danger=true]:text-[#ff6b8a]'
              items={[
                { label: 'Edit destination', onSelect: () => setForm('edit') },
                {
                  label: endpoint.enabled ? 'Disable' : 'Enable',
                  onSelect: () => dev.set((s) => void (s.endpoints[endpoint.id].enabled = !endpoint.enabled))
                },
                {
                  label: 'Delete destination',
                  danger: true,
                  onSelect: () => (dev.set((s) => void delete s.endpoints[endpoint.id]), open('webhooks'))
                }
              ]}
            />
          </div>
          <div className='mt-2 flex gap-5'>
            {(['Overview', 'Event deliveries'] as const).map((t) => (
              <button
                key={t}
                type='button'
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 pb-2.5 text-[14px] font-semibold ${t === tab ? 'border-[#7f75ff] text-[#a59dff]' : 'border-transparent text-[#8a93a3] hover:text-[#e6e9ee]'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        {tab === 'Overview' ? (
          <div className='overflow-y-auto p-5'>
            <Pairs
              rows={[
                ['Destination ID', endpoint.id],
                ['Status', endpoint.enabled ? 'Active' : 'Disabled'],
                ['Created', dayTime(endpoint.createdAt)],
                ['API version', endpoint.apiVersion],
                ['Description', endpoint.description ?? 'No description'],
                ['Listening to', endpoint.events.includes('*') ? 'All events' : endpoint.events.join(', ')],
                [
                  'Signing secret',
                  shownSecret === endpoint.id ? (
                    <span key='s' className='flex items-center gap-2 font-mono text-[13px]'>
                      <span className='break-all'>{endpoint.secret}</span>
                      <CopyButton text={endpoint.secret} label='Copy signing secret' size={14} />
                    </span>
                  ) : (
                    <span key='s' className='flex items-center gap-3 font-mono text-[13px]'>
                      whsec_••••••••••••
                      <button
                        type='button'
                        className={`font-sans ${LINK}`}
                        onClick={() => setShown(endpoint.id)}
                      >
                        Reveal
                      </button>
                    </span>
                  )
                ]
              ]}
            />
            <p className='text-[14px] text-[#a6afbd]'>
              {sent.length} {sent.length === 1 ? 'delivery' : 'deliveries'}, {failed} failed. Failed
              deliveries are retried for up to three days in live mode.
            </p>
          </div>
        ) : (
          <div className='min-h-0 flex-1'>
            <Split
              open={!!eventId}
              onBack={() => setEvent('')}
              list={
                <>
                  <p className='mb-1 flex items-center justify-between text-[13px] text-[#8a93a3]'>
                    {latest.length} events
                    <span className={`flex items-center gap-1.5 ${LINK}`}>
                      <RefreshCw size={12} /> Live
                    </span>
                  </p>
                  {latest.slice(0, 80).map((d) => (
                    <Row key={d.id} on={d.eventId === chosen?.id} onClick={() => setEvent(d.eventId)}>
                      <StatusTag status={d.status} />
                      <span className='min-w-0 flex-1 truncate font-mono'>
                        {events.find((e) => e.id === d.eventId)?.type ?? d.eventId}
                      </span>
                      <span className='shrink-0 text-[#8a93a3]'>{seconds(d.at)}</span>
                    </Row>
                  ))}
                  {!latest.length && (
                    <Nothing title='No deliveries yet'>Events are sent here as soon as they happen.</Nothing>
                  )}
                </>
              }
              detail={chosen && <EventDetail event={chosen} endpointId={endpoint.id} open={open} />}
            />
          </div>
        )}
      </div>
    </div>
  );
}
