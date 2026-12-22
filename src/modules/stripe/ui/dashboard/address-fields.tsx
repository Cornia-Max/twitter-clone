import { Field, FIELD, Select } from '../kit/controls';
import { STATES } from './states';
import type { Address } from '../../engine/types';

export const emptyAddress = (state = 'CA', city = ''): Address => ({
  line1: '',
  city,
  state,
  zip: '',
  country: 'US'
});
export const goodAddress = (a?: Address): boolean =>
  !!a?.line1.trim() && !!a.city.trim() && /^\d{5}$/.test(a.zip);

export function AddressFields({
  label,
  value,
  onChange
}: {
  label: string;
  value: Address;
  onChange: (address: Address) => void;
}): React.JSX.Element {
  const input = (key: 'line1' | 'line2' | 'city' | 'zip', placeholder: string): React.JSX.Element => (
    <input
      aria-label={`${label}: ${placeholder}`}
      autoComplete='off'
      placeholder={placeholder}
      inputMode={key === 'zip' ? 'numeric' : undefined}
      maxLength={key === 'zip' ? 5 : 100}
      value={value[key] ?? ''}
      onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      className={`${FIELD} h-8`}
    />
  );
  return (
    <Field label={label}>
      <span className='block space-y-2'>
        {input('line1', 'Address line 1')}
        {input('line2', 'Address line 2')}
        <span className='grid grid-cols-[1fr_1.1fr_72px] gap-2'>
          {input('city', 'City')}
          <Select
            aria-label={`${label}: State`}
            value={value.state}
            onChange={(state) => onChange({ ...value, state })}
            options={STATES.map(([code, name]) => ({ value: code, label: name }))}
          />
          {input('zip', 'ZIP')}
        </span>
      </span>
    </Field>
  );
}
