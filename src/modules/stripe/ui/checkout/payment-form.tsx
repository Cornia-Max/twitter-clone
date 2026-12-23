import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Lock } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { BrandLogo } from '@/ui/brand-logo';
import { Spinner } from '@/ui/spinner';
import { Dialog } from '@/ui/dialog';
import { usd } from '@/world/money';
import { playerEmail } from '@/world/comms';
import { sourceFacts } from '../../engine/cards';
import { testChoice } from '../pay/method-picker';
import { BOX, CardBox, LABEL } from './card-box';
import { isDark } from './colours';
import { payWithGoogle } from './wallet-sheet';
import type { ReactNode } from 'react';
import { addressProblem, COUNTRIES, homeAddress } from '../../engine/address';
import { postalLabel, postalProblem } from '../../engine/postal';
import { ShippingAddress } from './shipping-address';
import type { Address } from '../../engine/types';
import type { Payer } from '../../engine/checkout';
import type { Chosen } from '../pay/method-picker';

const CELL =
  'h-11 w-full bg-white px-3 text-[16px] text-[#1a1a1a]/90 outline-none placeholder:text-[#1a1a1a]/50 focus:shadow-[0_0_0_1px_#96b8dd,0_0_0_4px_#0096d633] focus:relative focus:z-10';

export interface FormProps {
  live: boolean;
  merchant: string;
  accent: string;
  totalCents: number;
  /** 'Pay', 'Subscribe', 'Start trial', 'Donate', 'Book'. */
  verb: string;
  email?: string;
  lockEmail?: boolean;
  phone?: boolean;
  address?: boolean;
  /** Countries the goods can go to. Without them nothing is sent anywhere. */
  shipsTo?: string[];
  terms?: ReactNode;
  /** Resolves with what went wrong, or null once it is paid. */
  onPay: (payer: Payer) => Promise<string | null>;
  disabled?: boolean;
  hideEmail?: boolean;
}

/** Everything the buyer fills in, from the wallet button to Pay. */
export function PaymentForm({
  live,
  merchant,
  accent,
  totalCents,
  verb,
  email: known,
  lockEmail,
  phone: wantsPhone,
  address: wantsAddress,
  shipsTo,
  terms,
  onPay,
  disabled,
  hideEmail
}: FormProps): React.JSX.Element {
  const [email, setEmail] = useState(known ?? '');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState(() => homeAddress().country);
  const [zip, setZip] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [goods, setGoods] = useState<Address>(() => {
    const home = homeAddress();
    return shipsTo?.length && !shipsTo.includes(home.country)
      ? { line1: '', city: '', state: '', zip: '', country: shipsTo[0] }
      : home;
  });
  const [receiver, setReceiver] = useState('');
  const [token, setToken] = useState('pm_card_visa');
  const [chosen, setChosen] = useState<Chosen | null>(live ? null : testChoice('pm_card_visa'));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [bankPage, setBankPage] = useState<Payer | null>(null);

  const postal = postalLabel(country, wantsAddress);
  const badEmail = !hideEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const missing = {
    email: badEmail,
    phone: !!wantsPhone && phone.replace(/\D/g, '').length < 10,
    name: !name.trim(),
    zip: !!postalProblem(country, zip),
    street: !!wantsAddress && (!street.trim() || !city.trim()),
    goods:
      !!shipsTo && (!receiver.trim() || !!addressProblem(goods) || !!postalProblem(goods.country, goods.zip)),
    card: !chosen
  };
  const shipping = shipsTo && { shipping: { name: receiver.trim(), address: goods } };

  const finish = async (payer: Payer): Promise<void> => {
    setState('busy');
    setError('');
    // Banks take a moment to answer.
    await new Promise((resolve) => setTimeout(resolve, 900));
    const problem = await onPay(payer);
    setState(problem ? 'idle' : 'done');
    if (problem) setError(problem);
  };
  const submit = (): void => {
    setTried(true);
    if (Object.values(missing).some(Boolean) || !chosen) return;
    const own = playerEmail()?.email.toLowerCase();
    const payer: Payer = {
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim() || undefined,
      country,
      isPlayer: !!chosen.source || email.trim().toLowerCase() === own,
      ...shipping,
      ...chosen
    };
    if (chosen.outcome === '3ds') return setBankPage(payer);
    void finish(payer);
  };
  const express = async (): Promise<void> => {
    // The wallet knows the card, not where the parcel goes.
    if (missing.goods) return setTried(true);
    const contact = playerEmail();
    const base = {
      name: contact?.name ?? name,
      email: known ?? contact?.email ?? email,
      isPlayer: true,
      country: homeAddress().country,
      ...shipping
    };
    if (!live) return finish({ ...base, ...testChoice('pm_card_visa') });
    const source = await payWithGoogle(merchant, totalCents);
    if (source)
      await finish({ ...base, source, card: sourceFacts(source, new Date(clock.now()).getFullYear()) });
  };
  const bad = (field: keyof typeof missing, text: string): ReactNode =>
    tried && missing[field] && <p className='mt-1.5 text-[13px] text-[#df1b41]'>{text}</p>;

  return (
    <div className='w-full max-w-[380px] text-[14px] text-[#1a1a1a]/90'>
      <button
        type='button'
        aria-label='Google Pay'
        disabled={disabled || state !== 'idle'}
        onClick={() => void express()}
        className='flex h-11 w-full items-center justify-center gap-1 rounded-[5px] bg-black text-[19px] font-medium text-white disabled:opacity-60'
      >
        <BrandLogo brand='google' size={18} />
        Pay
      </button>
      <div className='my-6 flex items-center gap-3 text-[13px] font-medium text-[#1a1a1a]/50'>
        <span className='h-px flex-1 bg-[#e6e6e6]' />
        Or
        <span className='h-px flex-1 bg-[#e6e6e6]' />
      </div>
      <form
        noValidate
        autoComplete='off'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {!hideEmail && (
          <>
            <h2 className='mb-3 text-[16px] leading-5 font-semibold'>Contact information</h2>
            <div className='mb-6'>
              <div className={cn(BOX, 'overflow-hidden')}>
                <label className='flex items-center bg-white'>
                  <span className='w-16 shrink-0 pl-3 text-[14px] text-[#1a1a1a]/60'>Email</span>
                  <input
                    type='email'
                    value={email}
                    readOnly={lockEmail}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder='email@example.com'
                    className={CELL}
                  />
                </label>
                {wantsPhone && (
                  <label className='flex items-center border-t border-[#e0e0e0] bg-white'>
                    <span className='w-16 shrink-0 pl-3 text-[14px] text-[#1a1a1a]/60'>Phone</span>
                    <input
                      type='tel'
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder='(800) 555-0199'
                      className={CELL}
                    />
                  </label>
                )}
              </div>
              {bad('email', 'Enter a valid email address.')}
              {bad('phone', 'Enter a valid phone number.')}
            </div>
          </>
        )}
        {shipsTo && (
          <div className='mb-6'>
            <h2 className='mb-3 text-[16px] leading-5 font-semibold'>Shipping address</h2>
            <ShippingAddress
              value={goods}
              onChange={setGoods}
              name={receiver}
              onName={setReceiver}
              countries={shipsTo}
            />
            {bad('goods', 'Enter the name and the complete address the parcel goes to.')}
          </div>
        )}
        <h2 className='mb-3 text-[16px] leading-5 font-semibold'>Payment method</h2>
        <CardBox
          live={live}
          token={token}
          onToken={setToken}
          onChosen={(next) => (setChosen(next), setError(''))}
        />
        {bad('card', 'Enter the details of a card.')}
        <label className='mt-5 block'>
          <span className={LABEL}>Cardholder name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder='Full name on card'
            className={cn(CELL, BOX)}
          />
          {bad('name', 'Enter the name on the card.')}
        </label>
        <div className='mt-5'>
          <span className={LABEL}>{wantsAddress ? 'Billing address' : 'Country or region'}</span>
          <div className={BOX}>
            <span className='relative block'>
              <select
                aria-label='Country or region'
                value={country}
                onChange={(e) => (setCountry(e.target.value), setZip(''))}
                className={cn(
                  CELL,
                  'appearance-none',
                  postal || wantsAddress ? 'rounded-t-md' : 'rounded-md'
                )}
              >
                {COUNTRIES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className='pointer-events-none absolute top-3.5 right-3 text-[#1a1a1a]/60'
              />
            </span>
            {wantsAddress && (
              <>
                <input
                  aria-label='Address'
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder='Address'
                  className={cn(CELL, 'border-t border-[#e0e0e0]')}
                />
                <input
                  aria-label='City'
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder='City'
                  className={cn(CELL, 'border-t border-[#e0e0e0]')}
                />
              </>
            )}
            {postal && (
              <input
                aria-label={postal}
                inputMode={country === 'US' ? 'numeric' : 'text'}
                maxLength={country === 'US' ? 5 : 10}
                value={zip}
                onChange={(e) => setZip(e.target.value)}
                placeholder={postal}
                className={cn(CELL, 'rounded-b-md border-t border-[#e0e0e0]')}
              />
            )}
          </div>
          {bad('zip', postalProblem(country, zip) ?? '')}
          {bad('street', 'Enter your address.')}
        </div>
        {error && (
          <p role='alert' className='mt-5 rounded-md bg-[#fff0f3] p-3 text-[14px] leading-5 text-[#b3093c]'>
            {error}
          </p>
        )}
        <button
          type='submit'
          disabled={disabled || state !== 'idle'}
          style={{ background: state === 'done' ? '#24b47e' : accent }}
          className={cn(
            'mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-md text-[16px] font-medium shadow-[inset_0_0_0_1px_#3232321a] transition-[filter] hover:brightness-95 disabled:opacity-80',
            isDark(accent) || state === 'done' ? 'text-white' : 'text-[#1a1a1a]'
          )}
        >
          {state === 'busy' ? (
            <>
              Processing… <Spinner size={16} />
            </>
          ) : state === 'done' ? (
            '✓'
          ) : (
            <>
              {verb}
              <Lock size={13} className='opacity-50' />
            </>
          )}
        </button>
        {terms && <p className='mt-4 text-center text-[13px] leading-[18px] text-[#1a1a1a]/50'>{terms}</p>}
      </form>
      <Dialog
        open={!!bankPage}
        onClose={() => setBankPage(null)}
        label='3D Secure'
        backdropClassName='bg-black/50'
        className='light w-[min(400px,calc(100%-32px))] rounded-lg bg-white p-6 font-roboto text-[#1a1a1a] shadow-2xl'
      >
        <h2 className='text-[18px] font-semibold'>3D Secure 2 Test Page</h2>
        <p className='mt-2 text-[14px] leading-5 text-[#1a1a1a]/70'>
          This is a test 3D Secure 2 authentication for a {usd(totalCents)} transaction. With a real card, the
          bank would ask the buyer to confirm it here.
        </p>
        <div className='mt-5 flex gap-2'>
          <button
            type='button'
            className='h-9 flex-1 rounded-md bg-[#24b47e] text-[14px] font-semibold text-white'
            onClick={() => {
              void finish(bankPage!);
              setBankPage(null);
            }}
          >
            Complete
          </button>
          <button
            type='button'
            className='h-9 flex-1 rounded-md bg-[#df1b41] text-[14px] font-semibold text-white'
            onClick={() => {
              setBankPage(null);
              setError(
                'We are unable to authenticate your payment method. Please choose a different payment method and try again.'
              );
            }}
          >
            Fail
          </button>
        </div>
      </Dialog>
    </div>
  );
}
