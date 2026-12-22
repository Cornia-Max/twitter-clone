import cn from 'clsx';
import { ArrowRight, Cpu, CreditCard, HardDrive, KeyRound, LayoutTemplate } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { BarChart } from '@/ui/charts';
import { timeAgo } from '@/ui/format';
import { useAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { useIncidents } from '../shared/incidents';
import { useCredits, useMachines, useOffers, useSshKeys, useUsage } from '../../engine';
import { gpuLabel, isBusy, isUp, rate, skuName } from '../shared/labels';
import { usageOf } from '../shared/owners';
import { spendSeries, totalCents } from '../shared/spend';
import { cardsOf } from './catalogue';
import { Button, Card, CHART_COLOURS, Page } from './kit';
import { DOT, podRate } from './pod-status';
import type { LucideIcon } from 'lucide-react';

function Tile({
  icon: Icon,
  title,
  text,
  onClick
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className='group flex items-start gap-3 rounded-md border border-(--rp-line) bg-(--rp-card) p-4 text-left outline-none hover:border-(--rp-strong) focus-visible:ring-2 focus-visible:ring-violet-500'
    >
      <Icon size={18} strokeWidth={1.75} className='mt-0.5 shrink-0 text-violet-400' />
      <span className='min-w-0 flex-1'>
        <span className='block text-sm font-medium text-neutral-100'>{title}</span>
        <span className='mt-0.5 block text-[13px] text-neutral-400'>{text}</span>
      </span>
      <ArrowRight size={15} className='mt-1 shrink-0 text-neutral-600 group-hover:text-neutral-300' />
    </button>
  );
}

export function Home({ go }: { go: (to: string) => void }): React.JSX.Element {
  const account = useAccount('runpod');
  const now = useNow(MINUTE);
  const pods = useMachines('pod').filter((m) => m.provider === 'runpod');
  const { balanceCents, burnRateCents } = useCredits();
  const keys = useSshKeys();
  const { offers } = useOffers({ provider: 'runpod' });
  const { hazards, now: at } = useIncidents();
  const incidents = hazards.filter(
    (h) =>
      h.startsAt > at - 7 * DAY &&
      h.startsAt <= at &&
      h.machineIds.some((id) => pods.some((p) => p.id === id))
  );
  const to = Math.ceil(now / HOUR) * HOUR;
  const from = to - DAY;
  const usage = usageOf(useUsage({ from, to }), 'runpod');
  const spend = spendSeries(usage, { from, to, bucket: 'hour' });
  const cards = cardsOf(offers, { cloud: 'secure', minVramGb: 0, vendor: '', query: '', hideSoldOut: true });
  const running = pods.filter((p) => isUp(p.status) || isBusy(p.status));

  return (
    <Page title={`Welcome${account ? `, ${account.displayName.split(' ')[0]}` : ''}`}>
      <div className='mb-6 grid grid-cols-1 gap-3 @2xl:grid-cols-2 @5xl:grid-cols-4'>
        <Tile
          icon={Cpu}
          title='Deploy a Pod'
          text='GPUs by the second, with SSH and Jupyter'
          onClick={() => go('/deploy')}
        />
        {balanceCents <= 0 ? (
          <Tile
            icon={CreditCard}
            title='Add credits'
            text='Prepaid, from $10'
            onClick={() => go('/billing')}
          />
        ) : (
          <Tile
            icon={CreditCard}
            title='Billing'
            text={`${rate(burnRateCents)}/hr right now`}
            onClick={() => go('/billing')}
          />
        )}
        {keys.length ? (
          <Tile
            icon={LayoutTemplate}
            title='Templates'
            text='Save an image with its ports and disks'
            onClick={() => go('/templates')}
          />
        ) : (
          <Tile
            icon={KeyRound}
            title='Add an SSH key'
            text='New Pods accept every saved key'
            onClick={() => go('/settings#ssh')}
          />
        )}
        <Tile
          icon={HardDrive}
          title='Network volumes'
          text='Storage that outlives a Pod'
          onClick={() => go('/storage')}
        />
      </div>

      <div className='grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[1.2fr_1fr]'>
        <Card className='min-w-0'>
          <header className='flex items-center justify-between border-b border-(--rp-line) px-4 py-3'>
            <h2 className='text-sm font-medium text-neutral-100'>Pods</h2>
            <button
              type='button'
              className='text-[13px] text-violet-300 hover:underline'
              onClick={() => go('/pods')}
            >
              View all
            </button>
          </header>
          {pods.length ? (
            <ul className='divide-y divide-(--rp-line)'>
              {[...running, ...pods.filter((p) => !running.includes(p))].slice(0, 5).map((p) => (
                <li key={p.id}>
                  <button
                    type='button'
                    onClick={() => go(`/pods/${p.id}`)}
                    className='flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm outline-none hover:bg-(--rp-hover) focus-visible:bg-(--rp-hover)'
                  >
                    <span className={cn('size-2 shrink-0 rounded-full', DOT[p.status])} />
                    <span className='min-w-0 flex-1 truncate text-neutral-100'>{p.name}</span>
                    <span className='hidden text-[13px] text-neutral-400 @lg:inline'>{gpuLabel(p)}</span>
                    <span className='text-[13px] text-neutral-300 tabular-nums'>{rate(podRate(p))}/hr</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className='grid grid-cols-1 justify-items-center gap-3 px-4 py-10 text-sm text-neutral-400'>
              You have no Pods yet.
              <Button onClick={() => go('/deploy')}>Deploy a Pod</Button>
            </div>
          )}
        </Card>

        <Card className={cn('min-w-0 p-4', CHART_COLOURS)}>
          <h2 className='text-sm font-medium text-neutral-100'>Spend, last 24 hours</h2>
          <p className='mb-2 text-xl font-medium text-neutral-50 tabular-nums'>
            {usd(Math.round(totalCents(usage)))}
          </p>
          <BarChart
            label='Spend per hour'
            height={150}
            stacked
            legend={false}
            xType='time'
            series={spend.map((s) => ({
              name: s.kind,
              points: s.points.map((p) => ({ x: p.x, y: p.y / 100 }))
            }))}
            formatY={(y) => `$${y >= 10 ? y.toFixed(0) : y.toFixed(2)}`}
            empty={
              <p className='grid h-full place-items-center text-sm text-neutral-500'>Nothing used yet.</p>
            }
          />
        </Card>

        <Card className='min-w-0'>
          <header className='flex items-center justify-between border-b border-(--rp-line) px-4 py-3'>
            <h2 className='text-sm font-medium text-neutral-100'>GPUs in Secure Cloud</h2>
            <button
              type='button'
              className='text-[13px] text-violet-300 hover:underline'
              onClick={() => go('/deploy')}
            >
              See all
            </button>
          </header>
          <ul className='divide-y divide-(--rp-line) text-sm'>
            {cards.slice(0, 7).map((c) => (
              <li key={c.skuId}>
                <button
                  type='button'
                  onClick={() => go(`/deploy?gpu=${c.skuId}`)}
                  className='flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-(--rp-hover) focus-visible:bg-(--rp-hover)'
                >
                  <span className='min-w-0 flex-1 truncate text-neutral-100'>{skuName(c.skuId)}</span>
                  <span className='text-[13px] text-neutral-500'>{c.vramGb} GB</span>
                  <span className='w-16 text-[13px] text-neutral-400'>{c.stock}</span>
                  <span className='w-20 text-right text-[13px] tabular-nums'>{rate(c.fromCents)}/hr</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className='min-w-0'>
          <header className='flex items-center justify-between border-b border-(--rp-line) px-4 py-3'>
            <h2 className='text-sm font-medium text-neutral-100'>Incidents on your Pods, last 7 days</h2>
            <button
              type='button'
              className='text-[13px] text-violet-300 hover:underline'
              onClick={() => openUrl('https://uptime.runpod.io/')}
            >
              Status page
            </button>
          </header>
          {incidents.length ? (
            <ul className='divide-y divide-(--rp-line) text-[13px]'>
              {incidents.slice(0, 6).map((h) => (
                <li key={h.id} className='px-4 py-2.5'>
                  <span className='flex justify-between gap-3'>
                    <span className='text-neutral-100'>{h.title}</span>
                    <span className='shrink-0 text-neutral-500'>{timeAgo(h.startsAt)}</span>
                  </span>
                  <span className='line-clamp-2 text-neutral-400'>{h.updates?.at(-1)?.text ?? h.detail}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className='px-4 py-8 text-center text-sm text-neutral-500'>None.</p>
          )}
        </Card>
      </div>
    </Page>
  );
}
