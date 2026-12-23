import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { COUNTRIES, STATES } from '../../engine/address';
import { postalLabel } from '../../engine/postal';
import { BOX } from './card-box';
import type { Address } from '../../engine/types';

const CELL =
  'h-11 w-full bg-white px-3 text-[16px] text-[#1a1a1a]/90 outline-none placeholder:text-[#1a1a1a]/50 focus:relative focus:z-10 focus:shadow-[0_0_0_1px_#96b8dd,0_0_0_4px_#0096d633]';
const NEXT = 'border-t border-[#e0e0e0]';

/** Where the parcel goes, asked only when the shop sends something. */
export function ShippingAddress({
  value,
  onChange,
  name,
  onName,
  countries
}: {
  value: Address;
  onChange: (next: Address) => void;
  name: string;
  onName: (name: string) => void;
  countries: string[];
}): React.JSX.Element {
  const postal = postalLabel(value.country, true);
  const field = (key: 'line1' | 'line2' | 'city' | 'zip', label: string, last = false): React.JSX.Element => (
    <input
      aria-label={`Shipping: ${label}`}
      value={value[key] ?? ''}
      onChange={(event) => onChange({ ...value, [key]: event.target.value })}
      placeholder={label}
      className={cn(CELL, NEXT, last && 'rounded-b-md')}
    />
  );
  const select = (
    label: string,
    now: string,
    options: { value: string; label: string }[],
    pick: (next: string) => void,
    last = false
  ): React.JSX.Element => (
    <span className='relative block'>
      <select
        aria-label={`Shipping: ${label}`}
        value={now}
        onChange={(event) => pick(event.target.value)}
        className={cn(CELL, NEXT, 'appearance-none', last && 'rounded-b-md')}
      >
        {options.map((one) => (
          <option key={one.value} value={one.value}>
            {one.label}
          </option>
        ))}
      </select>
      <ChevronDown size={16} className='pointer-events-none absolute top-3.5 right-3 text-[#1a1a1a]/60' />
    </span>
  );
  const inUs = value.country === 'US';
  return (
    <div className={BOX}>
      <input
        aria-label='Shipping: Full name'
        value={name}
        onChange={(event) => onName(event.target.value)}
        placeholder='Full name'
        className={cn(CELL, 'rounded-t-md')}
      />
      {select(
        'Country',
        value.country,
        COUNTRIES.filter((one) => countries.includes(one.value)),
        (country) => onChange({ ...value, country, zip: '', state: country === 'US' ? STATES[0][0] : '' })
      )}
      {field('line1', 'Address')}
      {field('line2', 'Apartment, suite, etc. (optional)')}
      {field('city', 'City', !postal && !inUs)}
      {postal && field('zip', postal, !inUs)}
      {inUs &&
        select(
          'State',
          value.state,
          STATES.map(([code, label]) => ({ value: code, label })),
          (state) => onChange({ ...value, state }),
          true
        )}
    </div>
  );
}
