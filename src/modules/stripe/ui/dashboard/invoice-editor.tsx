import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { usd } from '@/world/money';
import { discountOf } from '../../engine/catalog';
import { createInvoice, deleteDraft, finalizeInvoice } from '../../engine/invoices';
import { deliverInvoice } from '../../engine/recipients';
import { flows, stripe } from '../../engine/state';
import { AccountMark } from './account-mark';
import { Button, Field, FIELD, Input, Select, TextArea } from '../kit/controls';
import { day, parseAmount, priceLabel } from '../kit/format';
import { EditorFrame } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { CustomerSelect } from '../pay/customer-select';
import { couponTerms } from './coupons';
import { useDashboard } from './live';
import type { Invoice } from '../../engine/types';

interface Row {
  key: number;
  description: string;
  quantity: string;
  amount: string;
  priceId?: string;
}
let nextKey = 1;
const emptyRow = (): Row => ({ key: nextKey++, description: '', quantity: '1', amount: '' });

export default function InvoiceEditor(): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const { path, go, back } = useNav();
  const { query } = parsePath(path);
  const old = flows.get().invoices[query.get('id') ?? ''];
  const draft: Invoice | undefined = old?.status === 'draft' ? old : undefined;
  const { prices, products, coupons } = stripe.use((s) => ({
    prices: s.prices,
    products: s.products,
    coupons: s.coupons
  }));
  const { customers } = flows.use((s) => ({ customers: s.customers }));
  const [customerId, setCustomer] = useState<string | undefined>(
    draft?.customerId ?? query.get('customer') ?? undefined
  );
  const [rows, setRows] = useState<Row[]>(() =>
    draft
      ? draft.lines.map((l) => ({
          key: nextKey++,
          description: l.description,
          quantity: String(l.quantity),
          amount: String(l.unitCents / 100),
          priceId: l.priceId
        }))
      : [emptyRow()]
  );
  const [memo, setMemo] = useState(draft?.memo ?? '');
  const [dueDays, setDue] = useState('30');
  const [couponId, setCoupon] = useState('');
  const change = (key: number, patch: Partial<Row>): void =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const lines = rows
    .map((r) => ({
      description: r.description.trim(),
      quantity: Math.max(0, Number(r.quantity) || 0),
      unitCents: parseAmount(r.amount) ?? 0,
      priceId: r.priceId
    }))
    .filter((l) => l.description && l.quantity > 0 && l.unitCents > 0);
  const subtotal = lines.reduce((sum, l) => sum + Math.round(l.quantity * l.unitCents), 0);
  const cut = couponId
    ? discountOf(coupons[couponId], subtotal)
    : Math.min(draft?.discountCents ?? 0, subtotal);
  const total = subtotal - cut;
  const good = !!customerId && total >= 50 && total <= 99_999_999;
  const customer = customers[customerId ?? ''];

  const saveDraft = (): Invoice => {
    const made = createInvoice(live, {
      customerId: customerId!,
      lines,
      memo: memo.trim() || undefined,
      dueDays: Number(dueDays),
      discountCents: cut
    });
    if (draft) deleteDraft(draft.id);
    return made;
  };
  const send = (): void => {
    const { id } = saveDraft();
    finalizeInvoice(id);
    deliverInvoice(id);
    go(`/invoices/${id}`, { replace: true });
  };
  return (
    <EditorFrame
      title={draft ? 'Edit invoice' : 'Create invoice'}
      onClose={() => back()}
      actions={
        <>
          <Button
            size='medium'
            className='hidden @xl/page:inline-flex'
            disabled={!good}
            onClick={() => go(`/invoices/${saveDraft().id}`, { replace: true })}
          >
            Save as draft
          </Button>
          <Button kind='primary' size='medium' disabled={!good} onClick={send}>
            Send invoice
          </Button>
        </>
      }
    >
      <div className='flex min-h-full flex-col @5xl/page:flex-row'>
        <div className='w-full shrink-0 space-y-7 p-5 @5xl/page:w-[560px] @5xl/page:p-10'>
          <CustomerSelect live={live} value={customerId} onChange={setCustomer} optional={false} />
          <section>
            <h2 className='mb-3 text-[16px] font-bold'>Items</h2>
            {rows.map((row, i) => (
              <div key={row.key} className='mb-3 rounded-lg p-3 shadow-[0_0_0_1px_#d8dee4]'>
                <div className='flex items-start gap-2'>
                  <div className='flex-1'>
                    <Input
                      list={`items-${row.key}`}
                      aria-label={`Item ${i + 1}`}
                      placeholder='Find or add an item…'
                      value={row.description}
                      onChange={(description) => {
                        const price = Object.values(prices).find(
                          (p) =>
                            p.live === live &&
                            `${products[p.productId]?.name} · ${priceLabel(p)}` === description
                        );
                        change(
                          row.key,
                          price
                            ? {
                                description: products[price.productId].name,
                                amount: String(price.amountCents / 100),
                                priceId: price.id
                              }
                            : { description, priceId: undefined }
                        );
                      }}
                    />
                    <datalist id={`items-${row.key}`}>
                      {Object.values(prices)
                        .filter(
                          (p) =>
                            p.live === live &&
                            p.active &&
                            p.interval !== 'metered' &&
                            products[p.productId]?.active
                        )
                        .map((p) => (
                          <option key={p.id} value={`${products[p.productId].name} · ${priceLabel(p)}`} />
                        ))}
                    </datalist>
                  </div>
                  <button
                    type='button'
                    aria-label='Remove item'
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                    className='grid size-8 place-items-center rounded-md text-[#6a7383] hover:bg-[#f5f6f8] disabled:opacity-40'
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className='mt-2 grid grid-cols-[80px_1fr] gap-2'>
                  <input
                    aria-label='Quantity'
                    inputMode='decimal'
                    value={row.quantity}
                    onChange={(e) => change(row.key, { quantity: e.target.value })}
                    className={`${FIELD} h-8`}
                  />
                  <Input
                    aria-label='Price'
                    inputMode='decimal'
                    prefix='$'
                    suffix='USD'
                    placeholder='0.00'
                    value={row.amount}
                    onChange={(amount) => change(row.key, { amount })}
                  />
                </div>
              </div>
            ))}
            <Button icon={<Plus size={14} />} onClick={() => setRows([...rows, emptyRow()])}>
              Add item
            </Button>
          </section>
          <div className='grid grid-cols-2 gap-3'>
            <Field label='Payment due'>
              <Select
                value={dueDays}
                onChange={setDue}
                options={[
                  ['0', 'Today'],
                  ['1', 'Tomorrow'],
                  ['7', 'In 7 days'],
                  ['14', 'In 14 days'],
                  ['30', 'In 30 days'],
                  ['60', 'In 60 days']
                ].map(([value, label]) => ({ value, label }))}
              />
            </Field>
            <Field label='Discount' optional>
              <Select
                value={couponId}
                onChange={setCoupon}
                options={[
                  { value: '', label: draft?.discountCents ? `Keep ${usd(draft.discountCents)}` : 'None' },
                  ...Object.values(coupons)
                    .filter((c) => c.live === live && c.valid)
                    .map((c) => ({ value: c.id, label: `${c.name} · ${couponTerms(c)}` }))
                ]}
              />
            </Field>
          </div>
          <Field label='Memo' optional hint='Appears on the invoice.'>
            <TextArea
              maxLength={500}
              value={memo}
              onChange={setMemo}
              placeholder='Thanks for your business!'
            />
          </Field>
          <Button
            className='@xl/page:hidden'
            disabled={!good}
            onClick={() => go(`/invoices/${saveDraft().id}`, { replace: true })}
          >
            Save as draft
          </Button>
        </div>
        <div className='flex-1 bg-[#f5f6f8] p-5 @5xl/page:p-10'>
          <p className='mb-4 text-[14px] font-semibold text-[#596171]'>Preview</p>
          <div className='mx-auto max-w-[560px] rounded-lg bg-white p-8 text-[13px] leading-5 shadow-[0_7px_14px_#30313d14,0_3px_6px_#0000000f]'>
            <div className='mb-6 flex items-start justify-between'>
              <h3 className='text-[22px] font-bold'>Invoice</h3>
              <AccountMark merchant={merchant} size={32} />
            </div>
            <p>
              <b>Date due</b> {day(clock.now() + Number(dueDays) * DAY, true)}
            </p>
            <div className='mt-5 grid grid-cols-2 gap-6'>
              <p>
                <b>{merchant.name}</b>
                <br />
                {merchant.supportEmail}
              </p>
              <p>
                <b>Bill to</b>
                <br />
                {customer ? customer.name || customer.email : '—'}
                {customer?.name && (
                  <>
                    <br />
                    {customer.email}
                  </>
                )}
              </p>
            </div>
            <p className='mt-6 text-[17px] font-bold tabular-nums'>
              {usd(total)} due {day(clock.now() + Number(dueDays) * DAY, true)}
            </p>
            {memo.trim() && <p className='mt-2 whitespace-pre-wrap text-[#596171]'>{memo}</p>}
            <div className='mt-6 border-t border-[#353a44] pt-1 tabular-nums'>
              {lines.map((l, i) => (
                <div key={i} className='flex justify-between gap-4 border-b border-[#ebeef1] py-2'>
                  <span className='min-w-0'>
                    {l.description}
                    <span className='block text-[#6a7383]'>
                      {l.quantity} × {usd(l.unitCents)}
                    </span>
                  </span>
                  <span>{usd(Math.round(l.quantity * l.unitCents))}</span>
                </div>
              ))}
              <div className='mt-3 ml-auto w-1/2 min-w-44 space-y-1'>
                <p className='flex justify-between'>
                  Subtotal <span>{usd(subtotal)}</span>
                </p>
                {cut > 0 && (
                  <p className='flex justify-between'>
                    Discount <span>-{usd(cut)}</span>
                  </p>
                )}
                <p className='flex justify-between border-t border-[#ebeef1] pt-1 font-bold'>
                  Amount due <span>{usd(total)}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </EditorFrame>
  );
}
