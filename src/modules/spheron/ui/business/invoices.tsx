import { useState } from 'react';
import { clock } from '@/kernel/clock';
import { describeSource, PayWith } from '@/ui/pay-with';
import { setAutopay } from '@/world/account-desk/bills';
import { payInvoice } from '@/world/account-desk/settle';
import { usd } from '@/world/money';
import { Badge, Modal, Note, Outline, Primary } from '../kit/controls';
import { Panel } from '../kit/panel';
import { day } from '../labels';
import type { CustomerFile, CustomerInvoice } from '@/contracts/account-desk';
import type { PaySource } from '@/contracts/money';

export function Pay({
  invoice,
  actorId,
  onClose
}: {
  invoice: CustomerInvoice;
  actorId: string;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pay = (): void => {
    if (!source) return;
    const paid = payInvoice(actorId, invoice.id, source);
    if (paid.ok) onClose();
    else setError(paid.message);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Pay ${usd(invoice.amountCents)}`}
      hint={`${invoice.number}, ${invoice.text}`}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary icon={null} disabled={!source} onClick={pay}>
            Pay {usd(invoice.amountCents)}
          </Primary>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <PayWith value={source} onChange={setSource} showBalance />
        {error && <Note tone='red'>{error}</Note>}
      </div>
    </Modal>
  );
}

function AutoPay({ file, onClose }: { file: CustomerFile; onClose: () => void }): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(file.autopay ?? null);
  const set = (next: PaySource | undefined): void => {
    setAutopay(file.actorId, next);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='AutoPay'
      hint='Every invoice is paid on the day it is due. Deposits you always pay yourself.'
      footer={
        <>
          {file.autopay && (
            <Outline className='h-9' onClick={() => set(undefined)}>
              Turn off
            </Outline>
          )}
          <Primary icon={null} disabled={!source} onClick={() => source && set(source)}>
            Save
          </Primary>
        </>
      }
    >
      <PayWith value={source} onChange={setSource} showBalance />
    </Modal>
  );
}

export function Invoices({ file }: { file: CustomerFile }): React.JSX.Element {
  const [choosing, setChoosing] = useState(false);
  const from = file.autopay && describeSource(file.autopay);
  const [paying, setPaying] = useState<CustomerInvoice | null>(null);
  return (
    <Panel className='p-5'>
      <ul className='divide-y divide-(--hair)'>
        {[...file.invoices].reverse().map((one) => {
          const late = one.status === 'open' && one.dueAt < clock.now();
          return (
            <li
              key={one.id}
              className='flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0'
            >
              <div className='min-w-0 flex-1 basis-52'>
                <p className='text-[14px]'>{one.text}</p>
                <p className='mt-0.5 text-xs text-(--muted)'>
                  {one.number},{' '}
                  {one.status === 'open' ? `due ${day(one.dueAt)}` : day(one.paidAt ?? one.issuedAt)}
                </p>
              </div>
              <span className='font-mono text-[15px]'>{usd(one.amountCents)}</span>
              {one.status === 'open' ? (
                <Primary icon={null} onClick={() => setPaying(one)}>
                  {late ? 'Pay now' : 'Pay'}
                </Primary>
              ) : (
                <Badge tone={one.status === 'paid' ? 'green' : 'grey'}>{one.status}</Badge>
              )}
            </li>
          );
        })}
      </ul>
      <div className='mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-(--hair) pt-4'>
        <p className='min-w-0 flex-1 text-[13px] text-(--soft)'>
          {from ? `AutoPay is on: ${from.title}` : 'AutoPay is off'}
        </p>
        <Outline className='h-9' onClick={() => setChoosing(true)}>
          {from ? 'Change' : 'Turn on AutoPay'}
        </Outline>
      </div>
      {choosing && <AutoPay file={file} onClose={() => setChoosing(false)} />}
      {paying && <Pay invoice={paying} actorId={file.actorId} onClose={() => setPaying(null)} />}
    </Panel>
  );
}
