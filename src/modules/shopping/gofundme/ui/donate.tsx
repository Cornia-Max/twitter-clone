import { useState } from 'react';
import cn from 'clsx';
import { newId } from '@/kernel/ids';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { methodOnFile, setMethodOnFile } from '@/world/methods';
import { suggestedAmounts } from '../engine/fees';
import { addWords, give } from '../engine/giving';
import { gofundme } from '../engine/state';
import css from './gofundme.module.css';
import { Button, dollars, Go, Heart, Problem, Ring, TextButton } from './kit';
import { Icon } from './icons';
import { GoFundMeLogo } from './logo';
import { usePage } from './campaign';
import { ShareDialog } from './share';
import { signInPath, useMe, useSite } from './site';
import type { PaySource } from '@/contracts/money';

export const PAY_LOOK = {
  list: 'overflow-hidden rounded-xl border border-[#b7b7b6] divide-y divide-[#d8d8d8]',
  row: 'px-4 py-4',
  title: 'text-[16px] leading-[22px]',
  detail: 'text-[13px] leading-[18px] text-[#6f6f6f]',
  radio: 'size-5 shrink-0 accent-[#4a9d44]',
  add: 'flex w-full items-center gap-3 px-4 py-4 text-left font-bold text-[#274a34]'
};

const MOST_TIP = 30;

/** "Tip GoFundMe services": five segments with the percentage in a bubble above the knob. */
function Tip({ value, onChange }: { value: number; onChange: (value: number) => void }): React.JSX.Element {
  const part = value / MOST_TIP;
  return (
    <div className='relative mt-4 h-[92px]'>
      <span
        className='absolute top-0 -translate-x-1/2 rounded bg-white px-2 py-2 font-bold shadow-[0_1px_8px_rgba(0,0,0,.14)]'
        style={{ left: `calc(${part * 100}% + ${8 - part * 16}px)` }}
      >
        {value}%
      </span>
      <div className='absolute inset-x-0 top-[66px] flex gap-0.5'>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className='h-1 flex-1 overflow-hidden bg-[#e4e4e4]'>
            <span
              className='block h-full bg-[#4a9d44]'
              style={{ width: `${Math.min(1, Math.max(0, part * 6 - i)) * 100}%` }}
            />
          </span>
        ))}
      </div>
      <input
        type='range'
        min={0}
        max={MOST_TIP}
        step={0.5}
        value={value}
        aria-label='Tip in percent'
        aria-valuetext={`${value} percent`}
        onChange={(event) => onChange(Number(event.target.value))}
        className='peer absolute inset-x-0 top-[52px] h-8 w-full cursor-pointer opacity-0'
      />
      <span
        aria-hidden
        className='pointer-events-none absolute top-[58px] size-5 -translate-x-1/2 rounded-full bg-[#274a34] peer-focus-visible:shadow-[0_0_0_4px_#ccf88e]'
        style={{ left: `calc(${part * 100}% + ${8 - part * 16}px)` }}
      />
    </div>
  );
}

const parse = (text: string): number => Math.round((Number(text.replace(/[^\d.]/g, '')) || 0) * 100);

export function Donate({ slug }: { slug: string }): React.JSX.Element {
  const { page } = usePage(slug);
  const { go, wide, path } = useSite();
  const me = useMe();
  const [token] = useState(() => newId('give'));
  const [monthly, setMonthly] = useState(false);
  const [text, setText] = useState('');
  const [percent, setPercent] = useState(17.5);
  const [custom, setCustom] = useState<string | null>(null);
  const [source, setSource] = useState<PaySource | null>(() => methodOnFile('gofundme'));
  const [hidden, setHidden] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const header = (
    <header className='relative flex h-14 items-center bg-white px-4 @3xl:h-20 @3xl:px-[88px]'>
      <Go
        to={`/f/${slug}`}
        plain
        className='-ml-2 flex h-11 items-center gap-3 px-2 text-[14px]'
        aria-label='Back to the fundraiser'
      >
        <Icon name='chevron-left' size={14} /> <span className='hidden @3xl:inline'>Fundraiser</span>
      </Go>
      <GoFundMeLogo className='absolute left-1/2 h-[34px] -translate-x-1/2' />
      {!me && (
        <p className='ml-auto text-[14px] text-[#6f6f6f]'>
          <span className='hidden @3xl:inline'>Already have an account? </span>
          <Go to={signInPath(path)} className='text-[#232323]'>
            Sign in
          </Go>
        </p>
      )}
    </header>
  );
  if (!page || page.status !== 'live' || page.donationsOff)
    return (
      <div className='min-h-full bg-[#f5f5f5]'>
        {header}
        <div className='mx-auto max-w-[560px] px-6 py-16 text-center'>
          <h1 className={cn(css.display, 'text-[32px] leading-9')}>
            This fundraiser isn’t accepting donations
          </h1>
          <Button className='mt-6' onClick={() => go('/discover')}>
            Find another fundraiser
          </Button>
        </div>
      </div>
    );

  const cents = parse(text);
  const tipCents = custom === null ? Math.round((cents * percent) / 100) : parse(custom);
  const { amounts, suggested } = suggestedAmounts(page.goalCents);
  const left = page.goalCents - page.raisedCents;
  const others = page.donations.filter(({ refundedAt }) => !refundedAt);
  const beaten = others.length ? others.filter((gift) => gift.cents < cents).length / others.length : 1;
  const top = Math.max(1, Math.round((1 - beaten) * 100));
  const pay = (): void => {
    if (cents < 5_00) return setProblem('Please enter a donation amount of $5 or more.');
    if (!source) return setProblem('Choose a payment method.');
    const result = give({ token, campaignId: page.id, cents, tipCents, source, anonymous: hidden, monthly });
    if (!result.ok) return setProblem(result.message);
    setMethodOnFile('gofundme', source);
    go(`/f/${page.slug}/thanks?d=${token}`, { replace: true });
  };

  return (
    <div className='min-h-full bg-[#f5f5f5] pb-10'>
      {header}
      <div className='mx-auto max-w-[655px] rounded-b-[32px] bg-white px-6 py-7 @3xl:mt-6 @3xl:rounded-[40px] @3xl:px-12 @3xl:py-8'>
        <div className={cn(wide ? 'flex items-start gap-6' : 'text-center')}>
          {wide && <Ring raised={page.raisedCents} goal={page.goalCents} />}
          <div>
            <h1
              className={cn(
                css.display,
                'text-[28px] leading-[32px] tracking-[-.02em] @3xl:text-[31px] @3xl:leading-[35px]'
              )}
            >
              {page.title}
            </h1>
            <p className='mt-1 font-bold'>
              {left > 0
                ? `Still ${dollars(left)} to go. Help us build momentum.`
                : `The goal of ${dollars(page.goalCents)} is reached. Every bit still helps.`}
            </p>
          </div>
        </div>
        <div
          className='mt-8 grid grid-cols-2 rounded-full bg-[#f5f5f5]'
          role='radiogroup'
          aria-label='How often'
        >
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type='button'
              role='radio'
              aria-checked={monthly === value}
              onClick={() => setMonthly(value)}
              className={cn(
                'flex h-12 items-center justify-center gap-2 rounded-full font-bold',
                monthly === value && 'bg-[#274a34] text-[#ccf88e]'
              )}
            >
              {value ? 'Monthly' : 'Give once'} {value && <Heart />}
            </button>
          ))}
        </div>
        <p className='mt-2 text-center'>
          {monthly ? 'You can stop at any time.' : 'Boost your impact by giving monthly'}
        </p>
        <div className='mt-5 grid grid-cols-3 gap-2 @3xl:grid-cols-6'>
          {amounts.map((amount) => (
            <button
              key={amount}
              type='button'
              aria-pressed={cents === amount}
              onClick={() => {
                setText(String(amount / 100));
                setProblem(null);
              }}
              className={cn(
                'relative h-14 rounded-xl border font-bold',
                cents === amount
                  ? 'border-[#274a34] bg-[#eefbdd] shadow-[0_0_0_1px_#274a34]'
                  : 'border-[#b7b7b6] hover:bg-[#f5f5f5]'
              )}
            >
              {dollars(amount)}
              {amount === suggested && (
                <span className='absolute inset-x-1 -bottom-1 mx-auto flex w-fit items-center gap-1 rounded bg-[#ccf88e] px-1.5 py-[3px] text-[10px] leading-[10px] text-[#274a34]'>
                  <Heart size={9} /> SUGGESTED
                </span>
              )}
            </button>
          ))}
        </div>
        <label className='mt-2 flex h-[82px] items-center rounded-xl border border-[#b7b7b6] px-3 focus-within:border-[#274a34] focus-within:shadow-[0_0_0_1px_#274a34] @3xl:h-[109px]'>
          <span className='text-center font-bold'>
            <span className='block text-[27px] leading-8'>$</span>
            <span className='text-[14px] leading-5'>USD</span>
          </span>
          <input
            value={text}
            inputMode='decimal'
            autoComplete='off'
            aria-label='Donation amount in dollars'
            onChange={(event) => {
              setText(event.target.value.replace(/[^\d.]/g, '').slice(0, 9));
              setProblem(null);
            }}
            className='min-w-0 flex-1 bg-transparent text-right text-[48px] leading-none font-bold tracking-[-.03em] outline-none @3xl:text-[60px]'
          />
          {!text.includes('.') && <span className='pt-4 text-[27px] font-bold @3xl:pt-6'>.00</span>}
        </label>
        {cents >= 5_00 && others.length > 4 && (
          <p className='mt-3 rounded-xl bg-[#eefbdd] px-4 py-3 text-[15px] leading-5'>
            This is in the <b>top {top}%</b> of donations here.
          </p>
        )}

        <h2 className='mt-9 font-bold'>Tip GoFundMe services</h2>
        <p className='mt-3 text-[14px] leading-5 text-[#6f6f6f]'>
          GoFundMe has a 0% platform fee for organizers and relies primarily on the generosity of donors like
          you to operate our service.
        </p>
        {custom === null ? (
          <Tip value={percent} onChange={setPercent} />
        ) : (
          <label className='mt-4 flex h-12 items-center gap-2 rounded-xl border border-[#b7b7b6] px-4 focus-within:border-[#274a34]'>
            $
            <input
              value={custom}
              inputMode='decimal'
              aria-label='Tip in dollars'
              autoFocus
              onChange={(event) => setCustom(event.target.value.replace(/[^\d.]/g, '').slice(0, 7))}
              className='min-w-0 flex-1 bg-transparent outline-none'
            />
          </label>
        )}
        <TextButton
          className='mt-2 text-[14px]'
          onClick={() => setCustom(custom === null ? (tipCents / 100).toFixed(2) : null)}
        >
          {custom === null ? 'Enter custom tip' : 'Use the slider'}
        </TextButton>

        <h2 className='mt-9 mb-3 font-bold'>Payment method</h2>
        <PayWith value={source} onChange={setSource} appearance={PAY_LOOK} />

        <label className='mt-6 flex cursor-pointer gap-3'>
          <input
            type='checkbox'
            checked={hidden}
            onChange={(event) => setHidden(event.target.checked)}
            className='mt-0.5 size-5 shrink-0 accent-[#274a34]'
          />
          Don’t display my name or profile publicly on the fundraiser.
        </label>

        <dl className='mt-7 space-y-2.5'>
          <div className='flex justify-between'>
            <dt>Your donation</dt>
            <dd>{usd(cents)}</dd>
          </div>
          <div className='flex justify-between border-b border-[#d8d8d8] pb-4'>
            <dt>GoFundMe tip</dt>
            <dd>{usd(tipCents)}</dd>
          </div>
          <div className='flex justify-between pt-1 font-bold'>
            <dt>{monthly ? 'Total due today and every month' : 'Total due today'}</dt>
            <dd>{usd(cents + tipCents)}</dd>
          </div>
        </dl>
        {problem && (
          <div className='mt-5'>
            <Problem>{problem}</Problem>
          </div>
        )}
        <Button size='l' className='mt-6 w-full' onClick={pay}>
          Donate {cents >= 5_00 ? usd(cents + tipCents).replace(/\.00$/, '') : 'now'}
          {monthly ? ' monthly' : ''}
        </Button>
        <p className='mt-4 text-[13px] leading-[19px] text-[#6f6f6f]'>
          By clicking “Donate”, you agree to GoFundMe’s Terms of Service and Privacy Notice.
        </p>
        <div className='mt-6 flex gap-3 border-t border-[#d8d8d8] pt-5 text-[14px] leading-5'>
          <Icon name='gofundme-giving-guarantee' size={22} className='shrink-0 text-[#4a9d44]' />
          <p>
            <b>GoFundMe protects your donation</b>
            <br />
            We guarantee you a full refund for up to a year in the rare case that fraud occurs. See our{' '}
            <Go to='/help/guarantee'>GoFundMe Giving Guarantee</Go>.
          </p>
        </div>
      </div>
    </div>
  );
}

/** After paying: words of support, then sharing. */
export function Thanks({ slug }: { slug: string }): React.JSX.Element {
  const { page } = usePage(slug);
  const { params, go } = useSite();
  const gift = gofundme.use((s) => s.gifts).find(({ id }) => id === params.get('d'));
  const [text, setText] = useState('');
  const [share, setShare] = useState(false);
  return (
    <div className='min-h-full bg-[#274a34] px-5 py-12 text-white'>
      <div className='mx-auto max-w-[520px]'>
        <Icon name='heart-fill' size={56} className='mx-auto text-[#ccf88e]' />
        <h1 className={cn(css.display, 'mt-5 text-center text-[40px] leading-[44px]')}>
          {gift ? `Thank you for donating ${dollars(gift.cents)}` : 'Thank you'}
        </h1>
        {gift && page && (
          <div className='mt-8 rounded-3xl bg-white p-6 text-[#232323]'>
            {gift.comment ? (
              <>
                <h2 className='text-[20px] leading-7 font-bold'>Your words are on the page</h2>
                <p className='mt-2 whitespace-pre-line'>“{gift.comment}”</p>
              </>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  addWords(gift.id, text);
                }}
              >
                <h2 className='text-[20px] leading-7 font-bold'>Leave words of support</h2>
                <p className='mt-1 text-[15px] leading-[22px] text-[#6f6f6f]'>
                  {gift.anonymous
                    ? 'They appear as Anonymous.'
                    : `${page.organizer} and everybody else can read them.`}
                </p>
                <textarea
                  value={text}
                  rows={3}
                  maxLength={1000}
                  aria-label='Words of support'
                  onChange={(event) => setText(event.target.value)}
                  className='mt-3 block w-full rounded-xl border border-[#b7b7b6] p-3 outline-none focus:border-[#274a34]'
                />
                <Button type='submit' className='mt-3 w-full' disabled={!text.trim()}>
                  Post
                </Button>
              </form>
            )}
            <Button tone='lime' className='mt-3 w-full' onClick={() => setShare(true)}>
              Share this fundraiser
            </Button>
          </div>
        )}
        <Button tone='white' className='mt-4 w-full' onClick={() => go(`/f/${slug}`)}>
          Back to the fundraiser
        </Button>
      </div>
      {page && <ShareDialog page={page} open={share} onClose={() => setShare(false)} />}
    </div>
  );
}
