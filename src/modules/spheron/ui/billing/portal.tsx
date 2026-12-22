import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { describeSource } from '@/ui/pay-with';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { isEmail, me, SERVICE } from '../../engine/account';
import { billingDetails, deposits } from '../../engine/billing';
import { day } from '../labels';
import { ReceiptDialog } from './receipt';
import type { Payment } from '@/contracts/compute';

const input =
  'w-full rounded-md border border-[#d5d8df] bg-white px-3 py-2 text-sm outline-none focus:border-[#635bff] focus:ring-1 focus:ring-[#635bff]';

/** The customer portal Stripe hosts for Spheron: billing information, the saved card and past invoices. */
export function StripePortal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const saved = billingDetails.use((s) => s);
  const [form, setForm] = useState({ ...saved, invoiceEmail: saved.invoiceEmail || (me()?.email ?? '') });
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Payment | null>(null);
  const card = useMethodOnFile(SERVICE);
  const invoices = deposits().filter((p) => p.status === 'paid' && p.kind !== 'sla_credit');
  const set = (field: keyof typeof form, value: string): void => setForm((f) => ({ ...f, [field]: value }));
  const save = (): void => {
    if (form.invoiceEmail && !isEmail(form.invoiceEmail)) return setError('Enter a valid email address.');
    billingDetails.set(() => ({
      company: form.company.trim(),
      address: form.address.trim(),
      taxId: form.taxId.trim(),
      invoiceEmail: form.invoiceEmail.trim()
    }));
    setError(null);
    toast('Billing information saved');
  };
  return (
    <Dialog
      open
      fullScreenOnNarrow
      onClose={onClose}
      label='Billing portal'
      backdropClassName='bg-black/70'
      className='light @container max-h-full w-full max-w-[860px]! overflow-y-auto bg-white font-sans text-sm text-[#1a1a1a] @2xl:rounded-xl'
    >
      <div className='grid min-h-full @2xl:grid-cols-[250px_minmax(0,1fr)]'>
        <aside className='bg-[#0a0d1a] p-6 text-white'>
          <BrandLogo brand='spheron' size={32} />
          <p className='mt-4 text-[17px] leading-6 font-medium'>
            Spheron AI partners with Stripe for simplified billing.
          </p>
          <button
            type='button'
            onClick={onClose}
            className='mt-5 flex cursor-pointer items-center gap-2 text-white/80 outline-none hover:text-white focus-visible:underline'
          >
            <ArrowLeft aria-hidden size={15} /> Return to Spheron AI
          </button>
          <p className='mt-8 hidden text-xs text-white/50 @2xl:block'>Powered by Stripe</p>
        </aside>
        <div className='grid content-start gap-8 p-6 @2xl:p-8'>
          <section>
            <h2 className='border-b border-[#e3e5ea] pb-2 text-xs font-semibold tracking-wide text-[#5f6470] uppercase'>
              Payment method
            </h2>
            <p className='mt-3'>
              {card
                ? (describeSource(card)?.title ?? 'Card')
                : 'No payment method. Save a card on the billing page.'}
            </p>
          </section>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <h2 className='border-b border-[#e3e5ea] pb-2 text-xs font-semibold tracking-wide text-[#5f6470] uppercase'>
              Billing information
            </h2>
            <div className='mt-4 grid gap-4'>
              <label className='grid gap-1.5'>
                Company
                <input
                  className={input}
                  value={form.company}
                  onChange={(event) => set('company', event.target.value)}
                />
              </label>
              <label className='grid gap-1.5'>
                Address
                <textarea
                  rows={3}
                  className={input}
                  value={form.address}
                  onChange={(event) => set('address', event.target.value)}
                />
              </label>
              <div className='grid gap-4 @xl:grid-cols-2'>
                <label className='grid gap-1.5'>
                  Tax ID
                  <input
                    className={input}
                    value={form.taxId}
                    onChange={(event) => set('taxId', event.target.value)}
                  />
                </label>
                <label className='grid gap-1.5'>
                  Invoice email
                  <input
                    type='email'
                    className={input}
                    value={form.invoiceEmail}
                    onChange={(event) => set('invoiceEmail', event.target.value)}
                  />
                </label>
              </div>
              {error && (
                <p role='alert' className='text-[#b3261e]'>
                  {error}
                </p>
              )}
              <button
                type='submit'
                className='h-9 w-fit cursor-pointer rounded-md bg-[#635bff] px-4 font-medium text-white outline-none hover:bg-[#5348f0] focus-visible:ring-2 focus-visible:ring-[#635bff] focus-visible:ring-offset-2'
              >
                Save
              </button>
            </div>
          </form>
          <section>
            <h2 className='border-b border-[#e3e5ea] pb-2 text-xs font-semibold tracking-wide text-[#5f6470] uppercase'>
              Invoice history
            </h2>
            {invoices.length ? (
              <ul>
                {invoices.map((p) => (
                  <li key={p.id} className='flex items-center gap-4 border-b border-[#f0f1f4] py-2.5'>
                    <button
                      type='button'
                      onClick={() => setReceipt(p)}
                      className='cursor-pointer text-[#635bff] outline-none hover:underline focus-visible:underline'
                    >
                      {day(p.at)}
                    </button>
                    <span className='tabular-nums'>{usd(p.amountCents)}</span>
                    <span className='rounded bg-[#d7f7c2] px-1.5 text-xs text-[#05690d]'>Paid</span>
                    <span className='ml-auto truncate text-[#5f6470]'>{p.receiptNumber}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className='mt-3 text-[#5f6470]'>No invoices yet.</p>
            )}
          </section>
        </div>
      </div>
      {receipt && <ReceiptDialog payment={receipt} onClose={() => setReceipt(null)} />}
    </Dialog>
  );
}
