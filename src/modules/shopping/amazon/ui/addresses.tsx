import { useState } from 'react';
import cn from 'clsx';
import { MapPin, Plus, X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { getPlayer, playerName } from '@/world/player';
import {
  addressLines,
  allAddresses,
  removeAddress,
  saveAddress,
  useAddress,
  deliverTo
} from '../engine/cart';
import { stateCode } from '../engine/tax';
import css from './amazon.module.css';
import { Button, Field, TextButton } from './kit';
import type { Address } from '../engine/types';

const COUNTRIES: [string, string][] = [
  ['US', 'United States'],
  ['CA', 'Canada'],
  ['MX', 'Mexico'],
  ['BR', 'Brazil'],
  ['GB', 'United Kingdom'],
  ['IE', 'Ireland'],
  ['DE', 'Germany'],
  ['AT', 'Austria'],
  ['CH', 'Switzerland'],
  ['FR', 'France'],
  ['IT', 'Italy'],
  ['ES', 'Spain'],
  ['PT', 'Portugal'],
  ['NL', 'Netherlands'],
  ['BE', 'Belgium'],
  ['SE', 'Sweden'],
  ['NO', 'Norway'],
  ['DK', 'Denmark'],
  ['FI', 'Finland'],
  ['PL', 'Poland'],
  ['TR', 'Turkey'],
  ['AE', 'United Arab Emirates'],
  ['SA', 'Saudi Arabia'],
  ['EG', 'Egypt'],
  ['IN', 'India'],
  ['JP', 'Japan'],
  ['KR', 'South Korea'],
  ['SG', 'Singapore'],
  ['AU', 'Australia'],
  ['NZ', 'New Zealand'],
  ['ZA', 'South Africa'],
  ['NG', 'Nigeria'],
  ['KE', 'Kenya']
];

/** A complete address, or a sentence about what is missing. */
export function AddressForm({
  start,
  onDone,
  action = 'Use this address'
}: {
  start?: Address;
  onDone: () => void;
  action?: string;
}): React.JSX.Element {
  const home = getPlayer()?.home;
  const [form, setForm] = useState<Omit<Address, 'id'>>(
    start ?? {
      name: playerName(),
      line1: '',
      line2: '',
      city: home?.city ?? '',
      region: home?.region ?? '',
      zip: '',
      country: home?.country ?? 'United States',
      countryCode: home?.countryCode ?? 'US',
      phone: getPlayer()?.phone ?? ''
    }
  );
  const [tried, setTried] = useState(false);
  const need = (value: string | undefined, text: string): string | null =>
    tried && !value?.trim() ? text : null;
  const us = form.countryCode === 'US';
  const badZip = us && !/^\d{5}(-\d{4})?$/.test(form.zip.trim());
  const put = (patch: Partial<Address>): void => setForm((f) => ({ ...f, ...patch }));
  return (
    <form
      className='space-y-3'
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (![form.name, form.line1, form.city, form.region].every((v) => v.trim()) || badZip) return;
        saveAddress({
          ...form,
          region: us ? stateCode(form.region) : form.region.trim(),
          ...(start && { id: start.id })
        });
        onDone();
      }}
    >
      <Field label='Country/Region'>
        <select
          value={form.countryCode}
          onChange={(event) => {
            const code = event.target.value;
            put({ countryCode: code, country: COUNTRIES.find(([c]) => c === code)?.[1] ?? form.country });
          }}
          className='h-[36px] w-full rounded-lg border border-[#d5d9d9] bg-[#f0f2f2] px-2.5'
        >
          {!COUNTRIES.some(([code]) => code === form.countryCode) && (
            <option value={form.countryCode}>{form.country}</option>
          )}
          {COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label='Full name (First and Last name)'
        value={form.name}
        autoComplete='off'
        onChange={(e) => put({ name: e.target.value })}
        error={need(form.name, 'Please enter a name.')}
      />
      <Field label='Phone number' value={form.phone} readOnly hint='May be used to assist delivery' />
      <Field
        label='Address'
        placeholder='Street address or P.O. Box'
        value={form.line1}
        autoComplete='off'
        onChange={(e) => put({ line1: e.target.value })}
        error={need(form.line1, 'Please enter an address.')}
      />
      <Field
        label=''
        aria-label='Apartment'
        placeholder='Apt, suite, unit, building, floor, etc.'
        value={form.line2 ?? ''}
        autoComplete='off'
        onChange={(e) => put({ line2: e.target.value })}
      />
      <div className='grid grid-cols-1 gap-3 @md:grid-cols-3'>
        <Field
          label='City'
          value={form.city}
          autoComplete='off'
          onChange={(e) => put({ city: e.target.value })}
          error={need(form.city, 'Please enter a city name.')}
        />
        <Field
          label={us ? 'State' : 'State / Province / Region'}
          value={form.region}
          autoComplete='off'
          onChange={(e) => put({ region: e.target.value })}
          error={need(form.region, 'Please enter a state or region.')}
        />
        <Field
          label={us ? 'ZIP Code' : 'Postal Code'}
          value={form.zip}
          autoComplete='off'
          onChange={(e) => put({ zip: e.target.value })}
          error={tried && badZip ? 'Please enter a valid ZIP code.' : null}
        />
      </div>
      <Field label='Delivery instructions (optional)'>
        <textarea
          rows={2}
          value={form.instructions ?? ''}
          onChange={(e) => put({ instructions: e.target.value.slice(0, 250) })}
          placeholder='Provide details such as building description, a nearby landmark, or other navigation instructions'
          className='w-full rounded-[3px] border border-[#888c8c] p-2 outline-none focus:border-[#007185] focus:shadow-[0_0_0_3px_#c8f3fa]'
        />
      </Field>
      <Button type='submit' className='w-full @md:w-auto'>
        {action}
      </Button>
    </form>
  );
}

/** Addresses to choose from, with a form for a new one. */
export function AddressList({ onChosen }: { onChosen?: () => void }): React.JSX.Element {
  const current = useAddress();
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const all = allAddresses();
  if (editing || !all.length)
    return (
      <div>
        <AddressForm
          {...(editing && editing !== 'new' && { start: editing })}
          onDone={() => {
            setEditing(null);
            onChosen?.();
          }}
        />
        {all.length > 0 && (
          <TextButton className='mt-3' onClick={() => setEditing(null)}>
            Cancel
          </TextButton>
        )}
      </div>
    );
  return (
    <ul className='space-y-2'>
      {all.map((address) => (
        <li
          key={address.id}
          className={cn(
            'rounded-lg border p-3',
            address.id === current?.id ? 'border-[#fbd8b4] bg-[#fcf5ee]' : 'border-[#d5d9d9]'
          )}
        >
          <label className='flex cursor-pointer gap-2.5'>
            <input
              type='radio'
              name='address'
              checked={address.id === current?.id}
              onChange={() => {
                deliverTo(address.id);
                onChosen?.();
              }}
              className='mt-1 accent-[#2162a1]'
            />
            <span className='min-w-0 flex-1'>
              <b>{address.name}</b> {addressLines(address).join(', ')}
              {address.instructions && (
                <span className='block text-[13px] text-[#565959]'>{address.instructions}</span>
              )}
            </span>
          </label>
          <span className='ml-6 flex gap-3 text-[13px]'>
            <TextButton onClick={() => setEditing(address)}>Edit address</TextButton>
            {address.id !== 'home' && (
              <TextButton onClick={() => removeAddress(address.id)}>Remove</TextButton>
            )}
          </span>
        </li>
      ))}
      <li>
        <TextButton className='flex items-center gap-1.5 py-1' onClick={() => setEditing('new')}>
          <Plus size={16} /> Add a new delivery address
        </TextButton>
      </li>
    </ul>
  );
}

export function AddressDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Choose your location'
      className={cn(css.root, '@container max-h-[88cqh] w-[min(440px,94cqw)] overflow-y-auto rounded-lg')}
    >
      <div className='flex items-center justify-between border-b border-[#d5d9d9] bg-[#f0f2f2] px-5 py-3'>
        <b className='flex items-center gap-1.5 text-[16px]'>
          <MapPin size={17} /> Choose your location
        </b>
        <button type='button' aria-label='Close' onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className='p-5'>
        <p className='mb-3 text-[13px] text-[#565959]'>
          Delivery options and delivery speeds may vary for different locations
        </p>
        <AddressList onChosen={onClose} />
      </div>
    </Dialog>
  );
}
