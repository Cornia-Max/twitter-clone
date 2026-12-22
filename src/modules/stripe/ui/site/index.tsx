import { useState } from 'react';
import { openApp } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { StripeWordmark } from '../kit/card-mark';
import { Button, Field, Input, TextArea } from '../kit/controls';
import { A, NavProvider, parsePath, useNav } from '../kit/nav';
import { LiveSite } from './live-site';
import type { SurfaceProps } from '@/contracts/module';

const route = (url: string): string => {
  const { host, pathname } = new URL(url);
  if (host === 'dashboard.stripe.com' && /atlas/.test(pathname)) return 'https://dashboard.stripe.com/atlas';
  return url;
};

const RATES = [
  ['Payments', '2.9% + 30¢', 'per successful transaction for domestic cards'],
  ['International cards', '+1.5%', 'for cards issued outside the United States'],
  ['In person', '2.7% + 5¢', 'per tap, dip or swipe'],
  ['Billing', '0.7%', 'of billing volume, pay as you go'],
  ['Invoicing', '0.4%', 'per paid invoice'],
  ['Atlas', '$500', 'to incorporate, one time']
];

/** What matters of the site when the real one is out of reach. */
function Offline(): React.JSX.Element {
  return (
    <div className='light @container h-full overflow-y-auto bg-white font-sans text-[#061b31]'>
      <header className='mx-auto flex h-[76px] max-w-[1248px] items-center gap-6 border-b border-[#e5edf5] px-4'>
        <StripeWordmark width={60} color='#061b31' />
        <A to='/pricing' className='text-[14px] font-medium'>
          Pricing
        </A>
        <A
          to='https://dashboard.stripe.com/login'
          className='ml-auto rounded border border-[#d6d9fc] px-4 py-2 text-[14px] font-medium text-[#533afd]'
        >
          Sign in
        </A>
      </header>
      <main className='mx-auto max-w-[1248px] px-4 py-14'>
        <h1 className='max-w-[760px] text-[34px] leading-[1.15] font-light tracking-[-0.02em] @3xl:text-[48px]'>
          Financial infrastructure to grow your revenue.{' '}
          <span className='text-[#64748d]'>
            Accept payments and implement custom revenue models, from your first transaction to your
            billionth.
          </span>
        </h1>
        <A
          to='https://dashboard.stripe.com/register'
          className='mt-8 inline-block rounded bg-[#533afd] px-6 py-3 text-[16px] font-medium text-white'
        >
          Get started
        </A>
        <dl className='mt-14 grid gap-x-8 gap-y-8 @2xl:grid-cols-2 @4xl:grid-cols-3'>
          {RATES.map(([name, rate, text]) => (
            <div key={name} className='border-t border-[#e5edf5] pt-4'>
              <dt className='text-[14px] font-medium text-[#50617a]'>{name}</dt>
              <dd className='mt-1 text-[26px] font-light'>{rate}</dd>
              <dd className='text-[14px] text-[#64748d]'>{text}</dd>
            </div>
          ))}
        </dl>
        <p className='mt-14 text-[13px] text-[#64748d]'>The full site needs an internet connection.</p>
      </main>
    </div>
  );
}

/** The real form cannot be sent from a mirror, so the message goes by email to the same people. */
function ContactSales({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [company, setCompany] = useState('');
  const [text, setText] = useState('');
  return (
    <Dialog
      open
      onClose={onClose}
      label='Contact sales'
      className='light w-[min(480px,calc(100%-32px))] rounded-lg bg-white p-7 font-sans text-[#061b31] shadow-2xl'
    >
      <h2 className='mb-1 text-[24px] font-light'>Contact our sales team</h2>
      <p className='mb-5 text-[14px] leading-5 text-[#50617a]'>
        Tell us about your business and we’ll answer by email.
      </p>
      <Field label='Company' className='mb-3'>
        <Input value={company} onChange={setCompany} />
      </Field>
      <Field label='How can we help?' className='mb-5'>
        <TextArea rows={4} value={text} onChange={setText} />
      </Field>
      <div className='flex justify-end gap-2'>
        <Button size='medium' onClick={onClose}>
          Back
        </Button>
        <Button
          kind='primary'
          size='medium'
          disabled={!text.trim()}
          onClick={() => {
            onClose();
            openApp(
              'gmail',
              `/compose?${new URLSearchParams({ to: 'sales@stripe.com', subject: `Sales question${company.trim() ? ` from ${company.trim()}` : ''}`, body: text })}`
            );
          }}
        >
          Write email
        </Button>
      </div>
    </Dialog>
  );
}

function Site({ surface }: { surface: SurfaceProps }): React.JSX.Element {
  const { path, go } = useNav();
  const contact = parsePath(path).parts.join('/').endsWith('contact/sales');
  return (
    <div className='relative h-full'>
      <LiveSite surface={surface} home='stripe.com' route={route} offline={<Offline />} />
      {contact && <ContactSales onClose={() => go('/', { replace: true })} />}
    </div>
  );
}

export default function Website(props: SurfaceProps): React.JSX.Element {
  return (
    <NavProvider surface={props}>
      <Site surface={props} />
    </NavProvider>
  );
}
