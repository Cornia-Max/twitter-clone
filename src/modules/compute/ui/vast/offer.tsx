import { useState } from 'react';
import cn from 'clsx';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cloud, mustSku } from '../../engine';
import { diskRates, rate, skuName } from '../shared/labels';
import { VastMark } from './brand';
import { Button } from './kit';
import { placeOf, stayText, tflopsOf } from './market';
import type { CloudOffer } from '@/contracts/compute';

const Small = ({ className, ...props }: React.ComponentProps<'p'>): React.JSX.Element => (
  <p className={cn('truncate text-[10px] leading-[14px] font-semibold', className)} {...props} />
);

/** What an hour, a day and a month cost with the disk that is set. */
function Breakdown({ gpu, diskGb }: { gpu: number; diskGb: number }): React.JSX.Element {
  const disk = diskRates({ diskGb: 0, containerDiskGb: diskGb }).running;
  const row = (name: string, cents: number, strong?: boolean): React.JSX.Element => (
    <tr className={cn(strong && 'border-t border-neutral-200 font-semibold')}>
      <th scope='row' className='py-1 pr-3 text-left font-[inherit]'>
        {name}
      </th>
      {[1, 24, 720].map((hours) => (
        <td key={hours} className='py-1 pl-3 text-right tabular-nums'>
          {rate(cents * hours)}
        </td>
      ))}
    </tr>
  );
  return (
    <table className='text-[11px] text-neutral-800'>
      <caption className='pb-1 text-left text-xs font-semibold'>Price Breakdown</caption>
      <thead className='text-neutral-500'>
        <tr>
          <td />
          <th className='pl-3 text-right font-normal'>/hr</th>
          <th className='pl-3 text-right font-normal'>/day</th>
          <th className='pl-3 text-right font-normal'>/mo</th>
        </tr>
      </thead>
      <tbody>
        {row('GPU', gpu)}
        {row(`${diskGb} GB Disk`, disk)}
        {row('Total Cost', gpu + disk, true)}
      </tbody>
    </table>
  );
}

/** One machine of the market. The real page keeps the row 800 wide; on a phone the same cells wrap. */
export function OfferRow({
  offer,
  diskGb,
  now,
  busy,
  onRent
}: {
  offer: CloudOffer;
  diskGb: number;
  now: number;
  busy: boolean;
  onRent: (bidCents?: number) => void;
}): React.JSX.Element | null {
  const [bid, setBid] = useState((Math.ceil(offer.hourlyCents) / 100).toFixed(2));
  const [priced, setPriced] = useState(false);
  const sku = mustSku(offer.skuId);
  const { host } = offer;
  if (!host) return null;
  const { machine: box } = host;
  const place = box.place || placeOf(offer.regionId);
  const price = cloud.priceOf(offer);
  const dollars = price / 100;
  return (
    <li className='grid grid-cols-2 gap-x-4 gap-y-3 bg-white p-3 text-[13px] leading-[18px] shadow-[0_1px_3px_rgb(0_0_0/0.12),0_1px_2px_rgb(0_0_0/0.24)] @min-[800px]/list:h-[100px] @min-[800px]/list:w-[800px] @min-[800px]/list:grid-cols-[62px_178px_131px_121px_78px_63px_100px] @min-[800px]/list:gap-x-2 @min-[800px]/list:py-1.5 @min-[800px]/list:pr-3 @min-[800px]/list:pl-2.5'>
      <div className='hidden content-between justify-items-center text-center @min-[800px]/list:grid'>
        <span className='text-[10px] leading-3 whitespace-nowrap'>m:{box.id}</span>
        <span className='grid justify-items-center text-[10px] leading-4'>
          <span className='grid size-9 place-items-center rounded-md bg-black text-white'>
            <VastMark size={22} />
          </span>
          vast.ai
        </span>
        <span className='text-[7px] leading-2 whitespace-nowrap'>Type #{host.id}</span>
      </div>

      <div className='min-w-0'>
        <p className='flex items-center justify-between gap-2 text-[11px] leading-4 font-medium whitespace-nowrap'>
          {box.datacenter ? (
            <span className='rounded-full bg-[#56a5eb] px-1.5 text-[10px] font-bold text-white'>
              datacenter:{box.hostId}
            </span>
          ) : (
            <span className='text-[10px]'>host:{box.hostId}</span>
          )}
          <span className='truncate'>{place}</span>
        </p>
        <p className='truncate text-2xl leading-8 text-neutral-900' title={skuName(offer.skuId)}>
          {offer.gpuCount}x {sku.name}
        </p>
        <div className='flex justify-between gap-2 whitespace-nowrap'>
          <div>
            <p className='text-lg leading-5 font-medium tabular-nums'>
              {tflopsOf(offer, box).toFixed(1)} <span className='text-[10px] font-normal'>TFLOPS</span>
            </p>
            <Small className='font-medium'>Max CUDA: {box.cuda}</Small>
          </div>
          <div>
            <p className='text-[11.5px] leading-5 font-bold'>
              {sku.vramGb} GB <span className='text-[10px] font-normal'>VRAM</span>
            </p>
            <Small>{(box.gpuBandwidth ?? sku.memBwGBs).toFixed(1)} GB/s</Small>
          </div>
        </div>
      </div>

      <div className='order-2 min-w-0 self-center @min-[800px]/list:order-none @min-[800px]/list:pt-3'>
        <p className='truncate'>{box.board || 'Motherboard unknown'}</p>
        <Small className='flex gap-3'>
          <span>
            PCIE {box.pcie.generation.toFixed(1)},{box.pcie.lanes}x
          </span>
          <span>{box.pcie.gbs.toFixed(1)} GB/s</span>
        </Small>
        <p className='truncate pt-1' title={box.cpu}>
          {box.cpu || 'CPU unknown'}
        </p>
        <Small className='flex gap-3'>
          <span>
            {offer.vcpus.toFixed(1)}/{box.cpuThreads} CPU
          </span>
          <span>
            {offer.ramGb}/{Math.max(box.ramGb, offer.ramGb)} GB
          </span>
        </Small>
      </div>

      <div className='order-2 min-w-0 self-center @min-[800px]/list:order-none @min-[800px]/list:pt-3'>
        <Small className='flex items-center text-[11px]!'>
          <ArrowUp size={12} className='shrink-0' strokeWidth={2.6} /> {host.inetUpMbps} Mbps
        </Small>
        <Small className='flex items-center text-[11px]!'>
          <ArrowDown size={12} className='shrink-0' strokeWidth={2.6} /> {host.inetDownMbps} Mbps
          <span className='pl-2.5'>{box.ports} ports</span>
        </Small>
        <p className='truncate pt-1.5' title={box.disk.name}>
          {box.disk.name || 'disk'}
        </p>
        <Small className='flex gap-3'>
          <span>{box.disk.mbs} MB/s</span>
          <span>{box.disk.freeGb.toFixed(1)} GB</span>
        </Small>
      </div>

      <div className='order-3 col-span-2 whitespace-nowrap empty:hidden @min-[800px]/list:col-span-1 @min-[800px]/list:self-end @min-[800px]/list:empty:block @min-[800px]/list:order-none @min-[800px]/list:pb-1'>
        {box.dlperf && (
          <>
            <p className='text-base leading-5 font-bold tabular-nums'>
              {box.dlperf.toFixed(1)} <span className='text-[10px] font-medium text-[#6494cb]'>DLPerf</span>
            </p>
            <Small className='font-medium'>{(box.dlperf / dollars).toFixed(1)} DLP/$/hr</Small>
          </>
        )}
      </div>

      <div className='order-3 col-span-2 flex flex-wrap items-baseline gap-x-5 text-[11px] leading-[14px] @min-[800px]/list:order-none @min-[800px]/list:col-span-1 @min-[800px]/list:block @min-[800px]/list:pt-0.5'>
        <p className={cn('font-bold', !host.verified && 'text-[#b3590b]')}>
          {host.verified ? 'verified' : 'unverified'}
        </p>
        {[
          ['Max Duration', stayText(host.listedUntil - now)],
          ['Reliability', `${(offer.reliability * 100).toFixed(2)}%`]
        ].map(([name, value]) => (
          <div
            key={name}
            className='flex items-baseline gap-1.5 @min-[800px]/list:block @min-[800px]/list:pt-1'
          >
            <Small className='font-bold'>{name}</Small>
            <p>{value}</p>
          </div>
        ))}
      </div>

      <div className='order-1 grid content-between justify-items-end gap-1.5 text-right @min-[800px]/list:order-none @min-[800px]/list:justify-items-stretch @min-[800px]/list:py-1.5 @min-[800px]/list:text-center'>
        {offer.tier === 'spot' ? (
          <label className='text-sm font-medium whitespace-nowrap tabular-nums'>
            ${' '}
            <input
              name='bid'
              inputMode='decimal'
              aria-label='Bid price per hour'
              value={bid}
              onChange={(e) => setBid(e.target.value)}
              className='mr-1 h-7 w-14 rounded-[2px] border border-neutral-300 bg-white px-1.5 text-right focus:outline-2 focus:outline-[#2f5bff]'
            />
            /hr
            <span className='block text-[10px] font-normal text-neutral-500'>
              min. bid {rate(offer.hourlyCents)}
            </span>
          </label>
        ) : (
          <div
            className='relative'
            onPointerEnter={(e) => e.pointerType === 'mouse' && setPriced(true)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setPriced(false)}
          >
            <button
              type='button'
              aria-expanded={priced}
              aria-label={`${rate(price)} per hour, price breakdown`}
              onClick={() => setPriced(!priced)}
              onBlur={() => setPriced(false)}
              className='text-sm leading-5 font-semibold tabular-nums outline-offset-2'
            >
              {rate(price)}/hr
              <span className='block text-[10px] leading-3 font-normal text-neutral-500'>
                {price < offer.hourlyCents ? 'your agreed price, plus disk' : 'plus disk'}
              </span>
            </button>
            {priced && (
              <div className='absolute top-full right-0 z-20 mt-1 rounded-md border border-neutral-200 bg-white p-3 shadow-lg'>
                <Breakdown gpu={price} diskGb={diskGb} />
              </div>
            )}
          </div>
        )}
        <Button
          tone='rent'
          className='h-[27px]! rounded-[2px]! text-xs! font-medium! tracking-wide'
          busy={busy}
          onClick={() => onRent(offer.tier === 'spot' ? Math.round(Number(bid) * 100) : undefined)}
        >
          RENT
        </Button>
      </div>
    </li>
  );
}
