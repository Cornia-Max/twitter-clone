import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { toast } from '@/os/api';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { cancelPlan, choosePlan } from '../../engine/chat/plans';
import { useApp } from './app';
import { AppDialog, IconButton, Main, Outline } from './kit';
import { usePlan } from './money';
import type { PaySource } from '@/contracts/money';
import type { Plan } from '../../engine/chat/products';

const price = (cents: number): string => usd(cents).replace(/\.00$/, '');
const longDate = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

function Checkout({
  plan,
  yearly,
  onClose
}: {
  plan: Plan;
  yearly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const { product, go } = useApp();
  const { subscription } = usePlan();
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cents = yearly && plan.yearlyCents ? plan.yearlyCents : plan.monthlyCents;
  const next = new Date(clock.now());
  if (yearly && plan.yearlyCents) next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  const pay = (): void => {
    if (!source) return setError('Choose how you want to pay.');
    const result = choosePlan(product.id, plan.id, source, yearly);
    if (!result.ok) return setError(result.message);
    toast(`You're on ${plan.name} now`);
    onClose();
    go('home');
  };
  return (
    <AppDialog
      open
      onClose={onClose}
      label={`Subscribe to ${plan.name}`}
      title={`Subscribe to ${plan.name}`}
      fullScreenOnNarrow
      className='max-w-[460px]!'
    >
      <dl className='mb-4 grid gap-2 border-b border-(--line) pb-4 text-[15px]'>
        <div className='flex justify-between'>
          <dt>
            {plan.name}, {yearly && plan.yearlyCents ? 'yearly' : 'monthly'}
          </dt>
          <dd className='tabular-nums'>{usd(cents)}</dd>
        </div>
        <div className='flex justify-between font-semibold'>
          <dt>Due today</dt>
          <dd className='tabular-nums'>{usd(cents)}</dd>
        </div>
      </dl>
      <PayWith
        value={source}
        onChange={(value) => {
          setSource(value);
          setError(null);
        }}
        autoSelect
      />
      {error && (
        <p role='alert' className='mt-3 text-[14px] text-(--danger)'>
          {error}
        </p>
      )}
      <Main className='mt-4 h-11! w-full' disabled={!source} onClick={pay}>
        Subscribe
      </Main>
      <p className='mt-3 text-xs leading-4.5 text-(--soft)'>
        Renews on {longDate(next.getTime())} for {usd(cents)} until you cancel in the settings.
        {subscription && subscription.status !== 'canceled' && ` Your ${subscription.plan} plan ends today.`}
      </p>
    </AppDialog>
  );
}

export function Plans(): React.JSX.Element {
  const { product, go, account } = useApp();
  const { plan: mine, subscription } = usePlan();
  const [yearly, setYearly] = useState(false);
  const [chosen, setChosen] = useState<Plan | null>(null);
  const [leaving, setLeaving] = useState(false);
  const { plans } = product;
  const rank = plans.indexOf(mine);
  const hasYears = plans.some((plan) => plan.yearlyCents);
  const serif = product.id === 'claude';
  const canceled = subscription?.status === 'canceled';
  return (
    <div className='thin-scrollbar relative h-full flex-1 overflow-y-auto px-4 pb-14 @3xl/app:px-8'>
      <IconButton label='Back' className='absolute top-4 left-4' onClick={() => go('home')}>
        <ArrowLeft size={18} />
      </IconButton>
      <h1
        className={cn(
          'pt-16 text-center',
          serif ? 'font-(family-name:--serif) text-[34px] leading-10' : 'text-[28px] leading-9 font-semibold'
        )}
      >
        {serif ? 'Plans that grow with you' : 'Upgrade your plan'}
      </h1>
      {hasYears && (
        <div
          role='radiogroup'
          aria-label='Billing'
          className='mx-auto mt-6 flex w-fit rounded-full bg-(--hover) p-1 text-[13px]'
        >
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type='button'
              role='radio'
              aria-checked={yearly === value}
              onClick={() => setYearly(value)}
              className={cn(
                'h-8 cursor-pointer rounded-full px-4',
                yearly === value ? 'bg-(--box) font-medium shadow-sm' : 'text-(--soft)'
              )}
            >
              {value ? 'Yearly' : 'Monthly'}
            </button>
          ))}
        </div>
      )}
      <ul className='mx-auto mt-8 grid max-w-[1180px] gap-4 @2xl/app:grid-cols-2 @6xl/app:grid-cols-[repeat(auto-fit,minmax(210px,1fr))]'>
        {plans.map((plan, i) => {
          const perMonth = yearly && plan.yearlyCents ? Math.round(plan.yearlyCents / 12) : plan.monthlyCents;
          const current = plan === mine;
          return (
            <li key={plan.id} className='flex flex-col rounded-2xl border border-(--line) bg-(--box) p-5'>
              <h2
                className={
                  serif
                    ? 'font-(family-name:--serif) text-[24px] leading-8'
                    : 'text-xl leading-7 font-semibold'
                }
              >
                {plan.name}
              </h2>
              <p className='text-[14px] text-(--soft)'>{plan.tagline}</p>
              <p className='mt-5 flex items-end gap-1.5'>
                <span className='text-[30px] leading-8 font-medium tabular-nums'>{price(perMonth)}</span>
                {plan.monthlyCents > 0 && (
                  <span className='text-xs leading-4 text-(--soft)'>
                    USD / month
                    {yearly && plan.yearlyCents ? `, ${price(plan.yearlyCents)} billed yearly` : ''}
                  </span>
                )}
              </p>
              {current ? (
                <Outline disabled className='mt-5 w-full'>
                  Your current plan
                </Outline>
              ) : plan.monthlyCents === 0 ? (
                <Outline className='mt-5 w-full' disabled={canceled} onClick={() => setLeaving(true)}>
                  {canceled && subscription
                    ? `From ${longDate(subscription.nextAt)}`
                    : `Go back to ${plan.name}`}
                </Outline>
              ) : (
                <Main className='mt-5 w-full' onClick={() => (account ? setChosen(plan) : go('login'))}>
                  {i > rank ? `Get ${plan.name}` : `Switch to ${plan.name}`}
                </Main>
              )}
              <ul className='mt-5 grid gap-2.5 text-[14px]'>
                {plan.features.map((feature) => (
                  <li key={feature} className='flex gap-2.5'>
                    <Check size={16} strokeWidth={1.8} className='mt-0.5 shrink-0 text-(--soft)' /> {feature}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      <p className='mx-auto mt-6 max-w-2xl text-center text-xs leading-5 text-(--faint)'>
        Paid with the money of this world. Usage limits apply to every plan and count what answers cost, so
        larger models use them up faster.
      </p>
      {chosen && <Checkout plan={chosen} yearly={yearly} onClose={() => setChosen(null)} />}
      <CancelPlan open={leaving} onClose={() => setLeaving(false)} />
    </div>
  );
}

export function CancelPlan({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const { product } = useApp();
  const { plan, subscription } = usePlan();
  return (
    <AppDialog open={open} onClose={onClose} label='Cancel plan' title={`Cancel ${plan.name}?`}>
      <p className='leading-6 text-(--soft)'>
        {subscription
          ? `You keep everything in ${plan.name} until ${longDate(subscription.nextAt)}. After that your account is on the Free plan.`
          : 'There is nothing to cancel.'}
      </p>
      <div className='mt-5 flex justify-end gap-2'>
        <Outline onClick={onClose}>Keep plan</Outline>
        <Main
          disabled={!subscription}
          onClick={() => {
            cancelPlan(product.id);
            toast('Your plan will not renew');
            onClose();
          }}
        >
          Cancel plan
        </Main>
      </div>
    </AppDialog>
  );
}
