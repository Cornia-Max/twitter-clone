import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, MINUTE, useNow } from '@/kernel/clock';
import { companies } from '@/world/company';
import { getPlayer } from '@/world/player';
import { toEastern } from '../../engine/business-days';
import { assignEin } from '../../registry/filings';
import { assistantOpen } from '../../registry/irs';
import { sameName } from '../../registry/names';
import { registry } from '../../registry/state';
import { stateCode, STATES } from '../../engine/address';
import { A, useNav } from '../kit/nav';
import { BLUE, IrsFrame, WHITE } from './frame';
import type { Company } from '@/contracts/company';
import type { ReactNode } from 'react';

const STEPS = ['Legal structure', 'Identity', 'Addresses', 'Details', 'EIN confirmation'] as const;
const STRUCTURES: { id: string; label: string; text: string; types: Company['type'][] }[] = [
  {
    id: 'sole',
    label: 'Sole proprietor',
    text: 'One person owns the business, which is not registered as a separate entity.',
    types: ['Sole Proprietorship']
  },
  {
    id: 'llc',
    label: 'Limited liability company (LLC)',
    text: 'Formed under state law. Owned by one or more members.',
    types: ['LLC']
  },
  {
    id: 'corporation',
    label: 'Corporation',
    text: 'Incorporated under state law, including C corporations and public benefit corporations.',
    types: ['C Corporation', 'Public Benefit Corporation']
  }
];
const REASONS = [
  'Started a new business',
  'Hired employee(s)',
  'Banking purposes',
  'Changed type of organization',
  'Purchased active business'
];
const IDLE = 15 * MINUTE;
const INPUT =
  'mt-1 block h-10 w-full border border-[#565c65] bg-white px-2 text-[16px] outline-none focus:outline-4 focus:outline-[#2491ff]';

const Labelled = ({
  label,
  hint,
  children
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <label className='block'>
    {label}
    {hint && <span className='block text-[14px] leading-5 text-[#71767a]'>{hint}</span>}
    {children}
  </label>
);

/** Midnight of the current day in Washington. */
const today = (at: number): number => Math.floor(toEastern(at) / DAY);
const issuedToday = (): boolean =>
  Object.values(registry.get().papers).some(
    (p) => p.einRequestedAt && today(p.einRequestedAt) === today(clock.now())
  );

function Closed(): React.JSX.Element {
  return (
    <>
      <h1 className='my-6 text-[32px] leading-tight font-bold @3xl:text-[40px]'>
        The EIN tool is closed right now
      </h1>
      <p className='mb-3'>You can apply online during these hours, Eastern time:</p>
      <ul className='mb-6 list-disc pl-6'>
        <li>Monday to Friday, 6 a.m. to 1 a.m. the next day</li>
        <li>Saturday, 6 a.m. to 9 p.m.</li>
        <li>Sunday, 6 p.m. to midnight</li>
      </ul>
      <A to='https://www.irs.gov/ein' className='text-[#00599c] underline'>
        Back to Get an employer identification number
      </A>
    </>
  );
}

function Application(): React.JSX.Element {
  const { go } = useNav();
  const me = getPlayer();
  const [waiting] = useState(() =>
    Object.values(companies.get().items)
      .filter((c) => c.incorporatedAt && !c.ein && c.status !== 'dissolved')
      .sort((a, b) => b.filedAt - a.filedAt)
  );
  const guess = waiting[0];
  const [step, setStep] = useState(0);
  const [structure, setStructure] = useState(
    STRUCTURES.find((s) => guess && s.types.includes(guess.type))?.id ?? ''
  );
  const [form, setForm] = useState({
    first: me?.firstName ?? '',
    last: me?.lastName ?? '',
    ssn: '',
    role: false,
    line1: '',
    city: me?.home.city ?? '',
    state: stateCode(me?.home.region ?? '') || 'CA',
    zip: '',
    phone: me?.phone ?? '',
    legalName: guess?.legalName ?? '',
    reason: '',
    started: new Date(guess?.incorporatedAt ?? clock.now()).toISOString().slice(0, 10),
    employees: '0',
    activity: ''
  });
  const [error, setError] = useState('');
  const [ein, setEin] = useState('');
  const [expired, setExpired] = useState(false);
  const last = useRef(clock.now());
  const top = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step) top.current?.scrollIntoView({ block: 'nearest' });
  }, [step]);
  const now = useNow(MINUTE);
  useEffect(() => {
    if (step > 0 && step < 4 && now - last.current > IDLE) setExpired(true);
  }, [now, step]);
  const set = (patch: Partial<typeof form>): void => {
    last.current = clock.now();
    setForm({ ...form, ...patch });
    setError('');
  };
  const text = (
    key: Exclude<keyof typeof form, 'role'>,
    label: string,
    extra: React.ComponentProps<'input'> & { hint?: string } = {}
  ): React.JSX.Element => {
    const { hint, ...input } = extra;
    return (
      <Labelled label={label} hint={hint}>
        <input
          {...input}
          value={form[key]}
          onChange={(event) => set({ [key]: event.target.value })}
          className={INPUT}
        />
      </Labelled>
    );
  };
  const problem = (): string | null => {
    if (step === 0) return structure ? null : 'Select a legal structure.';
    if (step === 1) {
      if (!form.first.trim() || !form.last.trim())
        return 'Enter the first and last name of the responsible party.';
      if (form.ssn.replace(/\D/g, '').length !== 9) return 'Enter a 9-digit number.';
      return form.role ? null : 'Confirm that you are the responsible party.';
    }
    if (step === 2) {
      if (!form.line1.trim() || !form.city.trim() || !/^\d{5}$/.test(form.zip))
        return 'Enter a complete street address with a 5-digit ZIP code. P.O. boxes are not accepted.';
      return form.phone.replace(/\D/g, '').length >= 10 ? null : 'Enter a 10-digit phone number.';
    }
    if (!form.legalName.trim()) return 'Enter the legal name.';
    if (!form.reason) return 'Select why you are requesting an EIN.';
    return form.activity.trim().length >= 3 ? null : 'Describe what the business does.';
  };
  const submit = (): void => {
    const { types } = STRUCTURES.find((s) => s.id === structure)!;
    const company = Object.values(companies.get().items).find(
      (c) =>
        c.status !== 'dissolved' &&
        types.includes(c.type) &&
        (sameName(c.legalName, form.legalName) ||
          c.legalName.toLowerCase() === form.legalName.trim().toLowerCase())
    );
    if (!company?.incorporatedAt)
      return setError(
        'We cannot provide you with an EIN at this time. No registered entity with this legal name and structure was found. Register the business with its state first. Reference number 101.'
      );
    if (company.ein) return setError(`${company.legalName} already has an EIN. Reference number 102.`);
    if (issuedToday())
      return setError(
        'We cannot provide you with an EIN at this time. Only one EIN can be issued to a responsible party per day. Try again tomorrow. Reference number 114.'
      );
    const number = assignEin(company.id, clock.now(), 'irs');
    if (!number) return setError('We cannot provide you with an EIN at this time. Reference number 109.');
    registry.set((s) => {
      if (s.papers[company.id]) s.papers[company.id].einRequestedAt = clock.now();
    });
    setEin(number);
    setStep(4);
  };
  const next = (): void => {
    last.current = clock.now();
    const wrong = problem();
    if (wrong) return setError(wrong);
    setError('');
    if (step === 3) submit();
    else setStep(step + 1);
  };
  if (expired)
    return (
      <>
        <h1 className='my-6 text-[32px] leading-tight font-bold'>Your session has expired</h1>
        <p className='mb-6'>
          For your security, applications end after 15 minutes of inactivity. Nothing was saved.
        </p>
        <button type='button' className={BLUE} onClick={() => go('https://www.irs.gov/ein')}>
          Start over
        </button>
      </>
    );
  return (
    <>
      <h1 className='mt-5 mb-6 text-[32px] leading-tight font-bold @3xl:text-[40px]'>EIN application</h1>
      <ol className='mb-9 grid grid-cols-5 gap-1'>
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? 'step' : undefined}
            className={cn(
              'border-t-8 pt-2 text-[12px] leading-4 @2xl:text-[14px]',
              i < step
                ? 'border-[#162e51] text-[#162e51]'
                : i === step
                  ? 'border-[#00599c] font-bold text-[#00599c]'
                  : 'border-[#a9aeb1] text-[#71767a]'
            )}
          >
            <span className='hidden @2xl:inline'>{label}</span>
            <span className='@2xl:hidden'>{i + 1}</span>
          </li>
        ))}
      </ol>
      <form
        ref={top}
        className='max-w-[620px]'
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <h2 className='mb-4 text-[24px] leading-[26px] font-bold'>
          {step + 1}. {STEPS[step]}
        </h2>
        {error && (
          <p role='alert' className='mb-5 border-l-8 border-[#d54309] bg-[#f4e3db] px-4 py-3'>
            {error}
          </p>
        )}
        {step === 0 && (
          <fieldset>
            <legend className='mb-3'>What type of legal structure is applying for an EIN?</legend>
            {STRUCTURES.map((s) => (
              <label
                key={s.id}
                className={cn(
                  'mb-2 flex cursor-pointer gap-3 rounded border-2 p-3',
                  structure === s.id ? 'border-[#00599c] bg-[#e7f6f8]' : 'border-[#dcdee0]'
                )}
              >
                <input
                  type='radio'
                  name='structure'
                  checked={structure === s.id}
                  onChange={() => (setStructure(s.id), setError(''))}
                  className='mt-1 size-5 accent-[#00599c]'
                />
                <span>
                  <strong className='block'>{s.label}</strong>
                  {s.text}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {step === 1 && (
          <div className='space-y-4'>
            <p>Tell us about the responsible party, the person who controls the entity.</p>
            <div className='grid gap-4 @2xl:grid-cols-2'>
              {text('first', 'First name')}
              {text('last', 'Last name')}
            </div>
            {text('ssn', 'SSN or ITIN', {
              hint: 'Simulation: make up nine digits. Never enter your real number. It is not stored.',
              inputMode: 'numeric',
              maxLength: 11,
              autoComplete: 'off'
            })}
            <label className='flex items-start gap-2'>
              <input
                type='checkbox'
                checked={form.role}
                onChange={(event) => set({ role: event.target.checked })}
                className='mt-1 size-5 accent-[#00599c]'
              />
              I am one of the owners, members, or the sole proprietor of this business.
            </label>
          </div>
        )}
        {step === 2 && (
          <div className='space-y-4'>
            <p>Where is the business physically located?</p>
            {text('line1', 'Street')}
            <div className='grid gap-4 @2xl:grid-cols-[1fr_170px_110px]'>
              {text('city', 'City')}
              <Labelled label='State'>
                <select
                  value={form.state}
                  onChange={(event) => set({ state: event.target.value })}
                  className={INPUT}
                >
                  {STATES.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </Labelled>
              {text('zip', 'ZIP code', { inputMode: 'numeric', maxLength: 5 })}
            </div>
            {text('phone', 'Phone number', { type: 'tel' })}
          </div>
        )}
        {step === 3 && (
          <div className='space-y-4'>
            {text('legalName', 'Legal name of the business', {
              hint: 'Exactly as in the articles of organization or incorporation.'
            })}
            {text('started', 'Date the business started or was acquired', { type: 'date' })}
            <Labelled label='Why is the business requesting an EIN?'>
              <select
                value={form.reason}
                onChange={(event) => set({ reason: event.target.value })}
                className={INPUT}
              >
                <option value=''>Select</option>
                {REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Labelled>
            {text('employees', 'Employees expected in the next 12 months', {
              inputMode: 'numeric',
              maxLength: 6
            })}
            {text('activity', 'What does the business do?')}
          </div>
        )}
        {step === 4 && (
          <div>
            <p className='mb-5 border-l-8 border-[#00a91c] bg-[#ecf3ec] px-4 py-3'>
              <strong>Congratulations! The EIN has been successfully assigned.</strong>
            </p>
            <p className='mb-1'>EIN assigned</p>
            <p className='mb-4 text-[40px] leading-tight font-bold tabular-nums'>{ein}</p>
            <p className='mb-6'>
              Legal name: <strong>{form.legalName}</strong>. Your confirmation letter CP 575 was sent to your
              email. You can use this EIN immediately to open a bank account, apply for business licenses and
              accept payments.
            </p>
            <button type='button' className={BLUE} onClick={() => go('https://www.irs.gov/ein')}>
              Done
            </button>
          </div>
        )}
        {step < 4 && (
          <div className='mt-8 flex gap-3'>
            <button type='submit' className={BLUE}>
              {step === 3 ? 'Submit application' : 'Continue'}
            </button>
            <button
              type='button'
              className={WHITE}
              onClick={() => (step ? (setStep(step - 1), setError('')) : go('https://www.irs.gov/ein'))}
            >
              Back
            </button>
          </div>
        )}
      </form>
    </>
  );
}

export function Assistant(): React.JSX.Element {
  const now = useNow(MINUTE);
  const [started] = useState(() => assistantOpen(clock.now()));
  return <IrsFrame>{started || assistantOpen(now) ? <Application /> : <Closed />}</IrsFrame>;
}
