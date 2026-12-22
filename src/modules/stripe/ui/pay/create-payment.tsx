import { useState } from 'react';
import { usd } from '@/world/money';
import { chargeCard } from '../../engine/charge';
import { flows } from '../../engine/state';
import { Button, Field, Input } from '../kit/controls';
import { parseAmount } from '../kit/format';
import { Banner, Modal } from '../kit/layout';
import { useNav } from '../kit/nav';
import { CustomerSelect } from './customer-select';
import { MethodPicker, testChoice } from './method-picker';
import type { Id } from '@/contracts/common';
import type { Chosen } from './method-picker';

/** Amount, customer and card. Shared by the dashboard's dialog and the phone app. */
export function useCharge(live: boolean, startCustomer?: Id) {
  const [amount, setAmount] = useState('');
  const [customerId, setCustomerId] = useState<Id | undefined>(startCustomer);
  const [description, setDescription] = useState('');
  const [chosen, setChosen] = useState<Chosen | null>(live ? null : testChoice('pm_card_visa'));
  const [error, setError] = useState('');
  const cents = parseAmount(amount);
  const submit = (): Id | null => {
    if (cents === null || cents < 50) return (setError('Amount must be at least $0.50.'), null);
    if (cents > 99_999_999) return (setError('Amount must be no more than $999,999.99.'), null);
    if (!chosen) return (setError('Choose a card.'), null);
    const customer = customerId ? flows.get().customers[customerId] : undefined;
    const payment = chargeCard({ live, amountCents: cents, description, customer, ...chosen });
    if (payment.status !== 'succeeded')
      return (setError(payment.failure?.message ?? 'Your card was declined.'), null);
    return payment.id;
  };
  const fields = (
    <div className='space-y-4'>
      {error && (
        <Banner tone='red' title='The payment didn’t go through'>
          {error}
        </Banner>
      )}
      <Field label='Amount'>
        <Input
          autoFocus
          inputMode='decimal'
          prefix='$'
          suffix='USD'
          placeholder='0.00'
          value={amount}
          onChange={(v) => (setAmount(v), setError(''))}
        />
      </Field>
      <CustomerSelect live={live} value={customerId} onChange={setCustomerId} />
      <div>
        <p className='mb-1.5 text-[14px] font-medium'>Payment method</p>
        <MethodPicker
          key={customerId ?? 'none'}
          live={live}
          customerId={customerId}
          onChange={(c) => (setChosen(c), setError(''))}
        />
        {live && (
          <p className='mt-2 text-[12px] leading-4 text-[#6a7383]'>
            Only charge a saved card with the customer’s permission. Unexpected charges are often disputed.
          </p>
        )}
      </div>
      <Field label='Statement description' optional>
        <Input
          maxLength={120}
          placeholder='What this payment is for'
          value={description}
          onChange={setDescription}
        />
      </Field>
    </div>
  );
  return {
    fields,
    submit,
    ready: !!cents && !!chosen,
    label: cents ? `Charge ${usd(cents)}` : 'Create payment'
  };
}

export function CreatePayment({
  live,
  customerId,
  onClose
}: {
  live: boolean;
  customerId?: Id;
  onClose: () => void;
}): React.JSX.Element {
  const { go } = useNav();
  const { fields, submit, ready, label } = useCharge(live, customerId);
  return (
    <Modal
      open
      onClose={onClose}
      title='Create a payment'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!ready}
            onClick={() => {
              const id = submit();
              if (id) go(`/payments/${id}`);
            }}
          >
            {label}
          </Button>
        </>
      }
    >
      {fields}
    </Modal>
  );
}
