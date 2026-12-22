import { useState } from 'react';
import { clock } from '@/kernel/clock';
import { PayWith } from '@/ui/pay-with';
import { payInvoice } from '@/world/account-desk/settle';
import { usd } from '@/world/money';
import { Badge, Modal, Note, Outline, Primary } from '../kit/controls';
import { Panel } from '../kit/panel';
import { day } from '../labels';
import type { CustomerFile, CustomerInvoice } from '@/contracts/account-desk';
import type { PaySource } from '@/contracts/money';

function Pay({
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
      <div className='grid gap-4'>
        <PayWith value={source} onChange={setSource} showBalance />
        {error && <Note tone='red'>{error}</Note>}
      </div>
    </Modal>
  );
}

export function Invoices({ file }: { file: CustomerFile }): React.JSX.Element {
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
      {paying && <Pay invoice={paying} actorId={file.actorId} onClose={() => setPaying(null)} />}
    </Panel>
  );
}
