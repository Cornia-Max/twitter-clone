import { Download } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { isInstalled, openApp, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { freePath, PHONE } from '@/ui/phone-files';
import { usd } from '@/world/money';
import { me, team } from '../../engine/account';
import { billingDetails, sourceLabel } from '../../engine/billing';
import { day } from '../labels';
import type { Payment } from '@/contracts/compute';

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** Stripe's receipt, on screen and as a file on the phone. */
export function ReceiptDialog({
  payment,
  onClose
}: {
  payment: Payment;
  onClose: () => void;
}): React.JSX.Element {
  const { company, address, taxId } = billingDetails.use((s) => s);
  const account = me();
  const to = [
    company || team.get().name,
    account?.displayName,
    address,
    taxId && `Tax ID ${taxId}`,
    account?.email
  ]
    .filter((line): line is string => !!line)
    .flatMap((line) => line.split('\n'));
  const rows: [string, string][] = [
    ['Receipt number', payment.receiptNumber],
    ['Date paid', day(payment.at)],
    ['Payment method', 'Card']
  ];
  const item = `Spheron credits, ${sourceLabel(payment)}`;
  const total = usd(payment.amountCents);

  const download = async (): Promise<void> => {
    const html = `<!doctype html><meta charset="utf-8"><title>Receipt ${payment.receiptNumber}</title><body style="font:15px/1.6 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#1a1a1a"><h1 style="font-size:24px">Receipt from Spheron</h1><p>${rows.map(([k, v]) => `${k}: ${escape(v)}`).join('<br>')}</p><p><b>Bill to</b><br>${to.map(escape).join('<br>')}</p><table style="width:100%;border-top:1px solid #ddd"><tr><td>${escape(item)}</td><td align="right">${total}</td></tr><tr><td><b>Amount paid</b></td><td align="right"><b>${total}</b></td></tr></table></body>`;
    const path = await freePath(PHONE, `/Download/Receipt-${payment.receiptNumber}.html`);
    await vfs.write(PHONE, path, html);
    toast(
      'Receipt saved to Download',
      isInstalled('files')
        ? {
            label: 'Open',
            run: () => openApp('files', `/?volume=phone&path=${encodeURIComponent('/Download')}`)
          }
        : undefined
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      label={`Receipt ${payment.receiptNumber}`}
      backdropClassName='bg-black/70'
      className='light max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 font-sans text-sm text-[#1a1a1a]'
    >
      <div className='flex items-start justify-between'>
        <h2 className='text-xl font-semibold'>Receipt</h2>
        <BrandLogo brand='spheron' size={34} />
      </div>
      <dl className='mt-4 grid gap-1'>
        {rows.map(([label, value]) => (
          <div key={label} className='flex gap-3'>
            <dt className='w-32 text-[#5f6470]'>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className='mt-6 font-medium'>Bill to</p>
      {to.map((line) => (
        <p key={line} className='text-[#3c4049]'>
          {line}
        </p>
      ))}
      <p className='mt-7 text-xl font-semibold'>
        {total} paid on {day(payment.at)}
      </p>
      <dl className='mt-5 border-t border-[#e3e5ea]'>
        <div className='flex justify-between gap-4 border-b border-[#e3e5ea] py-3'>
          <dt>{item}</dt>
          <dd className='tabular-nums'>{total}</dd>
        </div>
        <div className='flex justify-between py-3 font-semibold'>
          <dt>Amount paid</dt>
          <dd className='tabular-nums'>{total}</dd>
        </div>
      </dl>
      <div className='mt-3 flex justify-end gap-2.5'>
        <button
          type='button'
          onClick={onClose}
          className='h-9 cursor-pointer rounded-md border border-[#d5d8df] px-4 font-medium outline-none focus-visible:ring-2 focus-visible:ring-[#635bff]'
        >
          Close
        </button>
        <button
          type='button'
          onClick={() => void download()}
          className='flex h-9 cursor-pointer items-center gap-2 rounded-md bg-[#635bff] px-4 font-medium text-white outline-none hover:bg-[#5348f0] focus-visible:ring-2 focus-visible:ring-[#635bff] focus-visible:ring-offset-2'
        >
          <Download aria-hidden size={14} /> Download
        </button>
      </div>
    </Dialog>
  );
}
