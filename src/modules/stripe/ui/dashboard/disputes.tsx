import { useState } from 'react';
import { REASONS } from '../../engine/disputes';
import { flows, paymentOf } from '../../engine/state';
import { day, DisputeBadge, Money } from '../kit/format';
import { Empty, PageHead, Table, Tabs } from '../kit/layout';
import { useDashboard } from './live';
import type { Dispute } from '../../engine/types';

const TABS = [
  { id: 'needs_response', label: 'Needs response' },
  { id: 'under_review', label: 'In review' },
  { id: 'closed', label: 'Closed' },
  { id: 'all', label: 'All disputes' }
] as const;

export default function Disputes(): React.JSX.Element {
  const { live } = useDashboard();
  const { disputes } = flows.use((s) => ({ disputes: s.disputes }));
  const mine = disputes.filter((d) => d.live === live);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>(
    mine.some((d) => d.status === 'needs_response') || !mine.length ? 'needs_response' : 'all'
  );
  const rows = mine.filter(
    (d) => tab === 'all' || (tab === 'closed' ? d.status === 'won' || d.status === 'lost' : d.status === tab)
  );
  return (
    <>
      <PageHead title='Disputes' />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <Table<Dispute>
        key={tab}
        rows={rows}
        to={(d) => `/disputes/${d.id}`}
        columns={[
          { head: 'Amount', cell: (d) => <Money cents={d.amountCents} /> },
          { head: '', cell: (d) => <DisputeBadge dispute={d} /> },
          { head: 'Reason', wide: true, cell: (d) => REASONS[d.reason].label },
          { head: 'Customer', cell: (d) => paymentOf(d.paymentId)?.email ?? '—', wide: true },
          { head: 'Disputed on', cell: (d) => day(d.openedAt), align: 'right', wide: true },
          {
            head: 'Respond by',
            cell: (d) => (d.status === 'needs_response' ? day(d.dueAt) : '—'),
            align: 'right'
          }
        ]}
        empty={
          <Empty title={mine.length ? 'No disputes here' : 'No disputes'}>
            A dispute happens when a customer questions a payment with their bank. When it does, you can
            answer with evidence here.
          </Empty>
        }
      />
    </>
  );
}
