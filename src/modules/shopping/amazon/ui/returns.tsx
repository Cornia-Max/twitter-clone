import { useState } from 'react';
import cn from 'clsx';
import { PackageOpen } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { localText } from '../../shared/zone';
import { orderPath } from '../engine/messages';
import { orderById } from '../engine/orders';
import { stockOf } from '../engine/pricing';
import { productById } from '../engine/products';
import { leftOf, RETURN_REASONS, returnQuote, returnState, startReturn } from '../engine/returns';
import { collection } from '../engine/shipping';
import { amazon } from '../engine/state';
import { Button, Go, Note, Page, PageTitle, Picture, plain, Rule, Select } from './kit';
import { NoOrder } from './orders';
import { useShop } from './shop';
import type { ReturnCase } from '../engine/types';

export function Returns({ id }: { id: string }): React.JSX.Element {
  const { params, go } = useShop();
  const me = useAccount('amazon');
  const order = amazon.use(() => orderById(id));
  const open = (order?.lines ?? []).map((_, i) => i).filter((i) => order && returnState(order, i).open);
  const asked = Number(params.get('i') ?? Number.NaN);
  const [index, setIndex] = useState(open.includes(asked) ? asked : (open[0] ?? 0));
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [want, setWant] = useState<ReturnCase['want']>('refund');
  const [step, setStep] = useState<1 | 2>(1);
  const [done, setDone] = useState<ReturnCase | null>(null);
  if (!order || order.accountId !== me?.id) return <NoOrder />;
  const way = collection(order.address.countryCode);

  if (done)
    return (
      <Page width='max-w-[720px]'>
        <Note tone='good' title='Your return is set up'>
          <p>
            {way.by} picks it up on{' '}
            {localText(done.pickupAt, { weekday: 'long', month: 'long', day: 'numeric' })}. {way.todo}
          </p>
          <p className='mt-1'>
            {done.want === 'replacement'
              ? 'Your replacement has been ordered. You find it in your orders.'
              : `${plain(done.refundCents)} goes to ${done.want === 'gift_balance' ? 'your gift card balance' : order.paidWith} after we have received it.`}
          </p>
        </Note>
        <Button className='mt-4' onClick={() => go(orderPath(order))}>
          View return status
        </Button>
      </Page>
    );
  if (!open.length)
    return (
      <Page width='max-w-[720px]'>
        <PageTitle>Return items</PageTitle>
        <p className='my-3'>
          Nothing in this order can be returned. Items can be sent back for 30 days after they arrive.
        </p>
        <Go to={orderPath(order)}>View order details</Go>
      </Page>
    );

  const line = order.lines[index];
  const product = productById(line.productId);
  const count = Math.min(quantity, leftOf(line));
  const plan = {
    line: index,
    quantity: count,
    reason,
    want,
    ...(comment.trim() && { comment: comment.trim().slice(0, 400) })
  };
  const { refundCents, feeCents } = returnQuote(order, plan);
  const replaceable = !!product && stockOf(product).left >= count;
  const wants: [ReturnCase['want'], string, string][] = [
    ['refund', `Refund to ${order.paidWith}`, `${plain(refundCents)} when we have received it`],
    [
      'gift_balance',
      'Refund to your Amazon Gift Card balance',
      `${plain(refundCents)} when we have received it`
    ],
    ...(replaceable
      ? ([['replacement', 'Replacement', 'The same item again, at no cost']] as [
          ReturnCase['want'],
          string,
          string
        ][])
      : [])
  ];
  return (
    <Page width='max-w-[820px]'>
      <PageTitle className='mb-3'>
        {step === 1 ? 'Choose items to return' : 'How can we make it right?'}
      </PageTitle>
      {step === 1 ? (
        <div className='space-y-4'>
          {open.map((i) => {
            const item = order.lines[i];
            const thing = productById(item.productId);
            return (
              <label
                key={i}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-lg border p-3',
                  i === index ? 'border-[#fbd8b4] bg-[#fcf5ee]' : 'border-[#d5d9d9]'
                )}
              >
                <input
                  type='radio'
                  name='item'
                  checked={i === index}
                  onChange={() => {
                    setIndex(i);
                    setQuantity(1);
                  }}
                  className='mt-1 accent-[#2162a1]'
                />
                {thing && <Picture product={thing} className='size-[72px] shrink-0' />}
                <span className='min-w-0 flex-1'>
                  <span className='line-clamp-2'>{item.title}</span>
                  <b>{plain(item.unitCents)}</b>
                </span>
              </label>
            );
          })}
          {leftOf(line) > 1 && (
            <Select
              label='Quantity:'
              value={count}
              onChange={(event) => setQuantity(Number(event.target.value))}
            >
              {Array.from({ length: leftOf(line) }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </Select>
          )}
          <div>
            <p className='mb-1 font-bold'>Why are you returning this?</p>
            <Select
              aria-label='Reason'
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className='w-full max-w-[380px]'
            >
              <option value=''>Choose a response</option>
              {RETURN_REASONS.map((text) => (
                <option key={text}>{text}</option>
              ))}
            </Select>
          </div>
          {reason && (
            <label className='block max-w-[480px]'>
              <span className='mb-1 block font-bold'>Comments (optional)</span>
              <textarea
                rows={3}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                className='w-full rounded border border-[#888c8c] p-2 outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
              />
            </label>
          )}
          <Button disabled={!reason} onClick={() => setStep(2)}>
            Continue
          </Button>
        </div>
      ) : (
        <div className='space-y-4'>
          <fieldset className='space-y-2'>
            <legend className='sr-only'>What would you like?</legend>
            {wants.map(([value, title, detail]) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-lg border p-3',
                  want === value ? 'border-[#fbd8b4] bg-[#fcf5ee]' : 'border-[#d5d9d9]'
                )}
              >
                <input
                  type='radio'
                  name='want'
                  checked={want === value}
                  onChange={() => setWant(value)}
                  className='mt-1 accent-[#2162a1]'
                />
                <span>
                  <b>{title}</b>
                  <span className='block text-[13px] text-[#565959]'>{detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {feeCents > 0 && want !== 'replacement' && (
            <Note tone='warn'>
              {product?.freight
                ? 'Items on a pallet are collected by a freight truck.'
                : 'You pay for the way back to the United States.'}{' '}
              {plain(feeCents)} is taken off your refund.
            </Note>
          )}
          <p className='flex items-center gap-2 text-[#565959]'>
            <PackageOpen size={18} /> {way.by} comes to your address. {way.todo}
          </p>
          <Rule />
          <span className='flex gap-2'>
            <Button tone='white' onClick={() => setStep(1)}>
              Back
            </Button>
            <Button onClick={() => setDone(startReturn(order.id, plan))}>Confirm your return</Button>
          </span>
        </div>
      )}
    </Page>
  );
}
