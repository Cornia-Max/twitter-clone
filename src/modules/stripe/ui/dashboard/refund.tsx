import { useState } from 'react';
import { usd } from '@/world/money';
import { refundable, refundPayment } from '../../engine/payments';
import { Button, Field, Input, Select } from '../kit/controls';
import { parseAmount } from '../kit/format';
import { Banner, Modal } from '../kit/layout';
import type { Payment, Refund } from '../../engine/types';

type Reason = NonNullable<Refund['reason']>;

export function RefundDialog({
  payment,
  onClose
}: {
  payment: Payment;
  onClose: () => void;
}): React.JSX.Element {
  const most = refundable(payment);
  const [amount, setAmount] = useState((most / 100).toFixed(2));
  const [reason, setReason] = useState<Reason | ''>('');
  const [error, setError] = useState('');
  const cents = parseAmount(amount);
  return (
    <Modal
      open
      onClose={onClose}
      title='Refund payment'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!cents || cents > most || !reason}
            onClick={() => {
              const result = refundPayment(payment.id, cents!, reason as Reason);
              if (result.ok) onClose();
              else setError(result.message);
            }}
          >
            Refund {cents ? usd(cents) : ''}
          </Button>
        </>
      }
    >
      <p className='mb-4 text-[14px] leading-5 text-[#596171]'>
        Refunds take 5-10 days to appear on a customer’s statement. Stripe’s fees for the original payment
        won’t be returned.
      </p>
      {error && <Banner tone='red'>{error}</Banner>}
      <Field
        label='Refund'
        className='mb-4'
        error={cents !== null && cents > most ? `You can’t refund more than ${usd(most)}.` : undefined}
      >
        <Input inputMode='decimal' prefix='$' suffix='USD' value={amount} onChange={setAmount} />
      </Field>
      <Field label='Reason'>
        <Select
          value={reason}
          onChange={setReason}
          options={[
            { value: '', label: 'Select a reason' },
            { value: 'duplicate', label: 'Duplicate' },
            { value: 'fraudulent', label: 'Fraudulent' },
            { value: 'requested_by_customer', label: 'Requested by customer' }
          ]}
        />
      </Field>
    </Modal>
  );
}
