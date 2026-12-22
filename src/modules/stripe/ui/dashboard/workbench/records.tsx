import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { apiEvent } from '../../../engine/api-objects';
import { resend } from '../../../engine/events';
import { callAsMerchant } from '../../../engine/api/server';
import { maskKey } from '../../../engine/keys';
import { dev } from '../../../engine/state';
import { day, dayTime, seconds } from '../../kit/format';
import { useDashboard } from '../live';
import { DARK_FIELD, DarkButton, Json, LINK, Nothing, Pairs, Row, Split, StatusTag } from './parts';
import type { StripeEvent } from '../../../engine/types';

interface TabProps {
  id?: string;
  open: (tab: string, id?: string) => void;
}
const Day = ({ at, before }: { at: number; before?: number }): React.JSX.Element | null =>
  before !== undefined && day(before) === day(at) ? null : (
    <p className='pt-3 pb-2 text-[13px] font-medium text-[#8a93a3]'>{day(at)}</p>
  );

export function Logs({ id, open }: TabProps): React.JSX.Element {
  const { live } = useDashboard();
  const { logs, keys } = dev.use((s) => ({ logs: s.logs, keys: s.keys }));
  const [q, setQ] = useState('');
  const [failed, setFailed] = useState(false);
  const mine = logs.filter(
    (l) =>
      l.live === live &&
      (!failed || l.status >= 400) &&
      (!q || `${l.id} ${l.method} ${l.path} ${l.response}`.toLowerCase().includes(q.toLowerCase()))
  );
  const log = logs.find((l) => l.id === id) ?? mine[0];
  return (
    <Split
      open={!!id}
      onBack={() => open('logs')}
      list={
        <>
          <div className='flex gap-2'>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder='Filter by ID, path or text'
              aria-label='Filter logs'
              className={`${DARK_FIELD} h-8`}
            />
            <DarkButton className='h-8' aria-pressed={failed} onClick={() => setFailed(!failed)}>
              {failed ? 'Failed only' : 'All'}
            </DarkButton>
          </div>
          {mine.slice(0, 120).map((l, i) => (
            <div key={l.id}>
              <Day at={l.at} before={mine[i - 1]?.at} />
              <Row on={l.id === log?.id} onClick={() => open('logs', l.id)} mono>
                <StatusTag status={l.status} />
                <span className='w-14 shrink-0'>{l.method}</span>
                <span className='min-w-0 flex-1 truncate'>{l.path}</span>
                <span className='shrink-0 font-sans text-[#8a93a3]'>{seconds(l.at)}</span>
              </Row>
            </div>
          ))}
          {!mine.length && (
            <Nothing title='No requests found'>
              Every request to api.stripe.com with your keys is logged here.
            </Nothing>
          )}
        </>
      }
      detail={
        log && (
          <>
            <h3 className='mb-3 flex flex-wrap items-center gap-2 text-[16px] font-semibold text-[#e6e9ee]'>
              {log.method} {log.path} <StatusTag status={log.status} />
            </h3>
            <Pairs
              rows={[
                ['ID', log.id],
                ['Time', dayTime(log.at)],
                ['Source', log.origin],
                [
                  'API key',
                  log.keyId && keys[log.keyId]
                    ? `${keys[log.keyId].name} (${maskKey(keys[log.keyId].token)})`
                    : 'Deleted key'
                ]
              ]}
            />
            <Json title='Response body' text={log.response} />
            {log.body && (
              <Json
                title={log.method === 'GET' ? 'Request query parameters' : 'Request POST body'}
                text={JSON.stringify(Object.fromEntries(new URLSearchParams(log.body)), null, 2)}
              />
            )}
          </>
        )
      }
    />
  );
}

export function EventDetail({
  event,
  endpointId,
  open
}: {
  event: StripeEvent;
  endpointId?: string;
  open: TabProps['open'];
}): React.JSX.Element {
  const { deliveries, endpoints } = dev.use((s) => ({ deliveries: s.deliveries, endpoints: s.endpoints }));
  const tries = deliveries.filter(
    (d) => d.eventId === event.id && (!endpointId || d.endpointId === endpointId)
  );
  const last = tries[0];
  return (
    <>
      <p className='mb-1 text-right font-mono text-[12px] text-[#8a93a3]'>{event.id}</p>
      <h3 className='mb-3 flex flex-wrap items-center gap-2 text-[16px] font-semibold text-[#e6e9ee]'>
        {event.type}
        {last &&
          (last.status >= 200 && last.status < 300 ? (
            <span className='rounded border border-[#3a3e49] px-1.5 text-[12px] font-medium text-[#a6afbd]'>
              ✓ Delivered
            </span>
          ) : (
            <StatusTag status={last.status} />
          ))}
      </h3>
      <Pairs
        rows={[
          ['Origin date', dayTime(event.at)],
          [
            'Source',
            event.requestId ? (
              <button key='s' type='button' className={LINK} onClick={() => open('logs', event.requestId)}>
                API → {event.requestId}
              </button>
            ) : (
              'Automatic'
            )
          ],
          ...tries
            .slice(0, 1)
            .flatMap((d): [string, string][] => (d.nextAt ? [['Next retry', dayTime(d.nextAt)]] : []))
        ]}
      />
      {Object.values(endpoints)
        .filter((e) => (endpointId ? e.id === endpointId : tries.some((t) => t.endpointId === e.id)))
        .map((endpoint) => (
          <div key={endpoint.id} className='mb-5'>
            <p className='mb-2 flex items-center justify-between gap-3 text-[13px] font-medium text-[#8a93a3]'>
              <span className='truncate'>Delivery attempts to {endpoint.url}</span>
              <DarkButton onClick={() => resend(event.id, endpoint.id)}>Resend</DarkButton>
            </p>
            {tries
              .filter((t) => t.endpointId === endpoint.id)
              .map((t) => (
                <details key={t.id} className='py-1 text-[13px] text-[#d3d8e0]'>
                  <summary className='flex cursor-pointer items-center gap-2'>
                    <StatusTag status={t.status} /> {dayTime(t.at)}
                  </summary>
                  <pre className='mt-1 max-h-40 overflow-auto rounded bg-[#1c1e24] p-2 text-[12px] whitespace-pre-wrap'>
                    {t.body || '(empty response)'}
                  </pre>
                </details>
              ))}
          </div>
        ))}
      <Json title='Event data' text={JSON.stringify(apiEvent(event, 0), null, 2)} />
    </>
  );
}

export function Events({ id, open }: TabProps): React.JSX.Element {
  const { live } = useDashboard();
  const { events } = dev.use((s) => ({ events: s.events }));
  const [q, setQ] = useState('');
  const mine = useMemo(
    () =>
      events
        .filter(
          (e) =>
            e.live === live && (!q || `${e.id} ${e.type} ${e.object}`.toLowerCase().includes(q.toLowerCase()))
        )
        .sort((a, b) => b.at - a.at),
    [events, live, q]
  );
  const event = events.find((e) => e.id === id) ?? mine[0];
  return (
    <Split
      open={!!id}
      onBack={() => open('events')}
      list={
        <>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder='Filter by type, event ID or resource ID'
            aria-label='Filter events'
            className={`${DARK_FIELD} h-8`}
          />
          {mine.slice(0, 120).map((e, i) => (
            <div key={e.id}>
              <Day at={e.at} before={mine[i - 1]?.at} />
              <Row on={e.id === event?.id} onClick={() => open('events', e.id)}>
                <span className='min-w-0 flex-1 truncate font-mono'>{e.type}</span>
                <span className='shrink-0 text-[#8a93a3]'>{seconds(e.at)}</span>
              </Row>
            </div>
          ))}
          {!mine.length && (
            <Nothing title='No events found'>Events record what happens in your account.</Nothing>
          )}
        </>
      }
      detail={event && <EventDetail event={event} open={open} />}
    />
  );
}

const PATHS: [RegExp, string][] = [
  [/^cus_/, 'customers'],
  [/^(pi)_/, 'payment_intents'],
  [/^(ch|py)_/, 'charges'],
  [/^prod_/, 'products'],
  [/^price_/, 'prices'],
  [/^sub_/, 'subscriptions'],
  [/^in_/, 'invoices'],
  [/^cs_/, 'checkout/sessions'],
  [/^plink_/, 'payment_links'],
  [/^pm_/, 'payment_methods'],
  [/^po_/, 'payouts'],
  [/^(du|dp)_/, 'disputes'],
  [/^re_/, 'refunds'],
  [/^evt_/, 'events'],
  [/^we_/, 'webhook_endpoints'],
  [/^txn_/, 'balance_transactions'],
  [/^mtr_/, 'billing/meters']
];

/** Paste an id, see the object with everything that happened to it. */
export function Inspector({ id = '', open }: TabProps): React.JSX.Element {
  const { live } = useDashboard();
  const { events } = dev.use((s) => ({ events: s.events }));
  const [text, setText] = useState(id);
  const [found, setFound] = useState<{ id: string; ok: boolean; body: string } | null>(null);
  const look = async (wanted: string): Promise<void> => {
    const path = PATHS.find(([pattern]) => pattern.test(wanted))?.[1];
    if (!path) return setFound({ id: wanted, ok: false, body: `No resource with the ID “${wanted}”.` });
    const response = await callAsMerchant(live, 'GET', `/v1/${path}/${encodeURIComponent(wanted)}`);
    setFound({
      id: wanted,
      ok: response.status === 200,
      body:
        response.status === 200
          ? response.body
          : `No such resource in ${live ? 'live' : 'test'} mode: ${wanted}`
    });
  };
  const related = found?.ok
    ? events.filter((e) => e.live === live && e.object.includes(`"${found.id}"`)).slice(0, 20)
    : [];
  return (
    <div className='h-full overflow-y-auto p-4'>
      <form
        className='flex gap-2'
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void look(text.trim());
        }}
      >
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Search by resource ID, for example cus_… or pi_…'
          aria-label='Resource ID'
          className={`${DARK_FIELD} h-9 font-mono text-[13px]!`}
        />
        <DarkButton type='submit' className='h-9'>
          Inspect
        </DarkButton>
      </form>
      {!found && (
        <Nothing title='Inspect an API object'>
          Enter the ID of a customer, payment, product, invoice or any other resource to see its current state
          and history.
        </Nothing>
      )}
      {found && !found.ok && <Nothing title='Not found'>{found.body}</Nothing>}
      {found?.ok && (
        <div className='mt-4 grid gap-6 @3xl/bench:grid-cols-[1fr_320px]'>
          <Json title='Overview' text={found.body} />
          <div>
            <p className='mb-1 text-[13px] font-medium text-[#8a93a3]'>Related events</p>
            {related.map((e) => (
              <Row key={e.id} on={false} onClick={() => open('events', e.id)}>
                <Check size={13} className='text-[#8a93a3]' />
                <span className='min-w-0 flex-1 truncate font-mono'>{e.type}</span>
                <span className='text-[#8a93a3]'>{seconds(e.at)}</span>
              </Row>
            ))}
            {!related.length && <p className='py-3 text-[13px] text-[#8a93a3]'>No events.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
