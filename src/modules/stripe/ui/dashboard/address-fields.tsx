import cn from 'clsx';
import { COUNTRIES, STATES } from '../../engine/address';
import { Field, FIELD, Select } from '../kit/controls';
import type { Address } from '../../engine/types';

export function AddressFields({
  label,
  value,
  onChange
}: {
  label: string;
  value: Address;
  onChange: (address: Address) => void;
}): React.JSX.Element {
  const us = value.country === 'US';
  const input = (
    key: 'line1' | 'line2' | 'city' | 'state' | 'zip',
    placeholder: string
  ): React.JSX.Element => (
    <input
      aria-label={`${label}: ${placeholder}`}
      autoComplete='off'
      placeholder={placeholder}
      inputMode={us && key === 'zip' ? 'numeric' : undefined}
      maxLength={key === 'zip' ? (us ? 5 : 10) : 100}
      value={value[key] ?? ''}
      onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      className={`${FIELD} h-8`}
    />
  );
  return (
    <Field label={label}>
      <span className='block space-y-2'>
        <Select
          aria-label={`${label}: Country`}
          value={value.country}
          onChange={(country) =>
            onChange({ ...value, country, state: country === 'US' ? 'CA' : '', zip: '' })
          }
          options={COUNTRIES}
        />
        {input('line1', 'Address line 1')}
        {input('line2', 'Address line 2')}
        <span className={cn('grid gap-2', us ? 'grid-cols-[1fr_1.1fr_72px]' : 'grid-cols-[1fr_1fr_104px]')}>
          {input('city', 'City')}
          {us ? (
            <Select
              aria-label={`${label}: State`}
              value={value.state}
              onChange={(state) => onChange({ ...value, state })}
              options={STATES.map(([code, name]) => ({ value: code, label: name }))}
            />
          ) : (
            input('state', 'State or region')
          )}
          {input('zip', us ? 'ZIP' : 'Postal code')}
        </span>
      </span>
    </Field>
  );
}
