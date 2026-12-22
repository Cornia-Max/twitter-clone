import { PayWith } from '@/ui/pay-with';
import { money, usd } from '@/world/money';
import { CARD, Field, PAY, Select } from './kit';
import type { PaySource } from '@/contracts/money';

/** Large invoices are paid from an account as often as by card, so both are offered. */
export const Pay = ({
  value,
  onChange
}: {
  value: PaySource | null;
  onChange: (source: PaySource | null) => void;
}): React.JSX.Element => (
  <PayWith
    value={value}
    onChange={onChange}
    autoSelect
    label='Pay with'
    appearance={PAY}
    cardForm={{ appearance: CARD }}
  />
);

/** Where money is paid to: an open account that is not a credit line. */
export function PayoutSelect({
  value,
  onChange
}: {
  value: string;
  onChange: (accountId: string) => void;
}): React.JSX.Element {
  const accounts = Object.values(money.use((s) => s.accounts)).filter(
    (a) => a.status === 'active' && ['checking', 'savings', 'wallet'].includes(a.kind)
  );
  return (
    <Field
      label='Pay out to'
      hint={accounts.length ? undefined : 'You need an open bank account. Open one in the bank app first.'}
    >
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value=''>Choose an account</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({usd(a.balanceCents)})
          </option>
        ))}
      </Select>
    </Field>
  );
}
