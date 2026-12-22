import cn from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { baseFee, speedFee, SPEEDS } from '../../registry/fees';
import { fileWithState } from '../../registry/filings';
import { LEGAL_ENDINGS, nameProblem } from '../../registry/names';
import { AGENTS } from '../../registry/register';
import { addressLine, addressProblem, COUNTRIES, homeAddress, STATES } from '../../engine/address';
import { INDUSTRIES } from '../dashboard/states';
import { parsePath, useNav } from '../kit/nav';
import { FIELD, Labelled, Notice, PageBody, PRIMARY, SECONDARY, SERVICES } from './ecorp-frame';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Speed } from '../../registry/fees';

const TYPES: { type: Company['type']; title: string; text: string }[] = [
  {
    type: 'C Corporation',
    title: 'Corporation',
    text: 'Certificate of Incorporation. Stockholders, a board and officers.'
  },
  {
    type: 'LLC',
    title: 'Limited Liability Company',
    text: 'Certificate of Formation. Owned by members, few formalities.'
  },
  {
    type: 'Public Benefit Corporation',
    title: 'Public Benefit Corporation',
    text: 'A corporation that also commits to a public benefit.'
  },
  {
    type: 'Sole Proprietorship',
    title: 'Sole Proprietorship',
    text: 'Business license through One Stop. You and the business are the same person.'
  }
];
const STEPS = ['Entity type', 'Document', 'Service and payment'] as const;

/** Certificate of incorporation, certificate of formation or a business license, straight to the state. */
export function FileEntity(): React.JSX.Element {
  const { path, go } = useNav();
  const { query } = parsePath(path);
  const [step, setStep] = useState(0);
  const [type, setType] = useState<Company['type']>('C Corporation');
  const [name, setName] = useState(query.get('name') ?? '');
  const [description, setDescription] = useState('');
  const [sector, setSector] = useState('');
  const [address, setAddress] = useState(homeAddress);
  const [agent, setAgent] = useState(AGENTS[1].name);
  const [shares, setShares] = useState('5000');
  const [speed, setSpeed] = useState<Speed>('standard');
  const [signature, setSignature] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step) form.current?.parentElement?.scrollIntoView();
  }, [step]);
  const us = address.country === 'US';
  const sole = type === 'Sole Proprietorship';
  const corporation = type === 'C Corporation' || type === 'Public Benefit Corporation';
  const kind = sole ? 'trade_name' : 'formation';
  const total = baseFee(kind, type) + (sole ? 0 : speedFee(speed, kind));

  const problem = (): string | null => {
    if (step === 0) return null;
    if (step === 1) {
      const wrong = nameProblem(name, type);
      // The clerk finds restricted words; the form only refuses what it cannot print.
      if (wrong && wrong.kind !== 'restricted') return wrong.text;
      if (description.trim().length < 5) return 'Describe the business.';
      if (!sector) return 'Select an industry.';
      if (addressProblem(address)) return addressProblem(address);
      if (corporation && !(Number(shares) >= 1 && Number(shares) <= 10_000_000_000))
        return 'Enter the number of authorized shares.';
      return signature.trim().toLowerCase() === playerName().toLowerCase()
        ? null
        : `Sign with your full name, ${playerName()}.`;
    }
    return source ? null : 'Choose how to pay.';
  };
  const next = (): void => {
    const wrong = problem();
    if (wrong) return setError(wrong);
    setError('');
    if (step < 2) return setStep(step + 1);
    const result = fileWithState(
      {
        name: name.trim(),
        type,
        description,
        sector,
        address: addressLine(address),
        agent: sole ? '' : agent,
        speed,
        shares: Math.floor(Number(shares))
      },
      source!
    );
    if (result.ok) go(`https://icis.corp.delaware.gov/filings/${result.filing.id}`, { replace: true });
    else setError(result.message);
  };

  return (
    <PageBody title='Electronic Filing' lead={`Step ${step + 1} of 3: ${STEPS[step]}`}>
      {error && <Notice tone='red'>{error}</Notice>}
      <form
        ref={form}
        className='max-w-[720px]'
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        {step === 0 && (
          <fieldset className='space-y-3'>
            <legend className='mb-3 text-[18px] font-semibold'>What would you like to file?</legend>
            {TYPES.map((t) => (
              <label
                key={t.type}
                className={`flex cursor-pointer gap-4 rounded-lg border-[3px] p-4 ${type === t.type ? 'border-[#005f85] bg-[#ebf4f7]' : 'border-[#b0d9ec]'}`}
              >
                <input
                  type='radio'
                  name='type'
                  checked={type === t.type}
                  onChange={() => setType(t.type)}
                  className='mt-1 size-5 accent-[#005f85]'
                />
                <span>
                  <span className='block text-[18px] font-bold'>{t.title}</span>
                  <span className='text-[15px] leading-6 text-[#404040]'>{t.text}</span>
                </span>
                <span className='ml-auto font-semibold'>
                  {usd(baseFee(t.type === 'Sole Proprietorship' ? 'trade_name' : 'formation', t.type))}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {step === 1 && (
          <div className='space-y-5'>
            <Labelled
              label={
                sole
                  ? 'Business name'
                  : `Name of the ${corporation ? 'corporation' : 'limited liability company'}`
              }
              hint={
                sole
                  ? 'The name your customers see.'
                  : `Must contain an ending such as ${LEGAL_ENDINGS[type].slice(0, 3).join(' or ')}`
              }
            >
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                className={FIELD}
              />
            </Labelled>
            <Labelled label='Nature of business'>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={300}
                className={FIELD}
              />
            </Labelled>
            <Labelled label='Industry'>
              <select value={sector} onChange={(event) => setSector(event.target.value)} className={FIELD}>
                <option value=''>Select...</option>
                {INDUSTRIES.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </Labelled>
            <Labelled label='Mailing address'>
              <input
                aria-label='Street address'
                placeholder='Street address'
                value={address.line1}
                onChange={(event) => setAddress({ ...address, line1: event.target.value })}
                className={FIELD}
              />
            </Labelled>
            <select
              aria-label='Country'
              value={address.country}
              onChange={({ target: { value: country } }) =>
                setAddress({ ...address, country, state: country === 'US' ? 'DE' : '', zip: '' })
              }
              className={cn(FIELD, '!mt-2')}
            >
              {COUNTRIES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <div className='!mt-2 grid grid-cols-[1fr_90px_100px] gap-2'>
              <input
                aria-label='City'
                placeholder='City'
                value={address.city}
                onChange={(event) => setAddress({ ...address, city: event.target.value })}
                className={FIELD}
              />
              {us ? (
                <select
                  aria-label='State'
                  value={address.state}
                  onChange={(event) => setAddress({ ...address, state: event.target.value })}
                  className={FIELD}
                >
                  {STATES.map(([code]) => (
                    <option key={code}>{code}</option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label='Region'
                  placeholder='Region'
                  value={address.state}
                  onChange={(event) => setAddress({ ...address, state: event.target.value })}
                  className={FIELD}
                />
              )}
              <input
                aria-label={us ? 'ZIP code' : 'Postal code'}
                placeholder={us ? 'ZIP' : 'Postal code'}
                inputMode={us ? 'numeric' : undefined}
                maxLength={us ? 5 : 10}
                value={address.zip}
                onChange={(event) => setAddress({ ...address, zip: event.target.value })}
                className={FIELD}
              />
            </div>
            {!sole && (
              <Labelled
                label='Registered agent in Delaware'
                hint='Every entity needs one. The agent bills its yearly fee separately, today and every year.'
              >
                <select value={agent} onChange={(event) => setAgent(event.target.value)} className={FIELD}>
                  {AGENTS.map((a) => (
                    <option key={a.name} value={a.name}>
                      {a.name} ({usd(a.yearly)} a year)
                    </option>
                  ))}
                </select>
              </Labelled>
            )}
            {corporation && (
              <Labelled
                label='Total number of authorized shares'
                hint='Franchise tax depends on it: 5,000 shares or fewer cost the minimum. Par value $0.00001.'
              >
                <input
                  inputMode='numeric'
                  value={shares}
                  onChange={(event) => setShares(event.target.value.replace(/\D/g, ''))}
                  className={FIELD}
                />
              </Labelled>
            )}
            <Labelled
              label={
                sole
                  ? 'Signature of the owner'
                  : corporation
                    ? 'Signature of the incorporator'
                    : 'Signature of the authorized person'
              }
              hint='Type your full name.'
            >
              <input
                value={signature}
                onChange={(event) => setSignature(event.target.value)}
                className={`${FIELD} font-serif italic`}
              />
            </Labelled>
          </div>
        )}
        {step === 2 && (
          <div>
            {!sole && (
              <fieldset className='mb-7 space-y-2'>
                <legend className='mb-2 text-[18px] font-semibold'>Service</legend>
                {(Object.keys(SPEEDS) as Speed[]).map((id) => (
                  <label key={id} className='flex cursor-pointer gap-3 border-b border-black/10 py-2.5'>
                    <input
                      type='radio'
                      name='speed'
                      checked={speed === id}
                      onChange={() => setSpeed(id)}
                      className='mt-0.5 size-5 accent-[#005f85]'
                    />
                    <span className='flex-1'>
                      <span className='block font-semibold'>{SPEEDS[id].label}</span>
                      <span className='text-[14px] text-[#595959]'>{SPEEDS[id].note}</span>
                    </span>
                    <span>
                      {speedFee(id, 'formation') ? `+${usd(speedFee(id, 'formation'))}` : 'Included'}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <p className='mb-5 flex justify-between text-[20px] font-bold'>
              Total <span>{usd(total)}</span>
            </p>
            <PayWith
              value={source}
              autoSelect
              allowAccounts={false}
              onChange={(s) => (setSource(s), setError(''))}
            />
          </div>
        )}
        <div className='mt-8 flex flex-wrap gap-3'>
          <button type='submit' className={PRIMARY}>
            {step === 2 ? `Pay ${usd(total)} and submit` : 'Continue'}
          </button>
          <button
            type='button'
            className={SECONDARY}
            onClick={() => (step ? (setStep(step - 1), setError('')) : go(SERVICES))}
          >
            Back
          </button>
        </div>
      </form>
    </PageBody>
  );
}
