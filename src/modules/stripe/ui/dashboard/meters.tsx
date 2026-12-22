import { useState } from 'react';
import { Plus } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { CodeBlock } from '@/ui/code-block';
import { usd } from '@/world/money';
import { createMeter, usageOf } from '../../engine/catalog';
import { flows, stripe } from '../../engine/state';
import { Badge, Button, Field, Input } from '../kit/controls';
import { day, dayTime } from '../kit/format';
import { CopyId, Details, Empty, Modal, PageHead, Panel, Table } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { useDashboard } from './live';

function MeterForm({ live, onClose }: { live: boolean; onClose: (id?: string) => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [eventName, setEvent] = useState('');
  const event =
    eventName ||
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
  const taken = Object.values(stripe.get().meters).some((m) => m.live === live && m.eventName === event);
  return (
    <Modal
      open
      onClose={() => onClose()}
      title='Create meter'
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!name.trim() || !event || taken}
            onClick={() => onClose(createMeter(live, name.trim(), event).id)}
          >
            Create meter
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field label='Meter name' hint='Shown on invoices, for example API requests or Tokens.'>
          <Input autoFocus value={name} onChange={setName} />
        </Field>
        <Field
          label='Event name'
          hint='Your code sends usage under this name.'
          error={taken ? 'Another meter already uses this event name.' : undefined}
        >
          <Input
            value={event}
            onChange={(v) => setEvent(v.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))}
            className='font-mono text-[13px]'
          />
        </Field>
        <p className='text-[13px] text-[#6a7383]'>Values are added up per customer and month.</p>
      </div>
    </Modal>
  );
}

export default function Meters({ id }: { id?: string }): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const { meters, prices } = stripe.use((s) => ({ meters: s.meters, prices: s.prices }));
  const { customers } = flows.use((s) => ({ customers: s.customers }));
  const month = new Date(clock.now()).toISOString().slice(0, 7);
  const meter = id ? meters[id] : undefined;
  if (id) {
    const crumb = { label: 'Usage-based', to: '/meters' };
    if (!meter)
      return (
        <>
          <PageHead title='Meter' crumb={crumb} />
          <Empty title='We couldn’t find that meter'>It may belong to the other mode.</Empty>
        </>
      );
    const used = [...new Set(Object.keys(meter.usage).map((k) => k.split(':')[0]))].map((customerId) => ({
      id: customerId,
      units: usageOf(meter, customerId),
      all: Object.entries(meter.usage).reduce((n, [k, v]) => n + (k.startsWith(`${customerId}:`) ? v : 0), 0)
    }));
    const attached = Object.values(prices).filter((p) => p.meterId === meter.id);
    return (
      <>
        <PageHead
          crumb={crumb}
          title={meter.name}
          badge={<Badge tone='green'>Active</Badge>}
          actions={<Button onClick={() => go('/products?create=1')}>Create a price</Button>}
        />
        <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
          <div className='min-w-0'>
            <Panel title={`Usage in ${new Date(clock.now()).toLocaleDateString('en-US', { month: 'long' })}`}>
              <Table
                rows={used.sort((a, b) => b.units - a.units)}
                to={(u) => `/customers/${u.id}`}
                columns={[
                  { head: 'Customer', cell: (u) => customers[u.id]?.email || customers[u.id]?.name || u.id },
                  { head: 'This month', cell: (u) => u.units.toLocaleString('en-US'), align: 'right' },
                  { head: 'All time', cell: (u) => u.all.toLocaleString('en-US'), align: 'right' }
                ]}
                empty={<p className='py-5 text-[14px] text-[#6a7383]'>No usage reported yet.</p>}
              />
            </Panel>
            <Panel title='Report usage'>
              <CodeBlock
                className='mt-3'
                language='bash'
                code={`curl https://api.stripe.com/v1/billing/meter_events \\\n  -u "sk_${live ? 'live' : 'test'}_...:" \\\n  -d event_name=${meter.eventName} \\\n  -d "payload[stripe_customer_id]"=${used[0]?.id ?? 'cus_...'} \\\n  -d "payload[value]"=25`}
              />
            </Panel>
          </div>
          <Panel title='Details'>
            <Details
              stacked
              rows={[
                ['ID', <CopyId key='i' id={meter.id} />],
                ['Event name', <CopyId key='e' id={meter.eventName} />],
                ['Aggregation', 'Sum'],
                [
                  'Prices',
                  attached.length
                    ? attached
                        .map(
                          (p) =>
                            `${p.amountDecimal ? `$${Number(p.amountDecimal) / 100}` : usd(p.amountCents)} per unit`
                        )
                        .join(', ')
                    : 'None yet'
                ],
                ['Created', dayTime(meter.createdAt)]
              ]}
            />
          </Panel>
        </div>
      </>
    );
  }
  const mine = Object.values(meters)
    .filter((m) => m.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <PageHead
        title='Meters'
        actions={
          <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/meters?create=1')}>
            Create meter
          </Button>
        }
      />
      <Table
        rows={mine}
        to={(m) => `/meters/${m.id}`}
        columns={[
          { head: 'Name', cell: (m) => <span className='font-semibold text-[#353a44]'>{m.name}</span> },
          { head: 'Event name', cell: (m) => <code className='text-[12px]'>{m.eventName}</code> },
          {
            head: 'Usage this month',
            cell: (m) =>
              Object.entries(m.usage)
                .reduce((n, [k, v]) => n + (k.endsWith(month) ? v : 0), 0)
                .toLocaleString('en-US'),
            align: 'right'
          },
          { head: 'Created', cell: (m) => day(m.createdAt), align: 'right', wide: true }
        ]}
        empty={
          <Empty
            title='Create your first meter'
            action={
              <Button kind='primary' onClick={() => go('/meters?create=1')}>
                Create meter
              </Button>
            }
          >
            Meters count what your customers use, such as tokens or API requests, so that you can bill for it
            at the end of each month.
          </Empty>
        }
      />
      {parsePath(path).query.has('create') && (
        <MeterForm
          live={live}
          onClose={(made) => go(made ? `/meters/${made}` : '/meters', { replace: true })}
        />
      )}
    </>
  );
}
