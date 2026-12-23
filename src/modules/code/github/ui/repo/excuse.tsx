import { Check } from '../kit';
import type { Excuse } from '../../engine/protection';

const REASONS: [Excuse, string, string][] = [
  [
    'tests',
    "It's used in tests",
    'The secret poses no risk. If anyone finds it, they cannot do any damage or gain access to sensitive information.'
  ],
  ['false_positive', "It's a false positive", 'The detected string is not a secret.'],
  [
    'later',
    "I'll fix it later",
    'The secret is real, I understand the risk, and I will need to revoke it. This will open a security alert and notify admins of this repository.'
  ]
];

/** Why a secret may go in all the same. */
export const ExcusePicker = ({
  value,
  onChange
}: {
  value: Excuse | null;
  onChange: (excuse: Excuse) => void;
}): React.JSX.Element => (
  <div className='grid gap-3'>
    {REASONS.map(([id, label, hint]) => (
      <Check
        key={id}
        type='radio'
        name='excuse'
        checked={value === id}
        onChange={() => onChange(id)}
        label={label}
        hint={hint}
      />
    ))}
  </div>
);
