import { useState } from 'react';
import cn from 'clsx';
import { Check as Tick, Copy, ExternalLink, MapPin } from 'lucide-react';
import { toast } from '@/os/api';
import { MapView } from '@/ui/map';
import { getPlayer } from '@/world/player';
import { useAccount } from '@/world/accounts';
import { localText } from '../../shared/zone';
import { addressLines } from '../engine/cart';
import { deliveryPhoto } from '../engine/doorstep';
import { orderPath } from '../engine/messages';
import { cancelParcel, canCancel, changeOrder, orderById, settleLost } from '../engine/orders';
import { productById } from '../engine/products';
import { parcelStatus } from '../engine/shipping';
import { amazon } from '../engine/state';
import { startChat } from '../engine/support';
import css from './amazon.module.css';
import { Button, Go, Note, Page, Picture, Rule, TextButton } from './kit';
import { headline } from './status';
import { useShop, useMinute } from './shop';
import type { ParcelStatus } from '../engine/shipping';
import type { Parcel } from '../engine/types';

const STEPS = [
  ['ordered', 'Ordered'],
  ['shipped', 'Shipped'],
  ['out', 'Out for delivery'],
  ['delivered', 'Delivered']
] as const;

export function Steps({ status }: { status: ParcelStatus }): React.JSX.Element {
  const at = STEPS.findIndex(([stage]) => stage === (status.stage === 'lost' ? 'shipped' : status.stage));
  return (
    <ol className='flex' aria-label='Progress'>
      {STEPS.map(([stage, label], i) => (
        <li
          key={stage}
          aria-current={i === at ? 'step' : undefined}
          className='relative flex flex-1 flex-col items-center gap-1.5'
        >
          {i > 0 && (
            <span
              className={cn(
                'absolute top-[9px] right-1/2 h-1 w-full',
                i <= at ? 'bg-[#067d62]' : 'bg-[#d5d9d9]'
              )}
            />
          )}
          <span
            className={cn(
              'relative z-10 grid size-[22px] place-items-center rounded-full',
              i <= at ? 'bg-[#067d62] text-white' : 'border-4 border-[#d5d9d9] bg-white'
            )}
          >
            {i <= at && <Tick size={14} strokeWidth={3.2} />}
          </span>
          <span
            className={cn(
              'px-1 text-center text-[12px] leading-4',
              i === at ? 'font-bold' : 'text-[#565959]'
            )}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function History({ status, parcel }: { status: ParcelStatus; parcel: Parcel }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { history } = status;
  const days = new Map<string, typeof history>();
  for (const event of open ? history : history.slice(0, 2)) {
    const day = localText(event.at, { weekday: 'long', month: 'long', day: 'numeric' });
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <div>
      {[...days].map(([day, events]) => (
        <div key={day} className='mb-3'>
          <b className='text-[15px]'>{day}</b>
          {events.map((event) => (
            <p key={`${event.at}${event.text}`} className='mt-1.5 grid grid-cols-[74px_minmax(0,1fr)] gap-2'>
              <span className='text-[#565959]'>
                {localText(event.at, { hour: 'numeric', minute: '2-digit' })}
              </span>
              <span className={cn(event.delay && 'text-[#c45500]')}>
                {event.text}
                {event.place && <span className='block text-[13px] text-[#565959]'>{event.place}</span>}
              </span>
            </p>
          ))}
        </div>
      ))}
      {history.length > 2 && (
        <TextButton onClick={() => setOpen(!open)}>{open ? 'See less' : 'See all updates'}</TextButton>
      )}
      <p className='mt-3 flex items-center gap-1.5 text-[13px] text-[#565959]'>
        {parcel.carrier} tracking ID: {parcel.tracking}
        <button
          type='button'
          aria-label='Copy tracking ID'
          onClick={() =>
            void navigator.clipboard.writeText(parcel.tracking).then(
              () => toast('Tracking ID copied'),
              () => toast('Could not copy')
            )
          }
        >
          <Copy size={14} />
        </button>
      </p>
    </div>
  );
}

function Instructions({ orderId, text }: { orderId: string; text: string }): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <div>
        {text && <p className='mb-1 text-[13px] text-[#565959]'>“{text}”</p>}
        <TextButton onClick={() => setDraft(text)}>Update delivery instructions</TextButton>
      </div>
    );
  return (
    <form
      className='space-y-2'
      onSubmit={(event) => {
        event.preventDefault();
        changeOrder(orderId, (order) => void (order.address.instructions = draft.trim().slice(0, 250)));
        setDraft(null);
      }}
    >
      <textarea
        aria-label='Delivery instructions'
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder='Do we need additional instructions to deliver to this address?'
        className='w-full rounded border border-[#888c8c] p-2 outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
      />
      <Button type='submit' small>
        Save instructions
      </Button>
    </form>
  );
}

export function Tracking({ orderId, parcelId }: { orderId: string; parcelId: string }): React.JSX.Element {
  const { wide, go } = useShop();
  const me = useAccount('amazon');
  const now = useMinute();
  const photos = amazon.use((s) => s.deliveryPhotos);
  const order = amazon.use(() => orderById(orderId));
  const parcel = order?.parcels.find(({ id }) => id === parcelId);
  const [problem, setProblem] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  if (!order || !parcel || order.accountId !== me?.id)
    return (
      <Page>
        <p className='mb-3'>We can’t find this package in your account.</p>
        <Go to='/orders'>See all orders</Go>
      </Page>
    );
  const status = parcelStatus(parcel, now);
  const home = getPlayer()?.home;
  const delivered = status.stage === 'delivered';
  const place = home && order.address.city === home.city ? { lat: home.lat, lon: home.lon } : null;
  const showMap = !!place && (status.stage === 'out' || (delivered && !photos));
  const reason = [...parcel.delays].reverse().find(({ at }) => at <= now)?.reason;
  const title = headline(parcel, status, now);

  const top =
    delivered && photos ? (
      <img
        src={deliveryPhoto(order, parcel)}
        alt='Where the package was left'
        className='h-full w-full object-cover'
      />
    ) : showMap && place ? (
      <MapView
        center={place}
        zoom={14}
        interactive={false}
        theme='light'
        markers={[{ id: 'home', ...place, look: 'pin' }]}
        label='Where the package goes'
        className='h-full w-full'
      />
    ) : null;

  const card = (
    <div className='space-y-4 rounded-xl bg-white p-4 shadow-[0_1px_8px_rgba(15,17,17,.16)] @3xl:p-5'>
      <div className='flex items-start justify-between gap-3'>
        <div>
          <p
            className={cn(
              css.display,
              'text-[22px] leading-7',
              status.late && !delivered && 'text-[#c45500]'
            )}
          >
            {title}
          </p>
          {status.late && !delivered && status.stage !== 'lost' && (
            <p className='text-[#565959]'>{reason ? `${reason}. ` : ''}We’re sorry your package is late.</p>
          )}
          {delivered && (
            <p className='text-[#565959]'>
              {status.history[0].text},{' '}
              {localText(status.deliveredAt ?? now, { hour: 'numeric', minute: '2-digit' })}
            </p>
          )}
        </div>
        <Go to='/orders' className='shrink-0 text-[13px]'>
          See all orders
        </Go>
      </div>
      {status.stage !== 'canceled' && <Steps status={status} />}
      {status.stage === 'lost' && parcel.lines.some((i) => order.lines[i].gone < order.lines[i].quantity) && (
        <Note tone='warn' title='Your package may be lost'>
          <p>There has been no update since it left the carrier. We can send it again or refund it now.</p>
          <span className='mt-2 flex flex-wrap gap-2'>
            <Button small onClick={() => settleLost(orderId, parcelId, 'replacement') && go('/orders')}>
              Send a replacement
            </Button>
            <Button
              small
              tone='white'
              onClick={() => settleLost(orderId, parcelId, 'refund') && go(orderPath(order))}
            >
              Get a refund
            </Button>
          </span>
        </Note>
      )}
      {!delivered && status.stage !== 'canceled' && status.stage !== 'lost' && (
        <Instructions orderId={orderId} text={order.address.instructions ?? ''} />
      )}
      {delivered && (
        <div className='flex flex-wrap gap-2'>
          <Button
            small
            tone='white'
            onClick={() => {
              startChat(orderId);
              go('/chat');
            }}
          >
            Problem with this delivery
          </Button>
          <Button small tone='white' onClick={() => go(`/return/${orderId}`)}>
            Return or replace items
          </Button>
        </div>
      )}
      <Rule />
      <History status={status} parcel={parcel} />
    </div>
  );

  const items = (
    <div className='space-y-4'>
      <section className='rounded-xl border border-[#d5d9d9] bg-white p-4'>
        <h2 className='mb-2 text-[16px] font-bold'>In this package</h2>
        {parcel.lines.map((i) => {
          const line = order.lines[i];
          const product = productById(line.productId);
          return (
            <Go key={i} to={`/dp/${line.productId}`} plain className='flex items-center gap-3 py-1.5'>
              {product && <Picture product={product} className='size-14 shrink-0' />}
              <span className='line-clamp-2 min-w-0 flex-1 text-[13px] leading-[18px]'>
                {line.quantity > 1 && <b>{line.quantity} x </b>}
                {line.title}
              </span>
            </Go>
          );
        })}
        {canCancel(parcel, now) && !parcel.canceledAt && (
          <div className='mt-3 border-t border-[#e7e9e9] pt-3'>
            {sure ? (
              <span className='flex flex-wrap items-center gap-2'>
                Cancel these items?
                <Button
                  small
                  onClick={() => {
                    const result = cancelParcel(orderId, parcelId);
                    if (!result.ok) setProblem(result.message);
                    setSure(false);
                  }}
                >
                  Yes, cancel
                </Button>
                <Button small tone='white' onClick={() => setSure(false)}>
                  Keep order
                </Button>
              </span>
            ) : (
              <TextButton onClick={() => setSure(true)}>Cancel order</TextButton>
            )}
          </div>
        )}
        {problem && <p className='mt-2 text-[13px] text-[#c40000]'>{problem}</p>}
      </section>
      <section className='rounded-xl border border-[#d5d9d9] bg-white p-4'>
        <h2 className='mb-1 flex items-center gap-1.5 text-[16px] font-bold'>
          <MapPin size={16} /> Shipping address
        </h2>
        <p>{order.address.name}</p>
        {addressLines(order.address).map((line) => (
          <p key={line}>{line}</p>
        ))}
        <Go to={orderPath(order)} className='mt-2 flex items-center gap-1 text-[13px]'>
          View order details <ExternalLink size={13} />
        </Go>
      </section>
    </div>
  );

  if (wide)
    return (
      <div className='mx-auto grid max-w-[1100px] grid-cols-[minmax(0,1fr)_320px] gap-5 p-5'>
        <div className='space-y-4'>
          {top && <div className='h-[300px] overflow-hidden rounded-xl'>{top}</div>}
          {card}
        </div>
        {items}
      </div>
    );
  return (
    <div className='bg-[#f0f2f2] pb-6'>
      {top && <div className='h-[300px] w-full overflow-hidden'>{top}</div>}
      <div className={cn('relative space-y-4 px-3', top ? '-mt-6' : 'pt-3')}>
        {card}
        {items}
      </div>
    </div>
  );
}
