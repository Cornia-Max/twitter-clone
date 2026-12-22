import { useState } from 'react';
import { X } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { flows, stripe } from '../../engine/state';
import { Button, Input, Select } from '../kit/controls';
import { PaymentBadge, dayTime, Money } from '../kit/format';
import { Empty, PageHead, Panel, StatusBoxes, Table, Tabs } from '../kit/layout';
import { useDashboard } from './live';
import type { Payment } from '../../engine/types';

const level = (risk: number): 'Normal' | 'Elevated' | 'High' =>
  risk >= 75 ? 'High' : risk >= 65 ? 'Elevated' : 'Normal';
export const RiskScore = ({ risk }: { risk: number }): React.JSX.Element => (
  <span className='inline-flex items-center gap-2 tabular-nums'>
    <span
      className={`w-6 rounded text-center text-[12px] font-semibold ${{ Normal: 'bg-[#eafcdd] text-[#217005]', Elevated: 'bg-[#fdf8c9] text-[#b13600]', High: 'bg-[#fef4f6] text-[#c0123c]' }[level(risk)]}`}
    >
      {risk}
    </span>
    {level(risk)}
  </span>
);

function List({
  kind,
  placeholder,
  clean
}: {
  kind: 'email' | 'country';
  placeholder: string;
  clean: (text: string) => string | null;
}): React.JSX.Element {
  const { radar } = stripe.use((s) => ({ radar: s.radar }));
  const [text, setText] = useState('');
  const value = clean(text);
  return (
    <Panel title={kind === 'email' ? 'Blocked emails' : 'Blocked card countries'}>
      <form
        className='flex gap-2 py-3'
        onSubmit={(e) => {
          e.preventDefault();
          if (!value || radar.lists[kind].includes(value)) return;
          stripe.set((s) => void s.radar.lists[kind].push(value));
          setText('');
        }}
      >
        <span className='flex-1'>
          <Input value={text} onChange={setText} placeholder={placeholder} aria-label={placeholder} />
        </span>
        <Button size='medium' type='submit' disabled={!value}>
          Add
        </Button>
      </form>
      {radar.lists[kind].map((item) => (
        <p
          key={item}
          className='flex items-center justify-between border-t border-[#ebeef1] py-2 text-[14px]'
        >
          {item}
          <button
            type='button'
            aria-label={`Remove ${item}`}
            onClick={() =>
              stripe.set((s) => void (s.radar.lists[kind] = s.radar.lists[kind].filter((x) => x !== item)))
            }
            className='rounded p-1 text-[#6a7383] hover:bg-[#f5f6f8]'
          >
            <X size={14} />
          </button>
        </p>
      ))}
      {!radar.lists[kind].length && <p className='pb-3 text-[14px] text-[#6a7383]'>This list is empty.</p>}
    </Panel>
  );
}

export default function Radar(): React.JSX.Element {
  const { live } = useDashboard();
  const { payments, disputes } = flows.use((s) => ({ payments: s.payments, disputes: s.disputes }));
  const { radar } = stripe.use((s) => ({ radar: s.radar }));
  const [tab, setTab] = useState<'Overview' | 'Rules' | 'Lists'>('Overview');
  const [box, setBox] = useState<'high' | 'elevated' | 'blocked'>('blocked');
  const since = clock.now() - 90 * DAY;
  const recent = payments.filter((p) => p.live === live && p.at > since);
  const groups: Record<typeof box, Payment[]> = {
    blocked: recent.filter((p) => p.status === 'blocked'),
    high: recent.filter((p) => p.risk >= 75),
    elevated: recent.filter((p) => p.risk >= 65 && p.risk < 75)
  };
  const paid = recent.filter((p) => p.status === 'succeeded').length;
  const disputed = disputes.filter((d) => d.live === live && d.openedAt > since).length;
  return (
    <>
      <PageHead title='Radar' />
      <Tabs tabs={['Overview', 'Rules', 'Lists']} value={tab} onChange={setTab} />
      {tab === 'Overview' && (
        <>
          <div className='mb-6 grid grid-cols-2 gap-5 @2xl/page:grid-cols-4'>
            {[
              ['Payments screened', recent.length.toLocaleString('en-US')],
              ['Blocked', groups.blocked.length.toLocaleString('en-US')],
              ['Disputes', disputed.toLocaleString('en-US')],
              ['Dispute rate', paid ? `${((disputed / paid) * 100).toFixed(2)}%` : '—']
            ].map(([label, value]) => (
              <div key={label}>
                <p className='text-[13px] text-[#596171]'>{label}</p>
                <p className='text-[20px] leading-7 font-bold tabular-nums'>{value}</p>
                <p className='text-[12px] text-[#6a7383]'>Last 90 days</p>
              </div>
            ))}
          </div>
          <StatusBoxes
            value={box}
            onChange={setBox}
            boxes={[
              { id: 'blocked', label: 'Blocked', count: groups.blocked.length },
              { id: 'high', label: 'High risk', count: groups.high.length },
              { id: 'elevated', label: 'Elevated risk', count: groups.elevated.length }
            ]}
          />
          <Table<Payment>
            rows={groups[box]}
            to={(p) => `/payments/${p.id}`}
            columns={[
              { head: 'Amount', cell: (p) => <Money cents={p.amountCents} /> },
              { head: '', cell: (p) => <PaymentBadge payment={p} /> },
              { head: 'Risk score', cell: (p) => <RiskScore risk={p.risk} /> },
              { head: 'Customer', cell: (p) => p.email || p.name, wide: true },
              { head: 'Date', cell: (p) => dayTime(p.at), align: 'right' }
            ]}
            empty={
              <Empty title='Nothing here'>
                Radar scores every payment from 0 to 99 and blocks the ones most likely to be fraud.
              </Empty>
            }
          />
        </>
      )}
      {tab === 'Rules' && (
        <Panel title='When should a payment be blocked?'>
          {[
            [
              <span key='r' className='flex flex-wrap items-center gap-2'>
                Block if risk score is at least
                <span className='w-24'>
                  <Select
                    aria-label='Risk score'
                    value={String(radar.blockAt)}
                    onChange={(v) => stripe.set((s) => void (s.radar.blockAt = Number(v)))}
                    options={['60', '65', '70', '75', '80', '85', '90']}
                  />
                </span>
              </span>,
              'A lower score blocks more fraud, and more good customers with it. Stripe’s default is 75.'
            ],
            ['Block if CVC verification fails', 'The three digits on the back of the card were wrong.'],
            [
              'Block if the email or card country is on a block list',
              `${radar.lists.email.length} emails, ${radar.lists.country.length} countries`
            ]
          ].map(([title, text], i) => (
            <div key={i} className='border-b border-[#ebeef1] py-3 text-[14px]'>
              <div className='font-semibold'>{title}</div>
              <p className='mt-0.5 text-[#596171]'>{text}</p>
            </div>
          ))}
        </Panel>
      )}
      {tab === 'Lists' && (
        <div className='grid gap-x-10 @3xl/page:grid-cols-2'>
          <List
            kind='email'
            placeholder='name@example.com'
            clean={(t) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.trim()) ? t.trim().toLowerCase() : null)}
          />
          <List
            kind='country'
            placeholder='Two-letter code, for example NG'
            clean={(t) => (/^[A-Za-z]{2}$/.test(t.trim()) ? t.trim().toUpperCase() : null)}
          />
        </div>
      )}
    </>
  );
}
