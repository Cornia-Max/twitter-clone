import cn from 'clsx';
import { CheckCircleIcon as Good, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { ClockIcon, FireIcon } from '@heroicons/react/24/solid';
import { History } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { SERVICE } from '../../engine/account';
import { usageSince } from '../../engine/billing';
import { useBalance, useInstances } from '../hooks';
import { ServerIcon } from '../kit/icons';
import { Caps, Panel, Square } from '../kit/panel';
import { cash, moment, rate, span } from '../labels';
import type { ReactNode } from 'react';

const Stat = ({
  label,
  icon,
  hint,
  children
}: {
  label: string;
  icon: ReactNode;
  hint: string;
  children: ReactNode;
}): React.JSX.Element => (
  <Panel pattern='dots' className='min-h-[134px] p-[17px]'>
    <div className='flex items-start justify-between'>
      <Caps className='mt-1.5'>{label}</Caps>
      <span
        aria-hidden
        className='grid size-7 shrink-0 place-items-center border border-(--hair) bg-(--card) text-(--muted)'
      >
        {icon}
      </span>
    </div>
    <p className='mt-3.5 truncate font-mono text-[24px] leading-9 tabular-nums @3xl:text-[29px]'>
      {children}
    </p>
    <p className='mt-0.5 truncate text-[11px] text-(--muted)' title={hint}>
      {hint}
    </p>
  </Panel>
);

export function Overview(): React.JSX.Element {
  const now = useNow(SECOND);
  const { balanceCents, burnCents, runsOutAt } = useBalance();
  const running = useInstances().filter((m) => m.status === 'running' || m.status === 'degraded').length;
  const { gpuCents, volumeCents } = usageSince(0);
  const [dollars, cents] = cash(Math.abs(balanceCents)).slice(1).split('.');
  const left = runsOutAt === null ? null : runsOutAt - now;
  const low = balanceCents <= 0 || (left !== null && left < 12 * 3600 * SECOND);
  return (
    <div className='mt-4 grid gap-4 @4xl:grid-cols-[minmax(0,722fr)_minmax(0,476fr)]'>
      <Panel tone='balance' fill='balance' cut={17} className='min-h-[284px] p-6 @2xl:p-[34px]'>
        <div className='flex items-center justify-between gap-3'>
          <span className='flex items-center gap-2'>
            <Square className='size-2' />
            <Caps className='text-[11px]'>Available Balance</Caps>
          </span>
          <Caps className='text-(--ink)'>
            USD <span className='text-(--faint)'>·</span> Live
          </Caps>
        </div>
        <p className='mt-1.5 pl-4 text-[14px]'>Credits ready to spend on GPU deployments</p>
        <p
          aria-label={`Balance ${cash(balanceCents)}`}
          className='mt-6 flex items-baseline font-mono leading-none tabular-nums @2xl:mt-7'
        >
          <span className='mr-1.5 text-3xl @2xl:text-[36px]'>{balanceCents < 0 ? '-$' : '$'}</span>
          <span
            className={dollars.length > 5 ? 'text-[56px] @2xl:text-[76px]' : 'text-[72px] @2xl:text-[95px]'}
          >
            {dollars}
          </span>
          <span className='text-3xl text-(--muted) @2xl:text-[36px]'>.{cents}</span>
        </p>
        <p
          className={`mt-7 inline-flex h-[30px] items-center gap-2 border px-3 text-[12px] font-medium ${low ? 'border-[#f0883e]/50 text-(--warn)' : 'border-(--hair)'}`}
        >
          {low ? (
            <ExclamationTriangleIcon aria-hidden className='size-[15px]' />
          ) : (
            <Good aria-hidden className='size-[15px]' />
          )}
          {balanceCents < 0
            ? 'Balance below zero'
            : low && left !== null
              ? `Runs out in ${span(left)}`
              : low
                ? gpuCents + volumeCents > 0
                  ? 'Out of credits'
                  : 'No credits yet'
                : 'Account in good standing'}
        </p>
      </Panel>
      <div className='grid grid-cols-2 gap-4'>
        <Stat label='Total Spent' hint='All time usage' icon={<History size={14} />}>
          {cash(gpuCents + volumeCents)}
        </Stat>
        <Stat label='Active' hint='Instances running' icon={<ServerIcon size={13} />}>
          {running}
        </Stat>
        <Stat label='Burn Rate' hint='Current hourly cost' icon={<FireIcon className='size-3.5' />}>
          <span className={cn(burnCents > 0 && burnCents < 10 && 'text-xl')}>{rate(burnCents)}</span>
          <span className='text-sm text-(--muted)'> /hr</span>
        </Stat>
        <Stat
          label='Est. Runtime'
          hint={runsOutAt === null ? 'No active spending' : `Until ${moment(runsOutAt)}`}
          icon={<ClockIcon className='size-3.5' />}
        >
          {left === null ? 'N/A' : span(left)}
        </Stat>
      </div>
      <Held />
    </div>
  );
}

/** GPUs a partner keeps for the player, at the price the two agreed on. */
function Held(): React.JSX.Element | null {
  useNow(SECOND);
  const cloud = service('cloud');
  const held = cloud.reservations().filter((r) => r.provider === SERVICE && r.status !== 'ended');
  if (!held.length) return null;
  return (
    <Panel className='p-5 @4xl:col-span-2'>
      <Caps>Reserved for you</Caps>
      <ul className='mt-2 divide-y divide-(--hair)'>
        {held.map((r) => (
          <li key={r.id} className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5'>
            <span className='font-mono text-[15px]'>
              {r.gpuCount.toLocaleString('en-US')}x {service('compute').sku(r.skuId)?.name ?? r.skuId}
            </span>
            <span className='font-mono text-[13px]'>
              {r.hourlyCents === undefined
                ? `${cash(r.monthlyCents)} / month`
                : r.hourlyCents
                  ? `${rate(r.hourlyCents)}/hr per GPU`
                  : 'Free of charge'}
            </span>
            <span className='w-full text-[12px] text-(--muted)'>
              {r.fromName ? `Agreed with ${r.fromName}, until ` : 'Until '}
              {moment(r.endsAt)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
