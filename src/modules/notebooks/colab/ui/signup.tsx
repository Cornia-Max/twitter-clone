import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { continueWithGoogle, openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Dialog } from '@/ui/dialog';
import { fullDate } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { activeSubscription, buyUnits, cancelPlan, choosePlan } from '../engine/billing';
import { ACCELERATORS, PACKS, PLANS } from '../engine/plans';
import { unitsLeft } from '../engine/runtimes';
import { colab } from '../engine/store';
import { ColabLogo, Icon } from './icons';
import { FOCUS, IconButton, Pill } from './parts';
import type { ReactNode } from 'react';
import type { PaySource } from '@/contracts/money';
import type { PaidTier } from '../engine/billing';

const price = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

interface Purchase {
  title: string;
  cents: number;
  detail: string;
  buy: (source: PaySource) => ReturnType<typeof buyUnits>;
  done: string;
}

function Checkout({ purchase, onClose }: { purchase: Purchase; onClose: () => void }): React.JSX.Element {
  const account = useAccount('google');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  return (
    <Dialog
      open
      label='Google Play checkout'
      placement='center'
      onClose={onClose}
      fullScreenOnNarrow={false}
      className='flex max-h-[94cqh] w-[440px] max-w-full flex-col overflow-y-auto rounded-2xl bg-(--c-card) p-6 text-(--c-text) shadow-2xl'
    >
      {done ? (
        <div className='grid justify-items-center gap-3 py-6 text-center'>
          <span className='grid size-14 place-items-center rounded-full bg-(--c-tonal) text-(--c-on-tonal)'>
            <Icon name='check' size={32} />
          </span>
          <h2 className='text-xl'>{purchase.done}</h2>
          <p className='text-sm text-(--c-quiet)'>A receipt was sent to {account?.email}.</p>
          <Pill className='mt-2' autoFocus onClick={onClose}>
            Done
          </Pill>
        </div>
      ) : (
        <>
          <div className='flex items-start gap-3'>
            <ColabLogo size={40} />
            <div className='min-w-0 flex-1'>
              <h2 className='text-lg leading-6'>{purchase.title}</h2>
              <p className='text-sm text-(--c-quiet)'>{purchase.detail}</p>
            </div>
            <span className='text-lg'>{price(purchase.cents)}</span>
          </div>
          <p className='mt-3 mb-4 border-b border-(--c-soft) pb-3 text-xs text-(--c-quiet)'>
            {account?.email}
          </p>
          <PayWith
            autoSelect
            value={source}
            allowAccounts={false}
            onChange={(next) => {
              setSource(next);
              setError('');
            }}
          />
          {error && (
            <p
              role='alert'
              className='mt-4 rounded-lg bg-(--c-error-bg) px-3 py-2.5 text-sm text-(--c-error)'
            >
              {error}
            </p>
          )}
          <Pill
            className='mt-5 w-full'
            disabled={!source}
            onClick={() => {
              if (!source) return;
              const result = purchase.buy(source);
              if (result.ok) setDone(true);
              else setError(result.message);
            }}
          >
            Pay {price(purchase.cents)}
          </Pill>
          <Pill tone='text' className='mt-1 w-full' onClick={onClose}>
            Cancel
          </Pill>
        </>
      )}
    </Dialog>
  );
}

const Points = ({ items }: { items: ReactNode[] }): React.JSX.Element => (
  <ul className='mt-5 flex flex-col gap-4 text-sm leading-5'>
    {items.map((item, i) => (
      <li key={i} className='flex gap-3'>
        <Icon name='check' size={20} className='shrink-0 text-(--c-link)' />
        <span className='min-w-0'>{item}</span>
      </li>
    ))}
  </ul>
);

const PLAN_POINTS: Record<PaidTier, ReactNode[]> = {
  pro: [
    <>
      <b className='font-medium'>100 compute units per month.</b> Compute units expire after 90 days. Purchase
      more as you need them.
    </>,
    <>
      <b className='font-medium'>Faster GPUs.</b> Upgrade to more powerful GPUs while you have compute units.
    </>,
    <>
      <b className='font-medium'>More memory.</b> Access the machines with more RAM.
    </>,
    <>
      <b className='font-medium'>Longer runtimes.</b> Up to 24 hours, and three hours before an idle one is
      ended.
    </>
  ],
  'pro+': [
    <>
      <b className='font-medium'>600 compute units per month.</b> Compute units expire after 90 days. Purchase
      more as you need them.
    </>,
    <>
      <b className='font-medium'>Priority access.</b> More sessions at once, up to six of them with a GPU or
      TPU.
    </>,
    <>
      <b className='font-medium'>Background execution.</b> An idle runtime stays up for as long as 24 hours.
      Code in this world runs in this browser tab, so it needs the tab to stay open.
    </>,
    <>Everything in Colab Pro.</>
  ]
};

const QUESTIONS: [string, string][] = [
  [
    'What can I do with compute units?',
    `Runtimes with a paid GPU or TPU use them for as long as they are up, whether code runs or not. Per hour: ${ACCELERATORS.filter(
      (item) => item.units > 0
    )
      .map((item) => `${item.label.replace(/ GPU| TPU/, '')} ${item.units}`)
      .join(
        ', '
      )}. More RAM costs a little extra. When you have units, a T4 and a CPU runtime are metered too, and in return they last longer.`
  ],
  [
    'What happens when they run out?',
    'The runtimes that use them are ended, with everything on them. Save results to Drive or push them to a hub before that. Notebooks are always kept.'
  ],
  [
    'Can I cancel?',
    'At any time, in Settings under Subscription. The plan runs to the end of the month you paid for, and units you still have stay until they expire.'
  ],
  [
    'Is Colab still free?',
    'Yes. A CPU runtime is free, and a T4 is too while there is one available and you are within your daily allowance.'
  ]
];

export function Signup({
  back,
  navigate
}: {
  back: () => void;
  navigate: (to: string) => void;
}): React.JSX.Element {
  const account = useAccount('google');
  const tier = colab.use((s) => s.ledger.tier);
  colab.use((s) => s.ledger.grants);
  const subscription = activeSubscription();
  const canceled = subscription?.status === 'canceled';
  const units = unitsLeft(useNow(60_000));
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const start = (next: Purchase): void => {
    if (account) setPurchase(next);
    else
      void continueWithGoogle({ service: 'google', appName: 'Google Colab' }).then(
        (person) => person && setPurchase(next)
      );
  };
  const plan = (id: PaidTier): Purchase => ({
    title: PLANS[id].name,
    cents: PLANS[id].monthlyCents,
    detail: 'Billed every month until you cancel',
    buy: (source) => choosePlan(id, source),
    done: `Welcome to ${PLANS[id].name}`
  });
  const card = 'flex min-w-0 flex-1 flex-col rounded-2xl border border-(--c-line) bg-(--c-card) p-6';

  const planCard = (id: PaidTier) => {
    const mine = tier === id;
    return (
      <section
        className={cn(
          card,
          id === 'pro' &&
            'relative border-2 border-transparent [background:linear-gradient(var(--c-card),var(--c-card))_padding-box,linear-gradient(135deg,#f9ab00,#e8710a)_border-box]'
        )}
      >
        {id === 'pro' && (
          <span className='absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[linear-gradient(135deg,#f9ab00,#e8710a)] px-3 text-xs leading-6 font-medium text-[#1f1f1f]'>
            RECOMMENDED
          </span>
        )}
        <h2 className='text-xl'>{PLANS[id].name}</h2>
        <p className='mt-1'>
          <span className='text-3xl'>{price(PLANS[id].monthlyCents)}</span>
          <span className='text-sm text-(--c-quiet)'> per month</span>
        </p>
        <Points items={PLAN_POINTS[id]} />
        <span className='flex-1' />
        {mine ? (
          <div className='mt-6'>
            <p className='text-sm font-medium text-(--c-ok)'>Your plan</p>
            <p className='mt-1 text-xs text-(--c-quiet)'>
              {canceled ? 'Ends' : 'Renews'} on {subscription ? fullDate(subscription.nextAt) : ''}
            </p>
            {canceled ? (
              <Pill className='mt-3 w-full' onClick={() => start(plan(id))}>
                Subscribe again
              </Pill>
            ) : (
              <Pill tone='outline' className='mt-3 w-full' onClick={cancelPlan}>
                Cancel subscription
              </Pill>
            )}
          </div>
        ) : (
          <Pill className='mt-6 w-full' onClick={() => start(plan(id))}>
            {tier === 'free' ? 'Subscribe' : tier === 'pro' ? 'Upgrade' : 'Switch'}
          </Pill>
        )}
      </section>
    );
  };

  return (
    <div className='h-full overflow-y-auto bg-(--c-page) text-(--c-text)'>
      <header className='flex h-16 items-center gap-2 px-3 @3xl:px-5'>
        <IconButton icon='back' label='Back' size={24} box={40} onClick={back} />
        <button
          type='button'
          className={cn('flex items-center gap-2 rounded pr-2 text-xl', FOCUS)}
          onClick={() => navigate('/')}
        >
          <ColabLogo size={36} /> Colab
        </button>
        <span className='flex-1' />
        <span className='truncate text-sm text-(--c-quiet)'>{account?.email}</span>
      </header>
      <div className='mx-auto max-w-[1100px] px-4 pb-16'>
        <h1 className='mt-6 text-center text-[28px] leading-9 @3xl:text-[40px] @3xl:leading-[52px]'>
          Choose the Colab plan that’s right for you
        </h1>
        <p className='mx-auto mt-3 max-w-2xl text-center text-sm leading-6 text-(--c-quiet)'>
          Whether you’re a student, a hobbyist, or a ML researcher, Colab has you covered. Colab is always
          free of charge to use, but as your computing needs grow there are paid options to meet them.
        </p>
        {units > 0 && (
          <p className='mt-4 text-center text-sm font-medium'>You have {units.toFixed(2)} compute units.</p>
        )}
        <div className='mt-10 flex flex-col gap-6 @3xl:flex-row @3xl:gap-4'>
          <section className={card}>
            <h2 className='text-xl'>Pay As You Go</h2>
            <div className='mt-3 flex flex-col gap-3'>
              {PACKS.map((pack) => (
                <div
                  key={pack.units}
                  className='flex items-center justify-between gap-2 rounded-xl bg-(--c-bar) p-3'
                >
                  <span>
                    <span className='block text-xl'>{price(pack.cents)}</span>
                    <span className='text-sm text-(--c-quiet)'>for {pack.units} Compute Units</span>
                  </span>
                  <Pill
                    tone='tonal'
                    className='h-9 px-5'
                    aria-label={`Buy ${pack.units} compute units`}
                    onClick={() =>
                      start({
                        title: `${pack.units} compute units`,
                        cents: pack.cents,
                        detail: 'Colab Pay As You Go',
                        buy: (source) => buyUnits(pack, source),
                        done: `${pack.units} compute units added`
                      })
                    }
                  >
                    Buy
                  </Pill>
                </div>
              ))}
            </div>
            <Points
              items={[
                <>
                  <b className='font-medium'>No subscription required.</b> Only pay for what you use.
                </>,
                <>
                  <b className='font-medium'>Faster GPUs.</b> Upgrade to more powerful GPUs.
                </>,
                <>Compute units expire after 90 days.</>
              ]}
            />
          </section>
          {planCard('pro')}
          {planCard('pro+')}
        </div>
        <section className='mx-auto mt-14 max-w-3xl'>
          <h2 className='text-2xl'>Frequently asked questions</h2>
          {QUESTIONS.map(([question, answer]) => (
            <details key={question} className='border-b border-(--c-soft)'>
              <summary className={cn('cursor-pointer rounded py-4 text-base', FOCUS)}>{question}</summary>
              <p className='pb-4 text-sm leading-6 text-(--c-quiet)'>{answer}</p>
            </details>
          ))}
          <button
            type='button'
            className='mt-6 text-sm text-(--c-link) underline'
            onClick={() => openUrl('https://research.google.com/colaboratory/tos_v5.html')}
          >
            Terms of service
          </button>
        </section>
      </div>
      {purchase && <Checkout purchase={purchase} onClose={() => setPurchase(null)} />}
    </div>
  );
}
