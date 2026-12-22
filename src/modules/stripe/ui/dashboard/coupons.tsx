import { useState } from 'react';
import { usd } from '@/world/money';
import { couponByCode, createCoupon, removeCoupon } from '../../engine/catalog';
import { stripe } from '../../engine/state';
import { Badge, Button, Field, Input, Radio, Select } from '../kit/controls';
import { day, parseAmount } from '../kit/format';
import { Empty, Modal, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { useDashboard } from './live';
import type { Coupon } from '../../engine/types';

export const couponTerms = (c: Pick<Coupon, 'percentOff' | 'amountOff' | 'duration' | 'months'>): string =>
  `${c.percentOff ? `${c.percentOff}% off` : `${usd(c.amountOff ?? 0)} off`} ${{ once: 'once', forever: 'forever', repeating: `for ${c.months ?? 1} months` }[c.duration]}`;

function CouponForm({ live, onClose }: { live: boolean; onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('');
  const [duration, setDuration] = useState<Coupon['duration']>('once');
  const [months, setMonths] = useState('3');
  const [code, setCode] = useState('');
  const [most, setMost] = useState('');
  const percent = Number(value);
  const cents = parseAmount(value);
  const good = kind === 'percent' ? percent > 0 && percent <= 100 : !!cents;
  const clean = code.trim().toUpperCase();
  const taken = !!clean && !!couponByCode(clean, live);
  return (
    <Modal
      open
      onClose={onClose}
      title='Create a coupon'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!good || !name.trim() || taken || (!!clean && !/^[A-Z0-9]{3,40}$/.test(clean))}
            onClick={() => {
              createCoupon(live, {
                name: name.trim(),
                percentOff: kind === 'percent' ? Math.round(percent * 100) / 100 : undefined,
                amountOff: kind === 'amount' ? cents! : undefined,
                duration,
                months: duration === 'repeating' ? Math.max(1, Math.min(36, Number(months) || 1)) : undefined,
                code: clean || undefined,
                maxRedemptions: Number(most) > 0 ? Math.floor(Number(most)) : undefined
              });
              onClose();
            }}
          >
            Create coupon
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field label='Name' hint='This will appear on customers’ receipts and invoices.'>
          <Input autoFocus value={name} onChange={setName} placeholder='First purchase discount' />
        </Field>
        <div className='space-y-2'>
          <p className='text-[14px] font-medium'>Type</p>
          <Radio
            name='kind'
            checked={kind === 'percent'}
            onSelect={() => setKind('percent')}
            label='Percentage discount'
          />
          <Radio
            name='kind'
            checked={kind === 'amount'}
            onSelect={() => setKind('amount')}
            label='Fixed amount discount'
          />
        </div>
        <Field label={kind === 'percent' ? 'Percentage off' : 'Discount amount'}>
          <Input
            inputMode='decimal'
            value={value}
            onChange={setValue}
            prefix={kind === 'amount' ? '$' : undefined}
            suffix={kind === 'percent' ? '%' : 'USD'}
          />
        </Field>
        <Field
          label='Duration'
          hint='For subscriptions and customers, how long the discount lasts once redeemed.'
        >
          <Select
            value={duration}
            onChange={setDuration}
            options={[
              { value: 'once', label: 'Once' },
              { value: 'repeating', label: 'Multiple months' },
              { value: 'forever', label: 'Forever' }
            ]}
          />
        </Field>
        {duration === 'repeating' && (
          <Field label='Number of months'>
            <Input inputMode='numeric' value={months} onChange={setMonths} />
          </Field>
        )}
        <Field
          label='Customer-facing code'
          optional
          hint='Customers type it at checkout. Letters and numbers only.'
          error={taken ? 'An active code with this name already exists.' : undefined}
        >
          <Input
            value={code}
            onChange={setCode}
            placeholder='FRIENDS20'
            className='uppercase placeholder:normal-case'
          />
        </Field>
        <Field label='Limit the number of times it can be redeemed' optional>
          <Input inputMode='numeric' value={most} onChange={setMost} />
        </Field>
      </div>
    </Modal>
  );
}

export function Coupons({ creating }: { creating: boolean }): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const { coupons } = stripe.use((s) => ({ coupons: s.coupons }));
  const rows = Object.values(coupons)
    .filter((c) => c.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <Table
        rows={rows}
        columns={[
          { head: 'Name', cell: (c) => <span className='font-semibold text-[#353a44]'>{c.name}</span> },
          { head: 'Terms', cell: couponTerms },
          { head: 'Code', cell: (c) => (c.code ? <Badge>{c.code}</Badge> : '—') },
          {
            head: 'Redemptions',
            cell: (c) => `${c.timesRedeemed}${c.maxRedemptions ? ` / ${c.maxRedemptions}` : ''}`,
            align: 'right'
          },
          { head: 'Created', cell: (c) => day(c.createdAt), align: 'right', wide: true }
        ]}
        menu={(c) => [{ label: 'Delete coupon', danger: true, onSelect: () => removeCoupon(c.id) }]}
        empty={
          <Empty
            title='Create your first coupon'
            action={
              <Button kind='primary' onClick={() => go('/coupons?create=1')}>
                Create coupon
              </Button>
            }
          >
            Offer a discount on invoices, subscriptions or at checkout.
          </Empty>
        }
      />
      {creating && <CouponForm live={live} onClose={() => go('/coupons', { replace: true })} />}
    </>
  );
}
