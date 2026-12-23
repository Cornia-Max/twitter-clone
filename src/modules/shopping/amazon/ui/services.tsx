import { useState } from 'react';
import cn from 'clsx';
import { Check as Tick } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { useAccount } from '@/world/accounts';
import { currentCompany, useCompany } from '@/world/company';
import { methodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { localText } from '../../shared/zone';
import { applyForBusiness } from '../engine/business';
import { GIFT_DESIGNS, redeemGiftCard, reloadBalance, sendGiftCard } from '../engine/gifts';
import { useAddress } from '../engine/cart';
import { hasWarehouses } from '../engine/shipping';
import { joinPrime, leavePrime, PRIME, usePrime } from '../engine/prime';
import { amazon } from '../engine/state';
import css from './amazon.module.css';
import {
  Button,
  Card,
  Field,
  Go,
  Note,
  Page,
  PageTitle,
  plain,
  Rule,
  Select,
  TextButton,
  Title
} from './kit';
import { AmazonLogo, PrimeMark } from './logos';
import { NeedsSignIn } from './orders';
import { signInPath, useShop } from './shop';
import type { PaySource } from '@/contracts/money';

export const PAY_LOOK = {
  list: 'space-y-2',
  row: 'rounded-lg border border-[#d5d9d9] p-3',
  rowSelected: 'rounded-lg border border-[#fbd8b4] bg-[#fcf5ee] p-3',
  add: 'flex items-center gap-2 text-[#2162a1]'
};
const day = (at?: number): string =>
  at ? localText(at, { month: 'long', day: 'numeric', year: 'numeric' }) : '';

/* ------------------------------------------------------ Prime ----------------------------------------------------- */

const BENEFITS: [string, string][] = [
  ['Fast, free delivery', 'Same-Day, One-Day and Two-Day Delivery on millions of items'],
  ['Exclusive savings', 'Member prices on Prime Day, Prime Big Deal Days and with deals marked for members'],
  ['Sooner than for others', 'Overnight and same-day windows cost nothing from $25']
];

export function Prime(): React.JSX.Element {
  const me = useAccount('amazon');
  const prime = usePrime();
  const address = useAddress();
  const { go } = useShop();
  const [plan, setPlan] = useState<'month' | 'year'>('month');
  const [source, setSource] = useState<PaySource | null>(() => methodOnFile('amazon'));
  const [paying, setPaying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const join = (): void => {
    if (!source) return setProblem('Choose a payment method.');
    const result = joinPrime(plan, source);
    if (!result.ok) return setProblem(result.message);
    setProblem(null);
    setPaying(false);
  };

  const abroad = address && !hasWarehouses(address.countryCode) && (
    <Note tone='warn' title={`Free delivery is not available in ${address.country}`} className='my-4'>
      Orders to {address.city} come from the United States and cost shipping, also for members. Member prices
      and deals apply.
    </Note>
  );

  if (prime.active && !(prime.canceled && paying))
    return (
      <Page width='max-w-[820px]'>
        <div className='rounded-xl bg-gradient-to-r from-[#0b3a8f] to-[#0064f9] p-6 text-white [--prime:#fff]'>
          <PrimeMark className='h-8' />
          <p className={cn(css.display, 'mt-3 text-[28px] leading-8')}>
            {prime.trial ? 'You’re on your free trial' : 'You’re a Prime member'}
          </p>
          <p className='mt-1'>
            {prime.canceled
              ? `Your benefits end on ${day(prime.until)}.`
              : prime.trial
                ? `Your membership continues for ${PRIME[prime.plan ?? 'month'].label} on ${day(prime.until)}.`
                : `Renews on ${day(prime.until)} for ${PRIME[prime.plan ?? 'month'].label}.`}
          </p>
        </div>
        {abroad}
        <ul className='mt-5 grid gap-4 @2xl:grid-cols-3'>
          {BENEFITS.map(([title, text]) => (
            <li key={title}>
              <Card className='h-full'>
                <b className='text-[16px]'>{title}</b>
                <p className='mt-1 text-[#565959]'>{text}</p>
              </Card>
            </li>
          ))}
        </ul>
        <div className='mt-6'>
          {prime.canceled ? (
            <Button onClick={() => setPaying(true)}>Rejoin Prime</Button>
          ) : leaving ? (
            <Card>
              <p className='font-bold'>End your membership?</p>
              <p className='my-2'>
                You keep your benefits until {day(prime.until)}. After that, standard delivery takes about
                five days.
              </p>
              <span className='flex flex-wrap gap-2'>
                <Button
                  tone='white'
                  onClick={() => {
                    leavePrime();
                    setLeaving(false);
                  }}
                >
                  End membership
                </Button>
                <Button onClick={() => setLeaving(false)}>Keep my membership</Button>
              </span>
            </Card>
          ) : (
            <TextButton onClick={() => setLeaving(true)}>
              Manage membership: end membership and benefits
            </TextButton>
          )}
        </div>
      </Page>
    );

  return (
    <div className='bg-white pb-8'>
      <div className='bg-gradient-to-b from-[#0b3a8f] to-[#0064f9] px-5 py-10 text-center text-white [--prime:#fff]'>
        <PrimeMark className='mx-auto h-10' />
        <h1
          className={cn(
            css.display,
            'mx-auto mt-4 max-w-[560px] text-[32px] leading-9 @2xl:text-[42px] @2xl:leading-[46px]'
          )}
        >
          Fast, free delivery on millions of items
        </h1>
        <p className='mt-2 text-[16px] leading-6'>
          {prime.trialAvailable
            ? `Free for 30 days, then ${PRIME.month.label}. Cancel anytime.`
            : `${PRIME.month.label} or ${PRIME.year.label}. Cancel anytime.`}
        </p>
      </div>
      <Page width='max-w-[720px]'>
        {prime.paused && (
          <Note tone='error' title='We couldn’t renew your membership' className='mb-4'>
            Your payment was declined. Choose another payment method to get your benefits back.
          </Note>
        )}
        {abroad}
        {problem && (
          <Note tone='error' title='There was a problem' className='mb-4'>
            {problem}
          </Note>
        )}
        <div role='radiogroup' aria-label='Plan' className='grid grid-cols-1 gap-3 @2xl:grid-cols-2'>
          {(['month', 'year'] as const).map((id) => (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={plan === id}
              onClick={() => setPlan(id)}
              className={cn(
                'rounded-lg border p-4 text-left',
                plan === id ? 'border-[#0064f9] bg-[#f2f8ff] shadow-[0_0_0_1px_#0064f9]' : 'border-[#d5d9d9]'
              )}
            >
              <b className='block'>{id === 'month' ? 'Monthly' : 'Annual'}</b>
              <span className='text-[18px] leading-7'>{PRIME[id].label}</span>
              {id === 'year' && (
                <span className='block text-[13px] text-[#0b7b3c]'>
                  Save {usd(PRIME.month.cents * 12 - PRIME.year.cents)} a year
                </span>
              )}
            </button>
          ))}
        </div>
        {!me ? (
          <Button className='mt-5 w-full' onClick={() => go(signInPath('/prime'))}>
            Sign in to join Prime
          </Button>
        ) : paying ? (
          <div className='mt-5'>
            <b className='mb-2 block'>Payment method</b>
            <PayWith value={source} onChange={setSource} autoSelect appearance={PAY_LOOK} />
            <Button className='mt-4 w-full' disabled={!source} onClick={join}>
              {prime.trialAvailable ? 'Start your 30-day free trial' : 'Join Prime'}
            </Button>
            <p className='mt-2 text-[12px] leading-4 text-[#565959]'>
              {prime.trialAvailable
                ? `After the trial, your membership renews for ${PRIME[plan].label} until you cancel.`
                : `You are charged ${PRIME[plan].label.replace('/', ' per ')} now and at every renewal until you cancel.`}
            </p>
          </div>
        ) : (
          <Button className='mt-5 w-full' onClick={() => setPaying(true)}>
            {prime.trialAvailable ? 'Start your 30-day free trial' : 'Join Prime'}
          </Button>
        )}
        <ul className='mt-6 space-y-3'>
          {BENEFITS.map(([title, text]) => (
            <li key={title} className='flex gap-3'>
              <Tick size={20} className='mt-0.5 shrink-0 text-[#0064f9]' />
              <span>
                <b>{title}.</b> {text}.
              </span>
            </li>
          ))}
        </ul>
      </Page>
    </div>
  );
}

/* ---------------------------------------------------- gift cards -------------------------------------------------- */

const Face = ({
  design,
  cents,
  className
}: {
  design: (typeof GIFT_DESIGNS)[number];
  cents?: number;
  className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'relative flex aspect-[1.58] w-full flex-col justify-between overflow-hidden rounded-xl p-[7%] text-white shadow-[0_2px_8px_rgba(15,17,17,.25)]',
      className
    )}
    style={{
      background: `radial-gradient(120% 130% at 100% 0,${design.colours[1]} 0 28%,${design.colours[0]} 29%)`
    }}
  >
    <AmazonLogo className='h-[18%] self-start' smile={design.colours[1]} />
    <span className='flex items-end justify-between'>
      <b className={cn(css.display, 'text-[clamp(12px,6cqw,20px)] leading-tight')}>{design.name}</b>
      {cents ? <b>{usd(cents)}</b> : null}
    </span>
  </span>
);

export function GiftCards(): React.JSX.Element {
  const { giftCents, gifts, cards } = amazon.use((s) => ({
    giftCents: s.giftCents,
    gifts: s.gifts,
    cards: s.cards
  }));
  const [tab, setTab] = useState<'send' | 'reload'>('send');
  const [design, setDesign] = useState<(typeof GIFT_DESIGNS)[number]>(GIFT_DESIGNS[0]);
  const [amount, setAmount] = useState('50');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [source, setSource] = useState<PaySource | null>(() => methodOnFile('amazon'));
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const cents = Math.round(Number(amount) * 100) || 0;
  const pay = (): void => {
    if (!source) return setSaid({ ok: false, text: 'Choose a payment method.' });
    const result =
      tab === 'send'
        ? sendGiftCard({ to, cents, message, design: design.id, source })
        : reloadBalance(cents, source);
    setSaid(
      result.ok
        ? {
            ok: true,
            text:
              tab === 'send'
                ? `Your ${usd(cents)} gift card was sent to ${to}.`
                : `${usd(cents)} was added to your balance.`
          }
        : { ok: false, text: result.message }
    );
    if (result.ok && tab === 'send') {
      setTo('');
      setMessage('');
    }
  };
  return (
    <NeedsSignIn>
      <Page width='max-w-[980px]'>
        <PageTitle className='mb-3'>Gift Cards</PageTitle>
        <div className='grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_300px]'>
          <Card>
            <div role='tablist' className='mb-4 flex gap-5 border-b border-[#d5d9d9]'>
              {(
                [
                  ['send', 'Send an eGift card'],
                  ['reload', 'Reload your balance']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  role='tab'
                  aria-selected={tab === id}
                  onClick={() => {
                    setTab(id);
                    setSaid(null);
                  }}
                  className={cn(
                    'border-b-2 pb-2',
                    tab === id ? 'border-[#e77600] font-bold' : 'border-transparent text-[#2162a1]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'send' && (
              <>
                <Face design={design} cents={cents} className='mx-auto max-w-[340px]' />
                <div className='my-3 grid grid-cols-4 gap-2 @lg:grid-cols-6'>
                  {GIFT_DESIGNS.map((option) => (
                    <button
                      key={option.id}
                      type='button'
                      aria-label={option.name}
                      aria-pressed={option.id === design.id}
                      onClick={() => setDesign(option)}
                      className={cn(
                        'rounded-md border-2',
                        option.id === design.id ? 'border-[#2162a1]' : 'border-transparent'
                      )}
                    >
                      <span
                        className='block aspect-[1.58] rounded'
                        style={{
                          background: `radial-gradient(120% 130% at 100% 0,${option.colours[1]} 0 28%,${option.colours[0]} 29%)`
                        }}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
            <b className='mb-1.5 block'>Amount</b>
            <div className='mb-3 flex flex-wrap items-center gap-2'>
              {['25', '50', '100', '200'].map((value) => (
                <button
                  key={value}
                  type='button'
                  aria-pressed={amount === value}
                  onClick={() => setAmount(value)}
                  className={cn(
                    'h-9 rounded-lg border px-4',
                    amount === value
                      ? 'border-[#2162a1] bg-[#edf8ff] shadow-[0_0_0_1px_#2162a1]'
                      : 'border-[#888c8c]'
                  )}
                >
                  ${value}
                </button>
              ))}
              <span className='flex h-9 items-center rounded-lg border border-[#888c8c] px-2.5'>
                $
                <input
                  aria-label='Other amount'
                  inputMode='decimal'
                  value={amount}
                  onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))}
                  className='w-20 bg-transparent pl-1 outline-none'
                />
              </span>
            </div>
            {tab === 'send' && (
              <div className='space-y-3'>
                <Field
                  label='To'
                  type='email'
                  placeholder='Recipient email'
                  value={to}
                  autoComplete='off'
                  onChange={(event) => setTo(event.target.value)}
                />
                <Field label='Message'>
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={message}
                    placeholder='Hope you enjoy this Amazon Gift Card!'
                    onChange={(event) => setMessage(event.target.value)}
                    className='w-full rounded border border-[#888c8c] p-2 outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
                  />
                </Field>
              </div>
            )}
            <b className='mt-4 mb-2 block'>Payment method</b>
            <PayWith value={source} onChange={setSource} autoSelect appearance={PAY_LOOK} />
            {said && (
              <Note tone={said.ok ? 'good' : 'error'} className='mt-4'>
                {said.text}
              </Note>
            )}
            <Button className='mt-4 w-full' disabled={!cents || (tab === 'send' && !to.trim())} onClick={pay}>
              {tab === 'send' ? 'Send' : 'Reload'} {cents ? usd(cents) : ''}
            </Button>
          </Card>
          <Card>
            <p className='text-[#565959]'>Your Gift Card balance</p>
            <p className='text-[28px] leading-9'>{plain(giftCents)}</p>
            <Rule className='my-3' />
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const result = redeemGiftCard(code);
                setSaid(
                  result.ok
                    ? { ok: true, text: `${usd(result.cents)} was added to your balance.` }
                    : { ok: false, text: result.message }
                );
                if (result.ok) setCode('');
              }}
            >
              <Field
                label='Enter claim code'
                placeholder='XXXX-XXXXXX-XXXX'
                value={code}
                autoComplete='off'
                onChange={(event) => setCode(event.target.value)}
              />
              <Button type='submit' small tone='white' className='mt-2 w-full' disabled={!code.trim()}>
                Apply to your balance
              </Button>
            </form>
            {gifts.length > 0 && (
              <ul className='mt-4 divide-y divide-[#e7e9e9] text-[13px]'>
                {gifts.slice(0, 12).map((entry, i) => (
                  <li key={i} className='flex justify-between gap-3 py-2'>
                    <span>
                      {entry.text}
                      <span className='block text-[#565959]'>{day(entry.at)}</span>
                    </span>
                    <b className={cn(entry.cents > 0 && 'text-[#0b7b3c]')}>
                      {entry.cents > 0 ? '+' : '-'}
                      {plain(Math.abs(entry.cents))}
                    </b>
                  </li>
                ))}
              </ul>
            )}
            {cards.some((card) => card.to) && (
              <>
                <b className='mt-4 block'>Cards you sent</b>
                <ul className='text-[13px]'>
                  {cards
                    .filter((card) => card.to)
                    .slice(0, 10)
                    .map((card) => (
                      <li key={card.code} className='flex justify-between py-1.5'>
                        <span className='truncate'>{card.to}</span> <span>{usd(card.cents)}</span>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      </Page>
    </NeedsSignIn>
  );
}

/* ----------------------------------------------------- business --------------------------------------------------- */

const INDUSTRIES = [
  'Technology and software',
  'Research',
  'Education',
  'Healthcare',
  'Manufacturing',
  'Retail',
  'Construction',
  'Finance',
  'Nonprofit',
  'Government',
  'Other'
];
const SIZES = ['1-10', '11-50', '51-200', '201-1,000', '1,001-10,000', 'More than 10,000'];

export function Business(): React.JSX.Element {
  const application = amazon.use((s) => s.business);
  const company = useCompany();
  const [name, setName] = useState(() => currentCompany()?.name ?? '');
  const [industry, setIndustry] = useState(INDUSTRIES[0]);
  const [size, setSize] = useState(SIZES[0]);
  const [again, setAgain] = useState(false);
  useNow(MINUTE);
  const form = !application || again;
  return (
    <div className='bg-white pb-8'>
      <div className='bg-[#232f3e] px-5 py-9 text-white'>
        <div className='mx-auto max-w-[820px]'>
          <p className='flex items-end gap-2'>
            <AmazonLogo className='h-8' /> <span className='text-[22px] leading-7 font-light'>business</span>
          </p>
          <h1 className={cn(css.display, 'mt-4 max-w-[520px] text-[30px] leading-9')}>
            Everything your company needs, at business prices
          </h1>
        </div>
      </div>
      <Page width='max-w-[860px]'>
        <NeedsSignIn>
          {application?.status === 'approved' && (
            <Card>
              <Title>{application.name}</Title>
              <p className='mt-1 flex items-center gap-1.5 text-[#0b7b3c]'>
                <Tick size={17} /> Verified business account
              </p>
              <ul className='mt-3 list-disc space-y-1 pl-5'>
                <li>Business prices on computers, components and office products</li>
                <li>Quantity discounts, shown in the cart when you order several</li>
                <li>PO numbers at checkout and on every invoice</li>
              </ul>
              <Go to='/s?k=server' className='mt-3 inline-block'>
                Shop servers and components
              </Go>
            </Card>
          )}
          {application?.status === 'checking' && (
            <Note title='We’re verifying your business'>
              You applied for {application.name} on {day(application.appliedAt)}. This can take up to three
              business days. We’ll email you.
            </Note>
          )}
          {application?.status === 'rejected' && !again && (
            <Note tone='error' title='We couldn’t verify your business'>
              <p>{application.reason}</p>
              <TextButton onClick={() => setAgain(true)}>Apply again</TextButton>
            </Note>
          )}
          {form && (
            <form
              className='max-w-[460px] space-y-4'
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim()) return;
                applyForBusiness({ name, industry, size, ...(company?.ein && { ein: company.ein }) });
                setAgain(false);
              }}
            >
              <Title>Create a free business account</Title>
              <Field
                label='Business name'
                value={name}
                hint='The legal name, as it was registered'
                onChange={(event) => setName(event.target.value)}
              />
              <Field label='Industry'>
                <Select
                  aria-label='Industry'
                  value={industry}
                  onChange={(event) => setIndustry(event.target.value)}
                  className='w-full'
                >
                  {INDUSTRIES.map((text) => (
                    <option key={text}>{text}</option>
                  ))}
                </Select>
              </Field>
              <Field label='Number of employees'>
                <Select
                  aria-label='Number of employees'
                  value={size}
                  onChange={(event) => setSize(event.target.value)}
                  className='w-full'
                >
                  {SIZES.map((text) => (
                    <option key={text}>{text}</option>
                  ))}
                </Select>
              </Field>
              <Button type='submit' disabled={!name.trim()} className='w-full'>
                Submit for verification
              </Button>
            </form>
          )}
        </NeedsSignIn>
      </Page>
    </div>
  );
}
