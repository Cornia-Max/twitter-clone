import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { createCustomer } from '../../engine/customers';
import { flows } from '../../engine/state';
import { Button, Field, Input } from '../kit/controls';
import type { Id } from '@/contracts/common';

/** Find a customer by name or email, or add one on the spot. */
export function CustomerSelect({
  live,
  value,
  onChange,
  label = 'Customer',
  optional = true
}: {
  live: boolean;
  value?: Id;
  onChange: (id: Id | undefined) => void;
  label?: string;
  optional?: boolean;
}): React.JSX.Element {
  const { customers } = flows.use((s) => ({ customers: s.customers }));
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const chosen = value ? customers[value] : undefined;
  const q = text.trim().toLowerCase();
  const found = open
    ? Object.values(customers)
        .filter(
          (c) =>
            c.live === live && (!q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
        )
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 6)
    : [];
  if (chosen)
    return (
      <div>
        <p className='mb-1 text-[14px] font-medium text-[#353a44]'>{label}</p>
        <div className='flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[14px] shadow-[0_0_0_1px_#d4dee9]'>
          <span className='min-w-0 flex-1'>
            <span className='block truncate font-medium'>{chosen.name || chosen.email}</span>
            <span className='block truncate text-[13px] text-[#6a7383]'>{chosen.email}</span>
          </span>
          <button
            type='button'
            aria-label='Remove customer'
            onClick={() => onChange(undefined)}
            className='rounded p-1 text-[#6a7383] hover:bg-[#f5f6f8]'
          >
            <X size={14} />
          </button>
        </div>
      </div>
    );
  if (adding) {
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    return (
      <div className='space-y-3 rounded-lg bg-[#f7f8fa] p-3'>
        <Field label='Name'>
          <Input autoFocus value={name} onChange={setName} placeholder='Jane Doe' />
        </Field>
        <Field label='Email'>
          <Input type='email' value={email} onChange={setEmail} placeholder='jane@example.com' />
        </Field>
        <div className='flex justify-end gap-2'>
          <Button onClick={() => setAdding(false)}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!name.trim() || !valid}
            onClick={() => {
              onChange(createCustomer(live, { name: name.trim(), email: email.trim(), country: 'US' }).id);
              setAdding(false);
            }}
          >
            Add customer
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Field label={label} optional={optional}>
        <Input
          role='combobox'
          aria-expanded={open}
          placeholder='Find or add a customer…'
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(v) => (setText(v), setOpen(true))}
        />
      </Field>
      {open && (
        <ul className='mt-1 overflow-hidden rounded-md bg-white py-1 text-[14px] shadow-[0_0_0_1px_#0000000f,0_6px_16px_#30313d24]'>
          <li>
            <button
              type='button'
              onClick={() => {
                if (text.includes('@')) setEmail(text);
                else setName(text);
                setAdding(true);
              }}
              className='flex w-full items-center gap-2 px-3 py-1.5 font-medium text-[#533afd] hover:bg-[#f5f6f8]'
            >
              <Plus size={14} />
              Add new customer
            </button>
          </li>
          {found.map((c) => (
            <li key={c.id}>
              <button
                type='button'
                onClick={() => onChange(c.id)}
                className='flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[#f5f6f8]'
              >
                <span className='min-w-0 flex-1'>
                  <span className='block truncate font-medium'>{c.name || c.email}</span>
                  <span className='block truncate text-[12px] text-[#6a7383]'>{c.email}</span>
                </span>
                {c.id === value && <Check size={14} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
