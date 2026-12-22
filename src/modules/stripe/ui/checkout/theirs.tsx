import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, CircleCheck, X } from 'lucide-react';
import { usd } from '@/world/money';
import { getActor } from '@/world/actors';
import { legalName, pay, payDetails } from '@/world/pay';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { payTheirPage } from '../../engine/theirs';
import { day } from '../kit/format';
import { useNav } from '../kit/nav';
import { PoweredBy } from './order-summary';
import { PaymentForm } from './payment-form';
import type { Actor } from '@/contracts/actors';
import type { PayAsk } from '@/contracts/pay';

const CARD = 'rounded-xl bg-white shadow-[0_2px_5px_#3c425714,0_1px_1px_#0000000a]';
const ACCENTS = ['#0074d4', '#1a1a1a', '#5469d4', '#0f766e', '#b45309'];

/** Whose page a slug is, when it is not the player's own. */
export const isTheirs = (slug: string): boolean => !!pay.get().asks[slug];

const useAsk = (slug: string): { ask: PayAsk; actor: Actor } | undefined => {
  const { ask } = pay.use((s) => ({ ask: s.asks[slug] }));
  const actor = getActor(ask?.actorId ?? '');
  return ask && actor ? { ask, actor } : undefined;
};

const Row = ({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element => (
  <p className='flex gap-4 text-[14px] leading-6'>
    <span className='w-20 shrink-0 text-[#1a1a1a]/55'>{label}</span>
    <span className='min-w-0 flex-1 break-words'>{children}</span>
  </p>
);

function Form({ ask, actor, invoice }: { ask: PayAsk; actor: Actor; invoice?: boolean }): React.JSX.Element {
  const accent = ACCENTS[[...actor.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % ACCENTS.length];
  const cents = ask.amountCents ?? 0;
  return (
    <PaymentForm
      live
      hideEmail={invoice}
      merchant={legalName(actor)}
      accent={accent}
      totalCents={cents}
      verb={invoice ? `Pay ${usd(cents)}` : 'Pay'}
      email={playerEmail()?.email}
      onPay={(payer) => Promise.resolve(payTheirPage(ask.key, payer.source, payer.email))}
    />
  );
}

/** buy.stripe.com/<slug> of somebody else. */
export function TheirLink({ slug }: { slug: string }): React.JSX.Element | null {
  const { back } = useNav();
  const known = useAsk(slug);
  if (!known) return null;
  const { ask, actor } = known;
  const name = legalName(actor);
  const cents = ask.amountCents ?? 0;
  if (ask.paid)
    return (
      <div className='light grid h-full place-items-center overflow-y-auto bg-white p-6 font-roboto text-[#1a1a1a]'>
        <div className='flex max-w-[420px] flex-col items-center text-center'>
          <CircleCheck size={56} strokeWidth={1.6} className='text-[#24b47e]' />
          <h1 className='mt-5 text-[24px] leading-8 font-bold'>Thanks for your payment</h1>
          <p className='mt-2 text-[16px] leading-6 text-[#1a1a1a]/65'>
            A payment to {name.toUpperCase()} will appear on your statement.
          </p>
          <p className='mt-6 flex w-full min-w-[260px] justify-between rounded-lg bg-[#f7f8f9] px-4 py-3 text-[14px]'>
            <span className='font-medium'>{name}</span>
            <span className='tabular-nums'>{usd(ask.paid.cents)}</span>
          </p>
          <div className='mt-12'>
            <PoweredBy />
          </div>
        </div>
      </div>
    );
  return (
    <div className='light @container/checkout h-full overflow-y-auto bg-white font-roboto'>
      <div className='flex min-h-full flex-col @3xl/checkout:flex-row'>
        <div className='flex justify-center bg-white px-4 pt-6 pb-8 @3xl/checkout:w-1/2 @3xl/checkout:justify-end @3xl/checkout:px-[84px] @3xl/checkout:pt-[52px]'>
          <div className='w-full max-w-[380px]'>
            <div className='mb-6 flex items-center gap-2 text-[14px] font-medium text-[#1a1a1a]/90'>
              <button type='button' aria-label='Back' onClick={back} className='text-[#1a1a1a]/60'>
                <X size={16} />
              </button>
              <Avatar src={actor.avatarUrl} name={name} size={28} />
              {name}
              {actor.real && <SimMark provenance='simulated' />}
            </div>
            <div className='flex flex-col items-center text-center @3xl/checkout:items-start @3xl/checkout:text-left'>
              <p className='text-[16px] leading-6 font-medium text-[#1a1a1a]/60'>
                {ask.what || `Pay ${name}`}
              </p>
              <p className='mt-0.5 text-[36px] leading-[44px] font-semibold tracking-[-0.01em] text-[#1a1a1a]/90 tabular-nums'>
                {usd(cents)}
              </p>
            </div>
          </div>
        </div>
        <div className='flex flex-col items-center bg-white px-4 pt-2 pb-10 @3xl/checkout:w-1/2 @3xl/checkout:items-start @3xl/checkout:px-[84px] @3xl/checkout:pt-[52px] @3xl/checkout:shadow-[-15px_0_30px_#0000001a]'>
          <Form ask={ask} actor={actor} />
          <div className='mt-10'>
            <PoweredBy />
          </div>
        </div>
      </div>
    </div>
  );
}

/** invoice.stripe.com/i/acct_…/<slug> of somebody else. */
export function TheirInvoice({ slug }: { slug: string }): React.JSX.Element | null {
  const [details, setDetails] = useState(false);
  const known = useAsk(slug);
  if (!known) return null;
  const { ask, actor } = known;
  const name = legalName(actor);
  const cents = ask.amountCents ?? 0;
  const what = ask.what || 'Services';
  return (
    <div className='light h-full overflow-y-auto bg-[#f2f3fa] font-roboto text-[#1a1a1a]/90'>
      <div className='mx-auto flex min-h-full max-w-[487px] flex-col px-4 pt-8 pb-8'>
        <div className='mb-5 flex items-center justify-center gap-2 text-[16px] font-semibold'>
          <Avatar src={actor.avatarUrl} name={name} size={30} />
          {name}
          {actor.real && <SimMark provenance='simulated' />}
        </div>
        <section className={cn(CARD, 'p-6')}>
          {details ? (
            <div className='text-[14px] leading-5'>
              <p className='mb-4 flex items-center justify-between font-semibold'>
                Invoice details
                <button type='button' aria-label='Close details' onClick={() => setDetails(false)}>
                  <X size={16} />
                </button>
              </p>
              <p className='mb-3 flex justify-between gap-4'>
                <span>
                  {what}
                  <span className='block text-[13px] text-[#1a1a1a]/55'>Qty 1</span>
                </span>
                <span className='tabular-nums'>{usd(cents)}</span>
              </p>
              <p className='flex justify-between border-t border-black/8 pt-3 font-semibold tabular-nums'>
                {ask.paid ? 'Amount paid' : 'Amount due'} <span>{usd(cents)}</span>
              </p>
            </div>
          ) : (
            <>
              {ask.paid && <CircleCheck size={28} className='mb-2 text-[#24b47e]' />}
              {ask.paid && <p className='text-[14px] font-medium text-[#1a1a1a]/60'>Invoice paid</p>}
              <p className='text-[36px] leading-[44px] font-semibold tracking-[-0.01em] tabular-nums'>
                {usd(cents)}
              </p>
              <p className='mb-5 text-[14px] text-[#1a1a1a]/55'>
                {ask.paid ? day(ask.paid.at, true) : `Due ${day(ask.at + 14 * 86_400_000, true)}`}
              </p>
              <Row label='To'>{playerName()}</Row>
              <Row label='From'>{name}</Row>
              <Row label='Invoice'>{ask.number}</Row>
              <Row label='Memo'>{what}</Row>
              <button
                type='button'
                onClick={() => setDetails(true)}
                className='mt-4 flex items-center text-[14px] font-medium text-[#1a1a1a]/70 hover:text-[#1a1a1a]'
              >
                View invoice details <ChevronRight size={15} />
              </button>
            </>
          )}
        </section>
        {!ask.paid && (
          <section className={cn(CARD, 'mt-4 grid justify-items-center p-6')}>
            <Form ask={ask} actor={actor} invoice />
          </section>
        )}
        <p className='mt-6 mb-8 text-center text-[13px] text-[#1a1a1a]/55'>
          Questions? Contact {name}
          {payDetails(actor).country !== 'United States' && `, ${payDetails(actor).country}`}
          {actor.handles.email && (
            <>
              {' '}
              at <span className='font-medium'>{actor.handles.email}</span>
            </>
          )}
        </p>
        <div className='mt-auto flex justify-center'>
          <PoweredBy />
        </div>
      </div>
    </div>
  );
}
