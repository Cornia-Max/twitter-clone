import { useState } from 'react';
import { usd } from '@/world/money';
import { instantFee } from '../../engine/fees';
import { balance, payOut } from '../../engine/ledger';
import { Button, Field, Input, Radio } from '../kit/controls';
import { parseAmount } from '../kit/format';
import { Banner, Modal } from '../kit/layout';

export function PayoutDialog({
  live,
  bank,
  onClose
}: {
  live: boolean;
  bank: string;
  onClose: () => void;
}): React.JSX.Element {
  const { availableCents } = balance(live);
  const [amount, setAmount] = useState((Math.max(0, availableCents) / 100).toFixed(2));
  const [method, setMethod] = useState<'standard' | 'instant'>('standard');
  const [error, setError] = useState('');
  const cents = parseAmount(amount) ?? 0;
  return (
    <Modal
      open
      onClose={onClose}
      title='Pay out funds'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={cents < 100}
            onClick={() => {
              const result = payOut(live, cents, method);
              if (result.ok) onClose();
              else setError(result.message);
            }}
          >
            Pay out {usd(cents)}
          </Button>
        </>
      }
    >
      {error && <Banner tone='red'>{error}</Banner>}
      <Field label='Amount' hint={`${usd(availableCents)} available`} className='mb-4'>
        <Input
          inputMode='decimal'
          prefix='$'
          suffix='USD'
          value={amount}
          onChange={(v) => (setAmount(v), setError(''))}
        />
      </Field>
      <p className='mb-1.5 text-[14px] font-medium'>Send to</p>
      <p className='mb-4 rounded-md px-2.5 py-1.5 text-[14px] shadow-[0_0_0_1px_#d4dee9]'>{bank}</p>
      <div className='space-y-2'>
        <Radio
          boxed
          name='speed'
          checked={method === 'standard'}
          onSelect={() => setMethod('standard')}
          label='Standard'
          description='Arrives in 1-2 business days. Free.'
        />
        <Radio
          boxed
          name='speed'
          checked={method === 'instant'}
          onSelect={() => setMethod('instant')}
          label='Instant'
          description={`Arrives within 30 minutes. ${usd(instantFee(cents))} fee (1.5%).`}
        />
      </div>
    </Modal>
  );
}
