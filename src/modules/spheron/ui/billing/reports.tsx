import { useState } from 'react';
import cn from 'clsx';
import {
  BanknotesIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  CloudIcon,
  CreditCardIcon,
  MapPinIcon,
  XCircleIcon
} from '@heroicons/react/24/solid';
import { ChartLine, Hash, ReceiptText } from 'lucide-react';
import { DAY, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { plural, timeAgo } from '@/ui/format';
import { deposits, memoryType, sourceLabel, usageSince } from '../../engine/billing';
import { operatorOf, regionName } from '../../engine/catalog';
import { instanceById, instances } from '../../engine/instances';
import { SERVICE, team } from '../../engine/account';
import { Badge, Empty, Outline, Select } from '../kit/controls';
import { ServerIcon } from '../kit/icons';
import { Box, Caps, IconBox, Panel } from '../kit/panel';
import { cash, clockTime, day, hours, rate, shortId } from '../labels';
import { ReceiptDialog } from './receipt';
import type { ReactNode } from 'react';
import type { Payment } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

const RANGES = [
  { value: 0, label: 'All Time' },
  { value: 1, label: 'Last 24 Hours' },
  { value: 7, label: 'Last 7 Days' },
  { value: 30, label: 'Last 30 Days' },
  { value: 90, label: 'Last 90 Days' }
];

const Report = ({
  title,
  hint,
  range,
  onRange,
  children
}: {
  title: string;
  hint: string;
  range: number;
  onRange: (days: number) => void;
  children: ReactNode;
}): React.JSX.Element => (
  <Panel className='mt-4 p-4 @2xl:p-[25px]'>
    <div className='flex flex-wrap items-start justify-between gap-4'>
      <div>
        <h3 className='font-mono text-base font-bold'>{title}</h3>
        <p className='mt-1 text-[13.5px] text-(--muted)'>{hint}</p>
      </div>
      <Select
        mono
        label='Time range'
        className='h-9 @xl:w-72'
        value={range}
        onChange={onRange}
        options={RANGES}
      />
    </div>
    {children}
  </Panel>
);
const Total = ({
  label,
  hint,
  mark,
  icon,
  children
}: {
  label: string;
  hint: string;
  mark: 'blue' | 'grey';
  icon?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <Box mark={mark} className='p-4 @2xl:px-6'>
    <p className='flex items-center gap-2 text-(--muted)'>
      {icon}
      <Caps>{label}</Caps>
    </p>
    <p className='mt-1.5 truncate font-mono text-[24px] leading-7'>{children}</p>
    <p className='mt-1 truncate text-[11px] text-(--muted)'>{hint}</p>
  </Box>
);
const Dot = (): React.JSX.Element => (
  <span aria-hidden className='text-(--faint)'>
    ·
  </span>
);

/** Range start rounded to the minute, so that totals do not flicker. */
const startOf = (days: number, now: Ms): Ms => (days ? Math.floor((now - days * DAY) / MINUTE) * MINUTE : 0);

export function UsageAnalytics({ onOpen }: { onOpen: (id: Id) => void }): React.JSX.Element {
  const now = useNow(SECOND);
  const [range, setRange] = useState(0);
  const from = startOf(range, now);
  const { gpuCents, volumeCents, billed, byInstance } = usageSince(from);
  const records = instances.use((s) => s.byId);
  const rows = Object.values(records)
    .filter((r) => byInstance.has(r.machine.id) || r.machine.createdAt >= from)
    .sort((a, b) => b.machine.createdAt - a.machine.createdAt);
  const cloud = service('cloud');
  const volumes = cloud.vmVolumes();
  const ever = new Set([
    ...volumes.map((v) => v.id),
    ...cloud
      .usage({ from: 0, to: Infinity })
      .filter((u) => u.kind === 'storage' && u.resourceId.startsWith('vol_'))
      .map((u) => u.resourceId)
  ]).size;
  const during = range ? (RANGES.find((r) => r.value === range)?.label ?? '') : 'All time';
  return (
    <Report
      title='Usage Analytics'
      hint='Detailed breakdown of your GPU and storage usage costs'
      range={range}
      onRange={setRange}
    >
      <div className='mt-6 grid gap-4 @md:grid-cols-2 @4xl:grid-cols-4'>
        <Total mark='blue' label='Deployments' hint={during}>
          {rows.length}
        </Total>
        <Total mark='blue' label='GPU Spend' hint={plural(billed, 'billed instance')}>
          {cash(gpuCents)}
        </Total>
        <Total mark='grey' label='Active Volumes' hint={`${ever} total all time`}>
          {volumes.length}
        </Total>
        <Total mark='grey' label='Volume Cost' hint={range ? during : 'All time accumulated'}>
          {cash(volumeCents)}
        </Total>
      </div>
      <h4 className='mt-9 mb-5 flex items-center gap-2'>
        <ServerIcon size={15} />
        <Caps className='text-[11px] text-(--ink)'>GPU Deployments</Caps>
        <span aria-hidden className='ml-2 h-px flex-1 bg-(--line)' />
      </h4>
      {rows.length ? (
        <ul className='grid gap-3'>
          {rows.map(({ machine }) => {
            const bill = byInstance.get(machine.id);
            const { gpuName = '', cluster = '' } = machine.vm ?? {};
            const now_ = instanceById(machine.id) ?? machine;
            const over = now_.status === 'terminated';
            return (
              <li key={machine.id}>
                <button
                  type='button'
                  onClick={() => onOpen(machine.id)}
                  className='flex w-full cursor-pointer items-center gap-4 border border-(--hair) bg-(--inner) px-4 py-4 text-left outline-none hover:border-(--muted) focus-visible:ring-2 focus-visible:ring-(--ink) @2xl:gap-5 @2xl:px-6'
                >
                  <ServerIcon size={17} className='hidden shrink-0 @md:block' />
                  <span className='min-w-0 flex-1'>
                    <span className='flex flex-wrap items-baseline gap-x-2 text-[16px]'>
                      <span className='font-medium'>
                        {machine.gpuCount}x {gpuName}
                      </span>
                      <span className='text-(--muted)'>
                        · {service('compute').sku(machine.skuId)?.vramGb}GB {memoryType(gpuName)}
                      </span>
                      <span className='text-(--muted)'>· {rate(machine.hourlyCents)}/hr</span>
                    </span>
                    <span className='mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-(--muted)'>
                      <span className='flex items-center gap-1 font-mono'>
                        <Hash aria-hidden size={11} />
                        {shortId(machine.id)}
                      </span>
                      <Dot />
                      <span className='flex items-center gap-1'>
                        <CloudIcon aria-hidden className='size-3' />
                        {operatorOf(machine)}
                      </span>
                      <Dot />
                      <span className='flex items-center gap-1'>
                        <MapPinIcon aria-hidden className='size-3' />
                        {regionName(cluster)}
                      </span>
                      <Dot />
                      <span>{hours(bill?.ms ?? 0)}</span>
                      <Dot />
                      <span>{timeAgo(machine.createdAt, { style: 'long' })}</span>
                    </span>
                  </span>
                  <span className='grid shrink-0 justify-items-end gap-1.5'>
                    <span className='text-[17px] font-semibold'>{cash(bill?.cents ?? 0)}</span>
                    <span
                      className={cn(
                        'rounded-full px-3 py-0.5 text-[12px] font-medium',
                        over ? 'bg-(--raised)' : 'bg-(--accent) text-white'
                      )}
                    >
                      {over ? 'Terminated' : now_.status === 'stopped' ? 'Stopped' : 'Active'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon={<ServerIcon size={18} />} title='No deployments in this range'>
          Every instance you deploy is listed here with what it cost.
        </Empty>
      )}
    </Report>
  );
}

export function DepositHistory(): React.JSX.Element {
  const now = useNow(MINUTE);
  const [range, setRange] = useState(0);
  const [shown, setShown] = useState<Payment | null>(null);
  const list = deposits(startOf(range, now));
  const done = list.filter(
    (p) => p.status === 'paid' && p.kind !== 'refund' && p.dispute?.status !== 'reversed'
  );
  const total = done.reduce((sum, p) => sum + p.amountCents, 0);
  return (
    <Report
      title='Deposit History'
      hint='All credit deposits and top-ups for your team'
      range={range}
      onRange={setRange}
    >
      <div className='mt-6 grid gap-4 @3xl:grid-cols-3'>
        <Total
          mark='blue'
          label='Total Deposited'
          hint={RANGES.find((r) => r.value === range)?.label ?? ''}
          icon={<BanknotesIcon aria-hidden className='size-4 text-(--ink)' />}
        >
          {rate(total)}
        </Total>
        <Total
          mark='grey'
          label='Avg Deposit'
          hint={`Across ${plural(done.length, 'deposit')}`}
          icon={<ChartLine aria-hidden size={14} />}
        >
          {rate(done.length ? Math.round(total / done.length) : 0)}
        </Total>
        <Total
          mark='grey'
          label='Total Deposits'
          hint={`${done.length} completed`}
          icon={<CheckCircleIcon aria-hidden className='size-4' />}
        >
          {list.length}
        </Total>
      </div>
      {list.length ? (
        <ul className='mt-6 grid gap-2.5'>
          {list.map((p) => {
            const reversed = p.dispute?.status === 'reversed';
            const paid = p.status === 'paid' && !reversed;
            return (
              <li key={p.id}>
                <Box
                  mark={paid ? 'blue' : 'red'}
                  className='flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4'
                >
                  <IconBox className='bg-(--card)'>
                    <CreditCardIcon className='size-[18px]' />
                  </IconBox>
                  <div className='min-w-0 flex-1 basis-60'>
                    <p className='flex flex-wrap items-center gap-2.5 font-mono text-base'>
                      Credit Deposit
                      <Badge tone={paid ? 'blue' : 'red'}>
                        {paid ? (
                          <CheckCircleIcon aria-hidden className='size-4' />
                        ) : (
                          <XCircleIcon aria-hidden className='size-4' />
                        )}
                        {reversed ? 'Charged back' : p.dispute ? 'Disputed' : paid ? 'Completed' : 'Declined'}
                      </Badge>
                    </p>
                    <p className='mt-1.5 flex flex-wrap items-center gap-x-2.5 text-[11.5px] text-(--muted)'>
                      <CalendarDaysIcon aria-hidden className='size-3' />
                      {day(p.at)} · {clockTime(p.at)}
                      <Dot />
                      {sourceLabel(p)}
                      <Dot />
                      <span className='font-mono'>{p.kind === 'sla_credit' ? 'SPHERON' : 'STRIPE'}</span>
                    </p>
                    {p.dispute && (
                      <p className='mt-1 text-xs text-(--bad)'>
                        {reversed
                          ? `Your bank took this payment back. The ${rate(p.amountCents)} of credits were removed.`
                          : 'You disputed this payment at your bank. If the bank reverses it, the credits are removed.'}
                      </p>
                    )}
                    {p.message && !paid && <p className='mt-1 text-xs text-(--bad)'>{p.message}</p>}
                  </div>
                  <div className='text-right'>
                    <p className='font-mono text-xl'>{rate(p.amountCents)}</p>
                    <p className='mt-0.5 text-[11px] text-(--muted)'>
                      {(p.amountCents / 100).toLocaleString('en-US')} credits
                    </p>
                  </div>
                  {paid && p.kind !== 'sla_credit' && (
                    <Outline icon={<ReceiptText size={14} />} onClick={() => setShown(p)}>
                      Receipt
                    </Outline>
                  )}
                </Box>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className='mt-6'>
          <Empty icon={<CreditCardIcon className='size-5' />} title='No deposits in this range'>
            Payments of {team.get().name || SERVICE} appear here with their receipts.
          </Empty>
        </div>
      )}
      {shown && <ReceiptDialog payment={shown} onClose={() => setShown(null)} />}
    </Report>
  );
}
