import { useState } from 'react';
import cn from 'clsx';
import { Nfc } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { openSheet } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { sourceFacts, testCard, testCardFacts } from '../../engine/cards';
import { chargeCard } from '../../engine/charge';
import { createInvoice, finalizeInvoice } from '../../engine/invoices';
import { deliverInvoice } from '../../engine/recipients';
import { flows } from '../../engine/state';
import { Banner } from '../kit/layout';
import { day, parseAmount } from '../kit/format';
import { useNav } from '../kit/nav';
import { useDashboard } from '../dashboard/live';
import { useCharge } from '../pay/create-payment';
import { CustomerSelect } from '../pay/customer-select';
import { AppBar } from './frame';
import type { PaySource } from '@/contracts/money';

type Kind = 'tap' | 'card' | 'invoice';
const KINDS: { id: Kind; title: string; text: string }[] = [
  { id: 'tap', title: 'Tap to pay', text: 'Tap a card or phone to make a payment' },
  { id: 'card', title: 'Manually charge a card', text: 'Enter card information or select a saved card' },
  { id: 'invoice', title: 'Send an invoice', text: 'Email your customer an invoice to pay later' }
];
const BUTTON =
  'h-12 w-full rounded-md bg-[#635bff] text-[16px] font-medium text-white active:bg-[#533afd] disabled:opacity-40';

/** The cards that can be held against the back of this phone. */
function HeldCards({
  onPay,
  close
}: {
  onPay: (source: PaySource) => void;
  close: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  return (
    <div className='light rounded-t-3xl bg-white px-5 pt-6 pb-6 font-roboto text-[#353a44]'>
      <h2 className='mb-4 text-[18px] font-medium'>Hold a card to the phone</h2>
      <PayWith value={source} autoSelect allowAccounts={false} allowNew={false} onChange={setSource} />
      <button
        type='button'
        disabled={!source}
        className={cn(BUTTON, 'mt-5')}
        onClick={() => {
          onPay(source!);
          close();
        }}
      >
        Tap this card
      </button>
    </div>
  );
}

function AmountPad({
  value,
  onChange
}: {
  value: string;
  onChange: (digits: string) => void;
}): React.JSX.Element {
  return (
    <div className='grid grid-cols-3 gap-px text-[24px]'>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((key) => (
        <button
          key={key}
          type='button'
          aria-label={key === '⌫' ? 'Delete' : key}
          onClick={() =>
            onChange(key === '⌫' ? value.slice(0, -1) : `${value}${key}`.replace(/^0+/, '').slice(0, 8))
          }
          className='h-14 rounded-md active:bg-[#f5f6f8]'
        >
          {key}
        </button>
      ))}
    </div>
  );
}

function TapToPay(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const [digits, setDigits] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const cents = Number(digits || 0);
  const pay = (source?: PaySource): void => {
    const year = new Date(clock.now()).getFullYear();
    const card = source ? sourceFacts(source, year) : testCardFacts(testCard('pm_card_visa')!, year);
    const payment = chargeCard({
      live,
      amountCents: cents,
      description: 'In-person payment',
      card,
      source,
      inPerson: true
    });
    if (payment.status === 'succeeded') go(`/payments/${payment.id}`, { replace: true });
    else setError(payment.failure?.message ?? 'The card was declined.');
  };
  const tap = (): void => {
    setError('');
    if (!live) return pay();
    void openSheet<void>((close) => <HeldCards onPay={pay} close={() => close()} />);
  };
  if (!waiting)
    return (
      <div className='flex h-full flex-col px-4 pb-5'>
        <div className='grid flex-1 place-items-center'>
          <div className='text-center'>
            <p className='text-[48px] leading-none font-medium tabular-nums'>{usd(cents)}</p>
            <p className='mt-3 text-[14px] text-[#687385]'>Stripe’s fee is 2.7% + 5¢ for each tap.</p>
          </div>
        </div>
        <AmountPad value={digits} onChange={setDigits} />
        <button
          type='button'
          disabled={cents < 50}
          onClick={() => setWaiting(true)}
          className={cn(BUTTON, 'mt-3')}
        >
          Continue
        </button>
      </div>
    );
  return (
    <div className='flex h-full flex-col items-center px-4 pt-8 text-center'>
      <p className='text-[32px] font-medium tabular-nums'>{usd(cents)}</p>
      <div className='grid flex-1 place-items-center'>
        <div>
          <button
            type='button'
            aria-label='Tap a card'
            onClick={tap}
            className='mx-auto grid size-[186px] place-items-center rounded-full bg-[#635bff] text-white shadow-[0_0_0_9px_#635bff26,0_6px_14px_#30313d33] active:scale-95'
          >
            <Nfc size={74} strokeWidth={1.3} />
          </button>
          <p className='mt-9 text-[17px] font-medium tracking-wide'>Tap behind device</p>
          {!live && (
            <p className='mt-2 text-[14px] text-[#687385]'>Test mode: tap the circle to use a test card.</p>
          )}
          {error && <p className='mt-3 text-[15px] text-[#b3093c]'>{error}</p>}
        </div>
      </div>
      <button
        type='button'
        onClick={() => setWaiting(false)}
        className='mb-6 h-11 px-6 text-[16px] font-medium text-[#635bff]'
      >
        Change amount
      </button>
    </div>
  );
}

function ChargeCard(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const { fields, submit, ready, label } = useCharge(live);
  return (
    <div className='p-4'>
      {fields}
      <button
        type='button'
        disabled={!ready}
        className={cn(BUTTON, 'mt-6')}
        onClick={() => {
          const id = submit();
          if (id) go(`/payments/${id}`, { replace: true });
        }}
      >
        {label}
      </button>
    </div>
  );
}

function SendInvoice(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const [customerId, setCustomer] = useState<string>();
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const [days, setDays] = useState(30);
  const [error, setError] = useState('');
  const cents = parseAmount(amount) ?? 0;
  const box =
    'mt-1 h-11 w-full rounded-md px-3 text-[16px] shadow-[inset_0_0_0_1px_#c0c8d2] outline-none focus:shadow-[inset_0_0_0_2px_#635bff]';
  return (
    <div className='space-y-4 p-4 text-[14px] font-medium'>
      {error && <Banner tone='red'>{error}</Banner>}
      <CustomerSelect live={live} value={customerId} onChange={setCustomer} optional={false} />
      <label className='block'>
        Item
        <input
          value={what}
          onChange={(event) => setWhat(event.target.value)}
          placeholder='What you sold'
          className={box}
        />
      </label>
      <label className='block'>
        Amount
        <input
          value={amount}
          inputMode='decimal'
          onChange={(event) => setAmount(event.target.value)}
          placeholder='$0.00'
          className={box}
        />
      </label>
      <label className='block'>
        Due by
        <select
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
          className={cn(box, 'bg-white')}
        >
          {[0, 7, 14, 30, 60].map((n) => (
            <option key={n} value={n}>
              {n === 0 ? 'Today' : day(clock.now() + n * DAY)}
            </option>
          ))}
        </select>
      </label>
      <button
        type='button'
        disabled={!customerId || !what.trim() || cents < 50}
        className={BUTTON}
        onClick={() => {
          if (!flows.get().customers[customerId!]?.email)
            return setError('This customer has no email address.');
          const invoice = createInvoice(live, {
            customerId: customerId!,
            dueDays: days,
            lines: [{ description: what.trim(), quantity: 1, unitCents: cents }]
          });
          finalizeInvoice(invoice.id);
          deliverInvoice(invoice.id);
          go(`/invoices/${invoice.id}`, { replace: true });
        }}
      >
        Send invoice{cents >= 50 && ` for ${usd(cents)}`}
      </button>
    </div>
  );
}

export default function AppCreate({ kind }: { kind?: string }): React.JSX.Element {
  const { go } = useNav();
  const chosen = KINDS.find((k) => k.id === kind);
  return (
    <div className='light flex h-full flex-col bg-white font-roboto text-[#353a44]'>
      <AppBar
        title={chosen?.title ?? 'Create a payment'}
        action={
          <button
            type='button'
            onClick={() => go('/', { replace: true })}
            className='h-11 px-1 text-[16px] font-medium text-[#635bff]'
          >
            Cancel
          </button>
        }
      />
      <main className='min-h-0 flex-1 overflow-y-auto'>
        {kind === 'tap' && <TapToPay />}
        {kind === 'card' && <ChargeCard />}
        {kind === 'invoice' && <SendInvoice />}
        {!chosen && (
          <div className='px-4 pt-6'>
            <h2 className='mb-4 text-[20px] leading-[30px] font-medium'>
              How would you like to charge your customer?
            </h2>
            {KINDS.map((k) => (
              <button
                key={k.id}
                type='button'
                onClick={() => go(`/create/${k.id}`)}
                className='mb-3 block w-full rounded-md p-[18px] text-left shadow-[inset_0_0_0_1px_#d8dee4] active:shadow-[inset_0_0_0_2px_#635bff]'
              >
                <span className='block text-[17px] leading-6 font-medium'>{k.title}</span>
                <span className='block text-[15px] leading-6 text-[#596171]'>{k.text}</span>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
