import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check } from 'lucide-react';
import { money, usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import {
  BOOST_PRICE,
  boostPrice,
  boostServer,
  buyBoosts,
  buyNitro,
  cancelNitro,
  freeBoosts,
  PLANS
} from '../engine/nitro';
import { boostCount, boostLevel } from '../engine/servers';
import { useMe, useServer } from '../engine/state';
import { BoostIcon, NitroIcon } from './icons';
import { Button, Choices, IconButton, Modal, ModalFooter, ModalHeader, SCROLL, useShell } from './kit';
import type { Bought, Plan } from '../engine/nitro';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

const GRADIENT = 'bg-[linear-gradient(115deg,#7a3ff2,#b05cf0_50%,#ff73c8)]';
const yearly = (plan: Plan): number => Math.round((1 - plan.year / (plan.month * 12)) * 100);

export function Store({ onBack }: { onBack?: () => void }): React.JSX.Element {
  const shell = useShell();
  const { nitro } = useMe();
  const [plan, setPlan] = useState<Plan | null>(null);
  const { status } = money.use((s) => ({ status: s.subscriptions[nitro.subscriptionId ?? '']?.status }));
  const ending = status === 'canceled';
  return (
    <section aria-label='Nitro' className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2',
          shell.narrow ? 'h-14' : 'h-12'
        )}
      >
        {onBack && (
          <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        )}
        <NitroIcon className='ml-2 text-(--d-muted)' />
        <h1 className='text-[16px] font-semibold text-(--d-strong)'>Nitro</h1>
      </header>
      <div className={cn('flex-1 pb-24', SCROLL)}>
        <div
          className={cn('px-8 py-16 text-center text-white @max-[44rem]:px-5 @max-[44rem]:py-10', GRADIENT)}
        >
          <h2 className='mx-auto max-w-[720px] text-[44px] leading-none font-black tracking-[-.02em] uppercase @max-[44rem]:text-[30px]'>
            Unleash more fun with Nitro
          </h2>
          <p className='mx-auto mt-4 max-w-[520px] text-[18px] leading-6'>
            Bigger uploads, your emoji in every server, longer messages and a profile that looks like you.
          </p>
        </div>
        <div className='mx-auto -mt-6 grid max-w-[880px] grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4 px-4'>
          {PLANS.map((entry) => {
            const current = nitro.tier === entry.tier;
            return (
              <article
                key={entry.tier}
                className={cn(
                  'flex flex-col rounded-lg p-6 shadow-lg',
                  entry.tier === 'nitro' ? `${GRADIENT} text-white` : 'border border-(--d-line) bg-(--d-high)'
                )}
              >
                <h3 className='text-[24px] font-extrabold'>{entry.name}</h3>
                <p className='mt-1 text-[18px] font-semibold'>{usd(entry.month)} / month</p>
                <ul className='my-5 flex-1 space-y-2.5 text-[15px] leading-5'>
                  {entry.perks.map((perk) => (
                    <li key={perk} className='flex gap-2'>
                      <Check size={18} strokeWidth={2.6} className='shrink-0' /> {perk}
                    </li>
                  ))}
                </ul>
                <Button
                  look={entry.tier === 'nitro' ? 'white' : 'brand'}
                  size='lg'
                  disabled={current && !ending}
                  onClick={() => setPlan(entry)}
                >
                  {current
                    ? ending
                      ? 'Resubscribe'
                      : 'Your current plan'
                    : nitro.tier === 'none'
                      ? 'Subscribe'
                      : `Switch to ${entry.name}`}
                </Button>
              </article>
            );
          })}
        </div>
        {nitro.tier !== 'none' && (
          <div className='mx-auto mt-6 flex max-w-[848px] flex-wrap items-center gap-3 px-4 text-[14px] text-(--d-subtle)'>
            <span className='flex-1'>
              {ending
                ? 'Your subscription is cancelled and ends with the period you have paid for.'
                : 'Your subscription renews automatically. Payments show up in your bank app.'}
            </span>
            {!ending && (
              <Button
                look='plain'
                onClick={() =>
                  shell.open({
                    kind: 'confirm',
                    title: 'Cancel Nitro',
                    text: 'You keep your perks until the end of the period you have paid for.',
                    action: 'Cancel subscription',
                    danger: true,
                    run: cancelNitro
                  })
                }
              >
                Cancel Nitro
              </Button>
            )}
          </div>
        )}
      </div>
      {plan && <Checkout plan={plan} onClose={() => setPlan(null)} />}
    </section>
  );
}

const payLook = {
  list: 'divide-y divide-(--d-line) overflow-hidden rounded-lg border border-(--d-line) bg-(--d-input)',
  row: 'px-3 py-3 has-focus-visible:bg-(--d-hover) hover:bg-(--d-hover)'
};
function Pay({
  value,
  onChange
}: {
  value: PaySource | null;
  onChange: (source: PaySource | null) => void;
}): React.JSX.Element {
  return (
    <div>
      <h3 className='mb-2 text-[16px] font-medium text-(--d-strong)'>Pay with</h3>
      <PayWith value={value} onChange={onChange} autoSelect appearance={payLook} />
    </div>
  );
}
const Failure = ({ text }: { text: string | null }): React.JSX.Element | null =>
  text ? (
    <p
      role='alert'
      className='rounded-lg border border-[#d22d39]/50 bg-[#d22d39]/12 px-3 py-2 text-[14px] text-(--d-critical)'
    >
      {text}
    </p>
  ) : null;

function Checkout({ plan, onClose }: { plan: Plan; onClose: () => void }): React.JSX.Element {
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const price = plan[interval];
  if (done)
    return (
      <Modal open onClose={onClose} label='Subscribed' className='w-[440px]'>
        <div className={cn('grid h-[140px] place-items-center text-white', GRADIENT)}>
          <NitroIcon size={64} />
        </div>
        <div className='p-6 text-center'>
          <h2 className='text-[20px] font-bold text-(--d-strong)'>Welcome to {plan.name}!</h2>
          <p className='mt-2 text-[15px] text-(--d-subtle)'>
            Your perks are active now
            {plan.tier === 'nitro' ? ', and two Boosts are waiting for a server you like' : ''}.
          </p>
          <Button className='mt-5 w-full' size='lg' onClick={onClose}>
            Got It
          </Button>
        </div>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      label={`Subscribe to ${plan.name}`}
      className='w-[480px]'
      fullScreenOnNarrow
    >
      <ModalHeader title={`Subscribe to ${plan.name}`} onClose={onClose} />
      <div className={cn('flex-1 space-y-5 px-6', SCROLL)}>
        <Choices
          label='Billing'
          value={interval}
          onChange={setInterval}
          options={[
            { value: 'year', label: `Yearly · ${usd(plan.year)}`, text: `Save ${yearly(plan)}%` },
            { value: 'month', label: `Monthly · ${usd(plan.month)}` }
          ]}
        />
        <Pay value={source} onChange={setSource} />
        <div className='flex justify-between border-t border-(--d-line) pt-3 text-[16px] font-semibold text-(--d-strong)'>
          <span>Total</span>
          <span>{usd(price)}</span>
        </div>
        <Failure text={error} />
        <p className='text-[12px] leading-4 text-(--d-muted)'>
          By purchasing, you agree that your subscription renews every {interval} at {usd(price)} until you
          cancel. You can cancel at any time in Nitro.
        </p>
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          look='green'
          disabled={!source}
          onClick={() => {
            if (!source) return;
            const result: Bought = buyNitro(plan.tier, interval, source);
            if (result.ok) setDone(true);
            else setError(result.message);
          }}
        >
          Get {plan.name}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

const LEVELS = [
  { need: 2, perks: ['+50 emoji slots (100 total)', 'Server banner in the channel list'] },
  { need: 7, perks: ['+50 emoji slots (150 total)', '50MB upload limit for everyone'] },
  {
    need: 14,
    perks: ['+100 emoji slots (250 total)', '100MB upload limit for everyone', 'Vanity invite link']
  }
];

export function BoostModal({
  serverId,
  onClose
}: {
  serverId: Id;
  onClose: () => void;
}): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const mine = useMe();
  const [buying, setBuying] = useState(false);
  const [amount, setAmount] = useState(1);
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!server) return null;
  const free = freeBoosts();
  const level = boostLevel(server);
  const given = mine.boosts.filter((boost) => boost.serverId === serverId).length;
  const boost = (): void => {
    if (!source && !free) return;
    if (!free && source) {
      const result = buyBoosts(amount, source);
      if (!result.ok) return setError(result.message);
      for (let i = 0; i < amount; i++) boostServer(serverId);
    } else boostServer(serverId);
    shell.toast(`Thanks for boosting ${server.name}!`);
    setBuying(false);
    setError(null);
  };
  return (
    <Modal open onClose={onClose} label='Server Boost' className='w-[560px]' fullScreenOnNarrow>
      <div className={cn('shrink-0 px-6 py-8 text-center text-white', GRADIENT)}>
        <BoostIcon size={44} className='mx-auto' />
        <h2 className='mt-2 text-[24px] font-extrabold'>{server.name}</h2>
        <p className='mt-1 text-[15px]'>
          {boostCount(server)} Boost{boostCount(server) === 1 ? '' : 's'} · Level {level}
          {given > 0 && ` · ${given} from you`}
        </p>
      </div>
      <div className={cn('flex-1 space-y-3 px-6 pt-5', SCROLL)}>
        {buying && !free ? (
          <>
            <div className='flex items-center gap-3'>
              <span className='flex-1 font-medium text-(--d-strong)'>How many Boosts?</span>
              <Button
                look='plain'
                size='sm'
                aria-label='Fewer'
                disabled={amount < 2}
                onClick={() => setAmount(amount - 1)}
              >
                −
              </Button>
              <span className='w-6 text-center font-semibold tabular-nums'>{amount}</span>
              <Button
                look='plain'
                size='sm'
                aria-label='More'
                disabled={amount >= 14}
                onClick={() => setAmount(amount + 1)}
              >
                +
              </Button>
            </div>
            <Pay value={source} onChange={setSource} />
            <div className='flex justify-between border-t border-(--d-line) pt-3 font-semibold text-(--d-strong)'>
              <span>
                {amount} × {usd(boostPrice())} / month
                {boostPrice() < BOOST_PRICE && (
                  <span className='ml-1 text-(--d-positive)'>(30% off with Nitro)</span>
                )}
              </span>
              <span>{usd(amount * boostPrice())}</span>
            </div>
            <Failure text={error} />
          </>
        ) : (
          LEVELS.map(({ need, perks }, i) => (
            <div
              key={need}
              className={cn(
                'rounded-lg border p-4',
                level > i ? 'border-[#ff73fa]/50 bg-[#ff73fa]/8' : 'border-(--d-line)'
              )}
            >
              <div className='flex items-center justify-between font-semibold text-(--d-strong)'>
                <span className='flex items-center gap-2'>
                  <BoostIcon size={18} className={level > i ? 'text-[#ff73fa]' : 'text-(--d-muted)'} /> Level{' '}
                  {i + 1}
                </span>
                <span className='text-[14px] text-(--d-muted)'>
                  {level > i ? 'Unlocked' : `${need} Boosts`}
                </span>
              </div>
              <ul className='mt-2 space-y-1 text-[14px] text-(--d-subtle)'>
                {perks.map((perk) => (
                  <li key={perk}>{perk}</li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
      <ModalFooter>
        <Button look='plain' onClick={() => (buying ? setBuying(false) : onClose())}>
          {buying ? 'Back' : 'Close'}
        </Button>
        {buying && !free ? (
          <Button look='green' disabled={!source} onClick={boost}>
            Buy and Boost
          </Button>
        ) : (
          <Button onClick={() => (free ? boost() : setBuying(true))}>
            {free ? `Use a free Boost (${free} left)` : 'Boost This Server'}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}
