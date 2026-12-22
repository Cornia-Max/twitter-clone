import cn from 'clsx';
import { ArrowRight } from 'lucide-react';
import { MINUTE } from '@/kernel/clock';
import { productById } from '../engine/products';
import { parcelStatus } from '../engine/shipping';
import { amazon } from '../engine/state';
import { trackPath } from '../engine/messages';
import css from './amazon.module.css';
import { Go, Picture, Title } from './kit';
import { headline } from './status';
import { useMe, useMinute } from './shop';
import type { StoredOrder } from '../engine/orders';
import type { Parcel } from '../engine/types';

/** Parcels on their way and those that came in the last days, the next one first. */
export function useParcels(days = 5): { order: StoredOrder; parcel: Parcel }[] {
  const me = useMe();
  const now = useMinute();
  const orders = amazon.use((s) => s.orders);
  return orders
    .filter(({ accountId }) => accountId === me?.id)
    .flatMap((order) => order.parcels.map((parcel) => ({ order, parcel })))
    .filter(({ parcel }) => !parcel.canceledAt && (parcel.deliveredAt ?? now) > now - days * 24 * 60 * MINUTE)
    .sort(
      (a, b) =>
        Number(!!a.parcel.deliveredAt) - Number(!!b.parcel.deliveredAt) ||
        a.parcel.promise[1] - b.parcel.promise[1]
    );
}

export function ParcelPictures({
  order,
  parcel,
  size = 58
}: {
  order: StoredOrder;
  parcel: Parcel;
  size?: number;
}): React.JSX.Element {
  return (
    <span className='flex gap-2'>
      {parcel.lines.slice(0, 2).map((i) => {
        const product = productById(order.lines[i].productId);
        return product ? (
          <span key={i} style={{ width: size, height: size }} className='grid'>
            <Picture product={product} bare className='size-full' />
          </span>
        ) : null;
      })}
      {parcel.lines.length > 2 && (
        <span className='self-center text-[13px] text-[#565959]'>+{parcel.lines.length - 2}</span>
      )}
    </span>
  );
}

export function ArrivingCards({ title = 'Your Orders' }: { title?: string }): React.JSX.Element | null {
  const now = useMinute();
  const parcels = useParcels();
  if (!parcels.length) return null;
  return (
    <section className='mb-4'>
      <Go to='/orders' plain className='flex items-center justify-between px-4 pb-2 @3xl:px-5'>
        <Title>{title}</Title>
        <ArrowRight size={22} />
      </Go>
      <div className={cn('flex gap-2.5 overflow-x-auto px-4 @3xl:px-5', css.row)}>
        {parcels.slice(0, 10).map(({ order, parcel }) => (
          <Go
            key={parcel.id}
            to={trackPath(order, parcel)}
            plain
            className='flex h-[150px] w-[168px] shrink-0 flex-col justify-between rounded-lg border border-[#d5d9d9] bg-white p-3'
          >
            <span className='line-clamp-2 text-[15px] leading-5'>
              {headline(parcel, parcelStatus(parcel, now), now)}
            </span>
            <ParcelPictures order={order} parcel={parcel} />
          </Go>
        ))}
      </div>
    </section>
  );
}
