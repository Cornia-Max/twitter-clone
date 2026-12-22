import { usd } from '@/world/money';
import { payoutEntries } from '../../engine/ledger';
import { flows } from '../../engine/state';
import { PayoutBadge, utcDay } from '../kit/format';
import { CopyId, Details, Empty, PageHead, Panel, Table, Banner } from '../kit/layout';
import { LEDGER_COLUMNS } from './balances';

export default function PayoutPage({ id }: { id: string }): React.JSX.Element {
  const { payout } = flows.use((s) => ({ payout: s.payouts.find((p) => p.id === id), ledger: s.ledger }));
  const crumb = { label: 'Payouts', to: '/payouts' };
  if (!payout)
    return (
      <>
        <PageHead title='Payout' crumb={crumb} />
        <Empty title='We couldn’t find that payout'>It may belong to the other mode.</Empty>
      </>
    );
  const entries = payoutEntries(payout);
  const sum = (types: string[]): [number, number, number] => {
    const rows = entries.filter((e) => types.includes(e.type));
    return [
      rows.length,
      rows.reduce((a, e) => a + e.amountCents, 0),
      rows.reduce((a, e) => a + e.feeCents, 0)
    ];
  };
  const rows: [string, [number, number, number]][] = [
    ['Charges', sum(['charge'])],
    ['Refunds', sum(['refund'])],
    ['Adjustments', sum(['adjustment', 'stripe_fee'])]
  ];
  return (
    <>
      <PageHead
        crumb={crumb}
        title={
          <span className='tabular-nums'>
            {usd(payout.amountCents)} <span className='font-normal text-[#818da0]'>USD</span>
          </span>
        }
        badge={<PayoutBadge payout={payout} />}
      />
      {payout.failure && (
        <Banner tone='red' title='This payout failed'>
          {payout.failure}
        </Banner>
      )}
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel title='Summary'>
            <div className='no-scrollbar overflow-x-auto'>
              <table className='w-full text-[14px] tabular-nums'>
                <thead>
                  <tr className='border-b border-[#d8dee4] text-right text-[12px]'>
                    <th className='py-2 text-left font-semibold'>&nbsp;</th>
                    {['Count', 'Gross', 'Fees', 'Total'].map((h) => (
                      <th key={h} className='px-2 py-2 font-semibold last:pr-0'>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, [n, gross, fees]]) => (
                    <tr key={label} className='border-b border-[#ebeef1] text-right text-[#596171]'>
                      <td className='py-2 text-left'>{label}</td>
                      <td className='px-2'>{n}</td>
                      <td className='px-2'>{usd(gross)}</td>
                      <td className='px-2'>{usd(-fees)}</td>
                      <td>{usd(gross - fees)}</td>
                    </tr>
                  ))}
                  <tr className='text-right font-semibold text-[#353a44]'>
                    <td className='py-2 text-left'>Payout</td>
                    <td />
                    <td />
                    <td className='px-2'>{payout.feeCents ? usd(-payout.feeCents) : ''}</td>
                    <td>{usd(payout.amountCents)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title='Transactions'>
            <Table
              rows={entries}
              columns={LEDGER_COLUMNS}
              to={(e) =>
                e.sourceId.startsWith('du_') ? `/disputes/${e.sourceId}` : `/payments/${e.sourceId}`
              }
              empty={
                <p className='py-6 text-[14px] text-[#6a7383]'>
                  The transactions of this payout are no longer kept.
                </p>
              }
            />
          </Panel>
        </div>
        <Panel title='Details'>
          <Details
            stacked
            rows={[
              ['Payout ID', <CopyId key='i' id={payout.id} />],
              ['Method', payout.method === 'instant' ? 'Instant' : 'Standard'],
              ['Type', payout.automatic ? 'Automatic' : 'Manual'],
              ['Initiated', utcDay(payout.createdAt)],
              [payout.status === 'paid' ? 'Arrived' : 'Estimated arrival', utcDay(payout.arrivesAt)],
              ['Destination', `${payout.bankName} •••• ${payout.bankLast4}`],
              payout.feeCents > 0 && ['Fee', usd(payout.feeCents)]
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
