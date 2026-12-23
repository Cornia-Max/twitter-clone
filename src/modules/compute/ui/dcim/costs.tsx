import { useState } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { BarChart } from '@/ui/charts';
import { usd } from '@/world/money';
import { datacenter, useHostPayouts, useRunningBill, useSiteBills } from '../../engine';
import { HOST_FEE } from '../../engine/datacenter/rental';
import { onHouseholdBill } from '../../engine/datacenter/sites';
import { dateOnly, gpuLabel, rate } from '../shared/labels';
import { Badge, Button, Cell, CHART, Empty, LinkButton, Modal, Note, Panel, Stat, Stats, Table } from './kit';
import { billColumns, dollars, economicsOf, LIFETIME_MONTHS, MONTH_HOURS, shortDollars } from './logic';
import { Pay } from './pay';
import type { OwnedNode, Site, SiteBill } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

const BILL: Record<SiteBill['status'], { label: string; colour: string }> = {
  paid: { label: 'Paid', colour: '#73bf69' },
  open: { label: 'Open', colour: '#5794f2' },
  failed: { label: 'Overdue', colour: '#f2495c' }
};

function PayBill({
  bill,
  site,
  onClose
}: {
  bill: SiteBill;
  site: Site;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(site.payWith);
  const [error, setError] = useState<string | null>(null);
  const pay = (): void => {
    const result = datacenter.payBill(bill.id, source ?? undefined);
    if (!result.ok) return setError(result.message ?? 'The payment failed.');
    toast('Invoice paid');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Invoice of ${dateOnly(bill.at)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={pay}>
            Pay {usd(bill.totalCents)}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <Lines lines={bill.lines} totalCents={bill.totalCents} />
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

const Lines = ({ lines, totalCents }: Pick<SiteBill, 'lines' | 'totalCents'>): React.JSX.Element => (
  <dl className='grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[13px] tabular-nums'>
    {lines.map((l) => (
      <div key={l.label} className='contents'>
        <dt className='text-[#9fa0ab]'>{l.label}</dt>
        <dd className='text-right'>{usd(l.amountCents)}</dd>
      </div>
    ))}
    <dt className='border-t border-[#34363d] pt-1.5 font-medium text-white'>Total</dt>
    <dd className='border-t border-[#34363d] pt-1.5 text-right font-medium text-white'>{usd(totalCents)}</dd>
  </dl>
);

/** Servers at home hang on the household's meter: what they use is on the bill of the power company. */
function HouseholdMeter({ kwh, kwhCents }: { kwh: number; kwhCents: number }): React.JSX.Element {
  const supplier = tryService('local')?.provider('electricity');
  const name = supplier?.name ?? 'your power company';
  return (
    <div className='grid grid-cols-1 gap-3 text-[13px]'>
      <p>
        Your servers used {Math.round(kwh).toLocaleString('en-US')} kWh so far this month, about{' '}
        {usd(Math.round(kwh * kwhCents))} with cooling. It is on the household bill from {name}.
      </p>
      {supplier && (
        <Button className='justify-self-start' onClick={() => openUrl(`${supplier.website}/account`)}>
          Open the bill
        </Button>
      )}
    </div>
  );
}

export function Costs({
  site,
  nodes,
  go
}: {
  site: Site;
  nodes: OwnedNode[];
  go: (to: string) => void;
}): React.JSX.Element {
  const now = useNow(30 * SECOND);
  const running = useRunningBill(site.id);
  const bills = [...useSiteBills(site.id)].sort((a, b) => b.at - a.at);
  const { payouts, owedCents } = useHostPayouts();
  const [paying, setPaying] = useState<SiteBill | null>(null);
  const eco = economicsOf(site, nodes, datacenter.climate(site.id, now)?.itKw ?? 0, HOST_FEE);
  const cash = eco.rentCents + eco.energyCents + eco.insuranceCents;
  const income = eco.incomeHourlyCents * MONTH_HOURS;
  const chart = billColumns(bills);
  const rentable = nodes.filter((n) => n.rental);
  return (
    <div className={`grid grid-cols-1 gap-2 ${CHART}`}>
      <Stats>
        <Stat label='Cost per month' value={dollars(cash)} detail='At the current power draw' />
        <Stat
          label='Hardware'
          value={dollars(eco.hardwareCents)}
          unit='/mo'
          detail={`Price spread over ${LIFETIME_MONTHS} months`}
        />
        <Stat
          label='Cost of a GPU-hour'
          value={eco.perGpuHourCents === null ? '-' : rate(eco.perGpuHourCents)}
          detail='Every card, day and night'
        />
        <Stat
          label='Rental income'
          value={rate(eco.incomeHourlyCents)}
          unit='/h'
          detail={`After the ${HOST_FEE * 100}% platform fee`}
        />
        <Stat
          label='Margin at this rate'
          value={dollars(income - eco.totalCents)}
          unit='/mo'
          level={income >= eco.totalCents ? 'good' : income > 0 ? 'warning' : 'plain'}
          detail='Rental income less all costs'
        />
        <Stat label='Next payout' value={usd(Math.round(owedCents))} detail='Fridays, all sites' />
      </Stats>
      <div className='grid grid-cols-1 gap-2 @3xl:grid-cols-2'>
        <Panel title='Running month'>
          {running ? (
            <>
              {onHouseholdBill(site) && <HouseholdMeter kwh={running.kwh} kwhCents={site.kwhCents} />}
              {running.lines.length > 0 && (
                <div className={onHouseholdBill(site) ? 'mt-4' : undefined}>
                  <Lines lines={running.lines} totalCents={running.totalCents} />
                  <p className='mt-3 text-xs text-[#8e8f9a]'>
                    {Math.round(running.kwh).toLocaleString('en-US')} kWh since {dateOnly(running.from)}.
                    Billed on {dateOnly(running.to)}.
                  </p>
                </div>
              )}
            </>
          ) : (
            <Empty>Nothing is billed before the handover.</Empty>
          )}
        </Panel>
        <Panel title='Invoices per month'>
          {chart.labels.length ? (
            <BarChart
              label='Invoices per month by kind'
              height={190}
              stacked
              xType='category'
              formatY={(y) => shortDollars(y)}
              series={chart.kinds.map((k) => ({
                name: k.name,
                points: k.cents.map((c, i) => ({ x: chart.labels[i], y: c / 100 }))
              }))}
            />
          ) : (
            <Empty>No invoices yet.</Empty>
          )}
        </Panel>
      </div>
      {bills.length > 0 && (
        <Panel title='Invoices' flush>
          <Table head={['Date', 'Period', 'Energy', 'Status', 'Total', '']} right={[2, 4, 5]}>
            {bills.map((b) => (
              <tr key={b.id}>
                <Cell>{dateOnly(b.at)}</Cell>
                <Cell>
                  {dateOnly(b.from)} to {dateOnly(b.to)}
                </Cell>
                <Cell right>{Math.round(b.kwh).toLocaleString('en-US')} kWh</Cell>
                <Cell>
                  <Badge colour={BILL[b.status].colour}>{BILL[b.status].label}</Badge>
                </Cell>
                <Cell right>{usd(b.totalCents)}</Cell>
                <Cell right>
                  {b.status !== 'paid' && (
                    <Button small tone='primary' onClick={() => setPaying(b)}>
                      Pay
                    </Button>
                  )}
                </Cell>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
      <Panel title='Rented out' flush>
        {rentable.length ? (
          <Table
            head={['Server', 'GPUs', 'Price per GPU-hour', 'Now', 'Reliability', 'Earned']}
            right={[2, 4, 5]}
          >
            {rentable.map((n) => (
              <tr key={n.id}>
                <Cell>
                  <LinkButton onClick={() => go(`/machine/${n.id}`)}>{n.name}</LinkButton>
                </Cell>
                <Cell>{gpuLabel(n)}</Cell>
                <Cell right>{rate(n.rental?.pricePerGpuCents ?? 0)}</Cell>
                <Cell>
                  {n.rental?.contract
                    ? `Rented until ${dateOnly(n.rental.contract.endsAt)}`
                    : 'Waiting for a renter'}
                </Cell>
                <Cell right>{((n.rental?.reliability ?? 0) * 100).toFixed(2)}%</Cell>
                <Cell right>{usd(Math.round(n.rental?.earnedCents ?? 0))}</Cell>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No server is listed. Open a server to offer it on the marketplace.</Empty>
        )}
      </Panel>
      {payouts.length > 0 && (
        <Panel title='Payouts, all sites' flush>
          <Table head={['Date', 'GPU-hours', 'Amount']} right={[1, 2]}>
            {[...payouts]
              .sort((a, b) => b.at - a.at)
              .slice(0, 12)
              .map((p) => (
                <tr key={p.at}>
                  <Cell>{dateOnly(p.at)}</Cell>
                  <Cell right>{Math.round(p.hours).toLocaleString('en-US')}</Cell>
                  <Cell right>{usd(p.amountCents)}</Cell>
                </tr>
              ))}
          </Table>
        </Panel>
      )}
      {paying && <PayBill bill={paying} site={site} onClose={() => setPaying(null)} />}
    </div>
  );
}
