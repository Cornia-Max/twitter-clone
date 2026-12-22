import { useState } from 'react';
import { Building2, CreditCard, FileText, Landmark, Palette, ShieldCheck, UserRound } from 'lucide-react';
import { brandingPreview } from './branding-preview';
import { useCompany } from '@/world/company';
import { signOut, updateAccount, useAccount } from '@/world/accounts';
import { toast } from '@/os/api';
import { money, usd } from '@/world/money';
import { CARD_FORM, saveTaxForm, taxForms } from '@/world/tax-forms';
import { saveActivation } from '../../engine/account';
import { RATES } from '../../engine/fees';
import { changeMerchant } from '../../engine/state';
import { Button, Field, Input, Radio, Select } from '../kit/controls';
import { ImagePicker } from '../kit/image-picker';
import { Banner, CopyId, Details, PageHead, Panel } from '../kit/layout';
import { A, useNav } from '../kit/nav';
import { addressProblem, homeAddress } from '../../engine/address';
import { AddressFields } from './address-fields';
import { institutionName, useBankAccounts, useBankLabel } from './bank';
import { useDashboard } from './live';
import type { Merchant } from '../../engine/types';

const SECTIONS = [
  {
    id: 'business',
    title: 'Business details',
    text: 'Business information, public details, statement descriptor.',
    icon: Building2
  },
  {
    id: 'payouts',
    title: 'Bank accounts and scheduling',
    text: 'Where and how often you are paid out.',
    icon: Landmark
  },
  {
    id: 'branding',
    title: 'Branding',
    text: 'Logo and colors of Checkout, invoices and emails.',
    icon: Palette
  },
  { id: 'fees', title: 'Plans and fees', text: 'What Stripe charges you.', icon: CreditCard },
  { id: 'tax-forms', title: 'Tax forms', text: 'Your Form 1099-K for every year.', icon: FileText },
  { id: 'account', title: 'Personal details', text: 'Your name, email and sign-in.', icon: UserRound },
  { id: 'status', title: 'Account status', text: 'Capabilities and open requests.', icon: ShieldCheck }
];

function Business({ merchant }: { merchant: Merchant }): React.JSX.Element {
  const { activation: a } = merchant;
  const company = useCompany();
  const [name, setName] = useState(merchant.name);
  const [email, setEmail] = useState(merchant.supportEmail);
  const [phone, setPhone] = useState(a.supportPhone ?? '');
  const [website, setWebsite] = useState(a.website ?? '');
  const [descriptor, setDescriptor] = useState(a.statementDescriptor ?? '');
  const [address, setAddress] = useState(a.address ?? homeAddress());
  const [saved, setSaved] = useState(false);
  const badDescriptor = !!descriptor && !/^(?=.*[A-Za-z])[A-Za-z0-9 .-]{5,22}$/.test(descriptor.trim());
  const touch =
    <T,>(set: (value: T) => void) =>
    (value: T): void => {
      set(value);
      setSaved(false);
    };
  const save = (): void => {
    changeMerchant((m) => {
      m.name = name.trim();
      m.supportEmail = email.trim();
    });
    saveActivation({
      supportPhone: phone.trim(),
      website: website.trim(),
      statementDescriptor: descriptor.trim().toUpperCase(),
      ...(addressProblem(address) ? {} : { address })
    });
    setSaved(true);
  };
  return (
    <div className='max-w-[560px]'>
      <Panel title='Business'>
        <Details
          rows={[
            ['Account ID', <CopyId key='i' id={merchant.id} />],
            ['Legal name', a.legalName ?? '—'],
            ['EIN', a.ein || '—'],
            [
              'Linked company',
              company ? (
                `${company.legalName} (${company.state})`
              ) : (
                <A key='a' to='/atlas'>
                  Start a company with Atlas
                </A>
              )
            ],
            ['Industry', a.industry ?? '—']
          ]}
        />
      </Panel>
      <Panel title='Public details'>
        <div className='space-y-4 pt-3'>
          <Field label='Business name' hint='Shown on Checkout, invoices and receipts.'>
            <Input value={name} onChange={touch(setName)} />
          </Field>
          <Field label='Support email'>
            <Input type='email' value={email} onChange={touch(setEmail)} />
          </Field>
          <Field label='Support phone' optional>
            <Input type='tel' value={phone} onChange={touch(setPhone)} />
          </Field>
          <Field label='Website' optional>
            <Input value={website} onChange={touch(setWebsite)} placeholder='https://example.com' />
          </Field>
          <Field
            label='Statement descriptor'
            error={badDescriptor ? 'Use 5 to 22 letters, digits, spaces, dots or dashes.' : undefined}
          >
            <Input value={descriptor} maxLength={22} onChange={touch(setDescriptor)} className='uppercase' />
          </Field>
          <AddressFields label='Business address' value={address} onChange={touch(setAddress)} />
          <Button
            kind='primary'
            size='medium'
            disabled={!name.trim() || !/^\S+@\S+\.\S+$/.test(email) || badDescriptor || saved}
            onClick={save}
          >
            {saved ? 'Saved' : 'Save'}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
function Payouts({ merchant }: { merchant: Merchant }): React.JSX.Element {
  const accounts = useBankAccounts();
  const label = useBankLabel(merchant.activation.bankAccountId);
  const [editing, setEditing] = useState(false);
  const { payout } = merchant;
  const set = (patch: Partial<Merchant['payout']>): void =>
    changeMerchant((m) => void Object.assign(m.payout, patch));
  return (
    <div className='max-w-[560px]'>
      <Panel
        title='Bank account'
        actions={
          accounts.length > 0 && (
            <Button onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Change'}</Button>
          )
        }
      >
        {editing ? (
          <div className='space-y-2.5 pt-3'>
            {accounts.map((a) => (
              <Radio
                key={a.id}
                boxed
                name='bank'
                checked={merchant.activation.bankAccountId === a.id}
                onSelect={() => saveActivation({ bankAccountId: a.id })}
                label={`${institutionName(a.institution)} ${a.name}`}
                description={`Ending in ${a.number.slice(-4)}`}
              />
            ))}
          </div>
        ) : (
          <p className='py-3 text-[14px]'>
            {merchant.activation.bankAccountId
              ? label
              : 'No bank account yet. Add one when you activate your account.'}
          </p>
        )}
      </Panel>
      <Panel title='Payout schedule'>
        <div className='space-y-2.5 pt-3'>
          <Radio
            boxed
            name='mode'
            checked={payout.interval !== 'manual'}
            onSelect={() => set({ interval: 'daily' })}
            label='Automatic payouts'
            description='Your available balance is sent to your bank on a schedule.'
          />
          <Radio
            boxed
            name='mode'
            checked={payout.interval === 'manual'}
            onSelect={() => set({ interval: 'manual' })}
            label='Manual payouts'
            description='You send payouts yourself from the Balances page.'
          />
          {payout.interval !== 'manual' && (
            <div className='grid grid-cols-2 gap-3 pt-2'>
              <Field label='Interval'>
                <Select
                  value={payout.interval}
                  onChange={(interval) => set({ interval })}
                  options={[
                    { value: 'daily', label: 'Every business day' },
                    { value: 'weekly', label: 'Weekly' },
                    { value: 'monthly', label: 'Monthly' }
                  ]}
                />
              </Field>
              {payout.interval === 'weekly' && (
                <Field label='Day'>
                  <Select
                    value={String(payout.weekday)}
                    onChange={(d) => set({ weekday: Number(d) })}
                    options={WEEKDAYS.map((w, i) => ({ value: String(i + 1), label: w }))}
                  />
                </Field>
              )}
              {payout.interval === 'monthly' && (
                <Field label='Day of the month'>
                  <Select
                    value={String(payout.monthday)}
                    onChange={(d) => set({ monthday: Number(d) })}
                    options={Array.from({ length: 31 }, (_, i) => String(i + 1))}
                  />
                </Field>
              )}
            </div>
          )}
        </div>
        <p className='mt-4 text-[13px] leading-[18px] text-[#6a7383]'>
          Payments become available {merchant.delayDays} business days after they are made. The first payout
          of a new account arrives 7 to 14 days after the first live payment.
        </p>
      </Panel>
    </div>
  );
}

function Branding({ merchant }: { merchant: Merchant }): React.JSX.Element {
  const { branding } = merchant;
  const set = (patch: Partial<Merchant['branding']>): void =>
    changeMerchant((m) => void Object.assign(m.branding, patch));
  const colour = (key: 'color' | 'accent', label: string, hint: string): React.JSX.Element => (
    <Field label={label} hint={hint}>
      <span className='flex items-center gap-2'>
        <input
          type='color'
          aria-label={label}
          value={branding[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          className='h-8 w-10 cursor-pointer rounded-md border border-[#d8dee4] bg-white p-0.5'
        />
        <code className='text-[13px]'>{branding[key].toUpperCase()}</code>
      </span>
    </Field>
  );
  return (
    <div className='grid gap-10 @4xl/page:grid-cols-[300px_1fr]'>
      <div className='space-y-5'>
        <div>
          <p className='mb-1.5 text-[14px] font-medium'>Icon</p>
          <ImagePicker
            side={256}
            url={branding.iconUrl}
            onChange={(iconUrl) => changeMerchant((m) => void (m.branding.iconUrl = iconUrl))}
          />
        </div>
        {colour('color', 'Brand color', 'Background of the payment page.')}
        {colour('accent', 'Accent color', 'Buttons and links.')}
      </div>
      {brandingPreview(merchant)}
    </div>
  );
}

function Personal(): React.JSX.Element | null {
  const account = useAccount('stripe');
  const { go } = useNav();
  const [name, setName] = useState(account?.displayName ?? '');
  if (!account) return null;
  return (
    <div className='max-w-[560px]'>
      <Panel title='Personal details'>
        <div className='space-y-4 pt-3'>
          <Field label='Name'>
            <Input value={name} onChange={setName} />
          </Field>
          <Button
            kind='primary'
            size='medium'
            disabled={!name.trim() || name.trim() === account.displayName}
            onClick={() => updateAccount(account.id, { displayName: name.trim() })}
          >
            Save
          </Button>
        </div>
        <Details
          rows={[
            ['Email', account.email ?? '—'],
            ['Sign-in', account.via === 'google' ? 'Continue with Google' : 'Email and password'],
            ['Role', 'Super Administrator']
          ]}
        />
      </Panel>
      <Panel title='Session'>
        <div className='flex gap-2 pt-3'>
          {account.via !== 'google' && (
            <Button onClick={() => (signOut('stripe'), go('/reset'))}>Reset password</Button>
          )}
          <Button kind='danger' onClick={() => (signOut('stripe'), go('/login', { replace: true }))}>
            Sign out
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function TaxForms(): React.JSX.Element {
  money.use((s) => s.txns.length);
  const forms = taxForms('stripe');
  return (
    <div className='max-w-[560px]'>
      <Panel title='1099 tax forms'>
        <p className='py-3 text-[14px] text-[#596171]'>
          We send you and the IRS a Form 1099-K by January 31 when your customers paid more than{' '}
          {usd(CARD_FORM.cents, { compact: true })} in more than {CARD_FORM.payments} payments in a year.
        </p>
        {forms.length ? (
          <Details
            rows={forms.map((form) => [
              `${form.year} Form ${form.form}`,
              <Button
                key={form.id}
                onClick={() =>
                  void saveTaxForm(form).then((path) =>
                    toast(`Saved as ${path.split('/').at(-1)} in Downloads`)
                  )
                }
              >
                Download
              </Button>
            ])}
          />
        ) : (
          <p className='text-[14px]'>There are no tax forms for this account.</p>
        )}
      </Panel>
    </div>
  );
}

function Fees({ merchant }: { merchant: Merchant }): React.JSX.Element {
  return (
    <div className='max-w-[560px]'>
      <Panel title='Standard pricing'>
        <Details
          rows={[
            [
              'Cards and wallets',
              `${(merchant.percentBps ?? RATES.percentBps) / 100}% + 30¢ per successful charge`
            ],
            ['International cards', '+ 1.5%'],
            ['Billing', '0.7% of billing volume'],
            ['Invoicing', '0.4% per paid invoice'],
            ['Instant payouts', '1.5% of the payout, at least 50¢'],
            ['Disputes', `${usd(RATES.disputeCents)} per dispute`]
          ]}
        />
      </Panel>
    </div>
  );
}

export default function Settings({ section }: { section?: string }): React.JSX.Element {
  const { merchant } = useDashboard();
  const { go } = useNav();
  const known = SECTIONS.find((s) => s.id === section);
  if (!known)
    return (
      <>
        <PageHead title='Settings' />
        <div className='grid gap-2 @2xl/page:grid-cols-2'>
          {SECTIONS.map(({ id, title, text, icon: Icon }) => (
            <button
              key={id}
              type='button'
              onClick={() => go(id === 'status' ? '/account/status' : `/settings/${id}`)}
              className='flex gap-3 rounded-lg p-4 text-left hover:bg-[#f5f6f8]'
            >
              <Icon size={18} className='mt-0.5 shrink-0 text-[#675dff]' />
              <span>
                <span className='block text-[14px] font-semibold text-[#533afd]'>{title}</span>
                <span className='text-[14px] leading-5 text-[#596171]'>{text}</span>
              </span>
            </button>
          ))}
        </div>
      </>
    );
  return (
    <>
      <PageHead title={known.title} crumb={{ label: 'Settings', to: '/settings' }} />
      {merchant.status === 'new' && section === 'business' && (
        <Banner
          title='Your account isn’t activated'
          action={<Button onClick={() => go('/account/onboarding')}>Activate account</Button>}
        >
          Legal details are collected when you activate.
        </Banner>
      )}
      {section === 'business' && <Business merchant={merchant} />}
      {section === 'payouts' && <Payouts merchant={merchant} />}
      {section === 'branding' && <Branding merchant={merchant} />}
      {section === 'fees' && <Fees merchant={merchant} />}
      {section === 'tax-forms' && <TaxForms />}
      {section === 'account' && <Personal />}
    </>
  );
}
