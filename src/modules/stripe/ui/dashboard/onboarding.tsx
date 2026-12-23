import { useState } from 'react';
import cn from 'clsx';
import { Check, Landmark, Lock } from 'lucide-react';
import { insideOf, isAmerican, recordOf, sheetFor } from '@/world/companies';
import { currentCompany, useCompany } from '@/world/company';
import { player } from '@/world/player';
import { openApp } from '@/os/api';
import { missingSteps, saveActivation, submitApplication } from '../../engine/account';
import { Button, Field, Input, Radio, Select, TextArea } from '../kit/controls';
import { Banner, EditorFrame } from '../kit/layout';
import { useNav } from '../kit/nav';
import { addressLine, addressProblem, homeAddress } from '../../engine/address';
import { AddressFields } from './address-fields';
import { institutionName, useBankAccounts, useBankLabel } from './bank';
import { useDashboard } from './live';
import { INDUSTRIES } from './states';
import type { Activation } from '../../engine/types';
import type { Company } from '@/contracts/company';
import type { Sheet } from '@/world/companies';

const STEPS = [
  'Business type',
  'Business details',
  'Business representative',
  'Products or services',
  'Public details',
  'Bank account',
  'Review and submit'
] as const;
type Step = (typeof STEPS)[number];
type Draft = Partial<Activation>;

const TYPES: { id: Activation['businessType']; label: string; text: string }[] = [
  {
    id: 'individual',
    label: 'Individual or sole proprietorship',
    text: 'You run the business yourself. No registration needed.'
  },
  {
    id: 'llc',
    label: 'Limited liability company (LLC)',
    text: 'Registered with a state, taxed through its members.'
  },
  { id: 'company', label: 'Corporation', text: 'A C corporation or public benefit corporation.' },
  { id: 'non_profit', label: 'Non-profit organization', text: 'Recognized by the IRS as tax exempt.' }
];
/** Stripe asks a company abroad for the number of its own tax office, and takes it only where it has an office itself. */
const abroadOf = (type: Draft['businessType']): Sheet | undefined => {
  const company = currentCompany();
  return company && type !== 'individual' && !isAmerican(company) ? sheetFor(company) : undefined;
};
const descriptorOf = (name: string): string =>
  name
    .replace(/[^A-Za-z0-9 .-]/g, '')
    .toUpperCase()
    .slice(0, 22)
    .trim();

/** What is known already does not have to be typed again. */
function prefill(saved: Draft, company: Company | null, email: string): Draft {
  const me = player.get().me;
  const individual = !company || company.type === 'Sole Proprietorship';
  return {
    businessType: individual ? 'individual' : company.type === 'LLC' ? 'llc' : 'company',
    legalName: company?.legalName ?? (me ? `${me.firstName} ${me.lastName}` : ''),
    ein: company?.ein ?? (company && recordOf(company.id)?.taxNumber) ?? '',
    phone: me?.phone ?? '',
    website: company?.domain ? `https://${company.domain}` : '',
    productDescription: company?.description ?? '',
    firstName: me?.firstName ?? '',
    lastName: me?.lastName ?? '',
    email,
    birthday: me?.birthday ?? '',
    address: homeAddress(),
    homeAddress: homeAddress(),
    statementDescriptor: descriptorOf(company?.name ?? me?.lastName ?? ''),
    supportPhone: me?.phone ?? '',
    ...saved
  };
}

function problemOf(step: Step, d: Draft): string | null {
  const text = (key: keyof Activation): string => String(d[key] ?? '').trim();
  switch (step) {
    case 'Business type': {
      const abroad = abroadOf(d.businessType);
      if (abroad && abroad.cards.stripe !== 'yes') return abroad.cards.text;
      return d.businessType ? null : 'Choose the type of your business.';
    }
    case 'Business details':
      if (!text('legalName')) return 'Enter the legal name of your business.';
      if (abroadOf(d.businessType)) {
        if (text('ein').length < 5) return `Enter the ${abroadOf(d.businessType)!.numbers.taxLong}.`;
      } else if (d.businessType !== 'individual' && !/^\d{2}-?\d{7}$/.test(text('ein')))
        return 'Enter the nine digits of your Employer Identification Number (EIN).';
      if (addressProblem(d.address)) return addressProblem(d.address);
      if (text('phone').replace(/\D/g, '').length < 10) return 'Enter a phone number with area code.';
      return text('industry') ? null : 'Choose an industry.';
    case 'Business representative': {
      if (!text('firstName') || !text('lastName')) return 'Enter the legal first and last name.';
      if (!/^\S+@\S+\.\S+$/.test(text('email'))) return 'Enter a valid email address.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text('birthday'))) return 'Enter the date of birth.';
      if (addressProblem(d.homeAddress)) return addressProblem(d.homeAddress);
      return /^\d{4}$/.test(text('ssnLast4')) ? null : 'Enter four digits.';
    }
    case 'Products or services':
      return text('productDescription').length >= 10
        ? null
        : 'Describe what you sell in at least a sentence.';
    case 'Public details':
      if (!/^(?=.*[A-Za-z])[A-Za-z0-9 .-]{5,22}$/.test(text('statementDescriptor')))
        return 'The statement descriptor needs 5 to 22 characters, with at least one letter.';
      return text('supportPhone').replace(/\D/g, '').length >= 10 ? null : 'Enter a support phone number.';
    case 'Bank account':
      return d.bankAccountId ? null : 'Choose the account that receives your payouts.';
    default:
      return null;
  }
}

function BankChoice({
  value,
  onChange
}: {
  value?: string;
  onChange: (id: string) => void;
}): React.JSX.Element {
  const accounts = useBankAccounts();
  if (!accounts.length)
    return (
      <Banner
        title='You have no bank account yet'
        action={<Button onClick={() => openApp('bank')}>Open the bank app</Button>}
      >
        Stripe pays out to a checking or savings account in your name.
      </Banner>
    );
  return (
    <div className='space-y-2.5'>
      {accounts.map((a) => (
        <Radio
          key={a.id}
          boxed
          name='bank'
          checked={value === a.id}
          onSelect={() => onChange(a.id)}
          label={`${institutionName(a.institution)} ${a.name}`}
          description={`${a.kind === 'savings' ? 'Savings' : 'Checking'} account ending in ${a.number.slice(-4)}`}
        />
      ))}
    </div>
  );
}

function Review({ draft, edit }: { draft: Draft; edit: (step: Step) => void }): React.JSX.Element {
  const bank = useBankLabel(draft.bankAccountId);
  const missing = missingSteps(draft);
  const parts: [Step, string[]][] = [
    ['Business type', [TYPES.find((t) => t.id === draft.businessType)?.label ?? '']],
    [
      'Business details',
      [
        draft.legalName ?? '',
        draft.ein ? `${abroadOf(draft.businessType)?.numbers.tax ?? 'EIN'} ${draft.ein}` : '',
        draft.address ? addressLine(draft.address) : '',
        draft.industry ?? '',
        draft.website ?? ''
      ]
    ],
    [
      'Business representative',
      [
        `${draft.firstName ?? ''} ${draft.lastName ?? ''}`,
        draft.email ?? '',
        draft.birthday ? `Born ${draft.birthday}` : ''
      ]
    ],
    ['Products or services', [draft.productDescription ?? '']],
    ['Public details', [draft.statementDescriptor ?? '', draft.supportPhone ?? '']],
    ['Bank account', [draft.bankAccountId ? bank : '']]
  ];
  return (
    <div>
      {parts.map(([step, lines]) => (
        <div
          key={step}
          className='flex items-start justify-between gap-4 border-b border-[#ebeef1] py-3.5 text-[14px] leading-5'
        >
          <div className='min-w-0'>
            <p className='font-semibold'>{step}</p>
            {missing.includes(step) ? (
              <p className='text-[#c0123c]'>Information missing</p>
            ) : (
              lines.filter(Boolean).map((l, i) => (
                <p key={i} className='text-[#596171]'>
                  {l}
                </p>
              ))
            )}
          </div>
          <Button onClick={() => edit(step)}>Edit</Button>
        </div>
      ))}
    </div>
  );
}

export default function Onboarding(): React.JSX.Element {
  const { merchant } = useDashboard();
  const { go } = useNav();
  const company = useCompany();
  const [draft, setDraft] = useState<Draft>(() =>
    prefill(merchant.activation, company, merchant.supportEmail)
  );
  const [step, setStep] = useState<Step>(
    () => STEPS.find((s) => missingSteps(merchant.activation).includes(s)) ?? 'Review and submit'
  );
  const [error, setError] = useState('');
  const set = (patch: Draft): void => {
    setDraft({ ...draft, ...patch });
    setError('');
  };
  const at = STEPS.indexOf(step);
  const text = (
    key:
      | 'legalName'
      | 'ein'
      | 'phone'
      | 'website'
      | 'firstName'
      | 'lastName'
      | 'email'
      | 'birthday'
      | 'ssnLast4'
      | 'statementDescriptor'
      | 'supportPhone',
    label: string,
    extra: Partial<React.ComponentProps<typeof Input>> & { hint?: string; optional?: boolean } = {}
  ): React.JSX.Element => {
    const { hint, optional, ...input } = extra;
    return (
      <Field label={label} hint={hint} optional={optional}>
        <Input {...input} value={draft[key] ?? ''} onChange={(v) => set({ [key]: v })} />
      </Field>
    );
  };
  const next = (): void => {
    const problem = problemOf(step, draft);
    if (problem) return setError(problem);
    if (step === 'Review and submit') {
      const missing = missingSteps(draft);
      if (missing.length) return setError(`Complete these sections first: ${missing.join(', ')}.`);
      saveActivation(draft);
      submitApplication();
      return go('/account/status', { replace: true });
    }
    saveActivation(draft);
    setStep(STEPS[at + 1]);
  };
  const locked = merchant.status !== 'new' && merchant.status !== 'rejected';

  const abroad = abroadOf(draft.businessType);
  const body: Record<Step, React.ReactNode> = {
    'Business type': (
      <div className='space-y-2.5'>
        {TYPES.map((t) => (
          <Radio
            key={t.id}
            boxed
            name='type'
            checked={draft.businessType === t.id}
            onSelect={() => set({ businessType: t.id })}
            label={t.label}
            description={t.text}
          />
        ))}
        {abroad && abroad.cards.stripe !== 'yes' && (
          <Banner title={`Not available in ${insideOf(abroad)}`}>{abroad.cards.text}</Banner>
        )}
        {(draft.businessType === 'company' || draft.businessType === 'llc') && !company && (
          <Banner
            title='Not registered yet?'
            action={<Button onClick={() => go('/atlas')}>Start with Atlas</Button>}
          >
            Stripe Atlas files the company with Delaware and gets its EIN. You can come back afterwards.
          </Banner>
        )}
      </div>
    ),
    'Business details': (
      <div className='space-y-4'>
        {text('legalName', draft.businessType === 'individual' ? 'Legal name' : 'Legal business name', {
          hint:
            draft.businessType === 'individual' ? undefined : 'Exactly as on your certificate and IRS letter.'
        })}
        {draft.businessType !== 'individual' &&
          (abroad
            ? text('ein', `${abroad.numbers.tax} (${abroad.numbers.taxLong})`)
            : text('ein', 'Employer Identification Number (EIN)', {
                placeholder: '12-3456789',
                inputMode: 'numeric',
                maxLength: 10
              }))}
        <AddressFields
          label='Business address'
          value={draft.address ?? homeAddress()}
          onChange={(address) => set({ address })}
        />
        {text('phone', 'Business phone', { type: 'tel' })}
        <Field label='Industry'>
          <Select
            value={draft.industry ?? ''}
            onChange={(industry) => set({ industry })}
            options={[{ value: '', label: 'Select your industry…' }, ...INDUSTRIES]}
          />
        </Field>
        {text('website', 'Business website', {
          placeholder: 'https://example.com',
          optional: true,
          hint: 'If you have no website, a profile where you sell also works.'
        })}
      </div>
    ),
    'Business representative': (
      <div className='space-y-4'>
        <p className='text-[14px] leading-5 text-[#596171]'>
          Someone who controls the business, usually an owner. Regulation requires Stripe to verify them.
        </p>
        <div className='grid grid-cols-2 gap-2'>
          {text('firstName', 'Legal first name')}
          {text('lastName', 'Legal last name')}
        </div>
        {text('email', 'Email address', { type: 'email' })}
        {text('birthday', 'Date of birth', { type: 'date' })}
        <AddressFields
          label='Home address'
          value={draft.homeAddress ?? homeAddress()}
          onChange={(homeAddress) => set({ homeAddress })}
        />
        {text('ssnLast4', 'Last 4 digits of Social Security number', {
          inputMode: 'numeric',
          maxLength: 4,
          prefix: <Lock size={13} />,
          hint: 'Simulation: make up four digits. Never enter your real number.'
        })}
      </div>
    ),
    'Products or services': (
      <Field
        label='What do you sell?'
        hint='Include who your customers are and when you charge them, for example: “Monthly subscriptions to an app that transcribes meetings for small teams.”'
      >
        <TextArea
          rows={5}
          maxLength={800}
          value={draft.productDescription ?? ''}
          onChange={(productDescription) => set({ productDescription })}
        />
      </Field>
    ),
    'Public details': (
      <div className='space-y-4'>
        {text('statementDescriptor', 'Statement descriptor', {
          maxLength: 22,
          className: 'uppercase',
          hint: 'What customers see on their bank statement. An unclear name causes disputes.'
        })}
        {text('supportPhone', 'Customer support phone number', { type: 'tel' })}
        <div className='rounded-lg bg-[#f5f6f8] p-4 text-[13px]'>
          <p className='mb-2 text-[#6a7383]'>Bank statement preview</p>
          <p className='flex justify-between rounded-md bg-white px-3 py-2 font-mono shadow-[0_0_0_1px_#ebeef1]'>
            {(draft.statementDescriptor || 'YOUR BUSINESS').toUpperCase()} <span>$20.00</span>
          </p>
        </div>
      </div>
    ),
    'Bank account': (
      <BankChoice value={draft.bankAccountId} onChange={(bankAccountId) => set({ bankAccountId })} />
    ),
    'Review and submit': <Review draft={draft} edit={setStep} />
  };

  return (
    <EditorFrame title='Activate your account' onClose={() => go('/dashboard')}>
      <div className='mx-auto flex max-w-[960px] gap-14 p-5 @3xl/page:p-10'>
        <nav aria-label='Steps' className='hidden w-56 shrink-0 @3xl/page:block'>
          {STEPS.map((s, i) => {
            const done =
              i < at || (s !== 'Review and submit' && !missingSteps(merchant.activation).includes(s));
            return (
              <button
                key={s}
                type='button'
                disabled={!done && i > at}
                onClick={() => (setStep(s), setError(''))}
                className={cn(
                  'flex w-full items-center gap-2.5 py-2 text-left text-[14px]',
                  s === step ? 'font-semibold text-[#533afd]' : done ? 'text-[#353a44]' : 'text-[#818da0]'
                )}
              >
                <span
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded-full',
                    done && s !== step
                      ? 'bg-[#675dff] text-white'
                      : s === step
                        ? 'border-[5px] border-[#675dff]'
                        : 'border border-[#c0c8d2]'
                  )}
                >
                  {done && s !== step && <Check size={11} strokeWidth={3} />}
                </span>
                {s}
              </button>
            );
          })}
        </nav>
        <div className='w-full max-w-[520px] min-w-0'>
          {locked ? (
            <Banner
              title='Your information was submitted'
              action={<Button onClick={() => go('/account/status')}>View account status</Button>}
            >
              You can change business details in Settings.
            </Banner>
          ) : (
            <>
              <p className='text-[13px] font-medium text-[#6a7383] @3xl/page:hidden'>
                Step {at + 1} of {STEPS.length}
              </p>
              <h2 className='mb-5 text-[24px] leading-8 font-bold text-[#1a1b25]'>
                {
                  {
                    'Business type': 'Tell us about your business',
                    'Business details': 'Business details',
                    'Business representative': 'Verify you represent this business',
                    'Products or services': 'Describe your products or services',
                    'Public details': 'Add public details for customers',
                    'Bank account': 'Select an account for payouts',
                    'Review and submit': 'Review and submit'
                  }[step]
                }
              </h2>
              {body[step]}
              {error && (
                <p role='alert' className='mt-4 text-[14px] text-[#c0123c]'>
                  {error}
                </p>
              )}
              {step === 'Review and submit' && (
                <p className='mt-4 text-[13px] leading-[18px] text-[#6a7383]'>
                  By submitting, you agree to the Stripe Services Agreement and confirm that the information
                  is complete and correct.
                </p>
              )}
              <div className='mt-6 flex gap-2'>
                <Button
                  kind='primary'
                  size='medium'
                  icon={step === 'Bank account' ? <Landmark size={14} /> : undefined}
                  onClick={next}
                >
                  {step === 'Review and submit' ? 'Agree and submit' : 'Continue'}
                </Button>
                {at > 0 && (
                  <Button size='medium' onClick={() => (setStep(STEPS[at - 1]), setError(''))}>
                    Back
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </EditorFrame>
  );
}
