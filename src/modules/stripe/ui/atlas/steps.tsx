import { Plus, Trash2 } from 'lucide-react';
import { newId } from '@/kernel/ids';
import { AddressFields } from '../dashboard/address-fields';
import { INDUSTRIES } from '../dashboard/states';
import { Button, Checkbox, Field, Input, Radio, Select, TextArea } from '../kit/controls';
import { changeDraft, shareLine, typeOf } from './draft';
import { NameField } from './name-field';
import type { AtlasDraft, FounderDraft } from '../../registry/state';

interface StepProps {
  draft: AtlasDraft;
}
const LABEL = 'mb-1.5 text-[14px] leading-5 font-medium';

export function CompanyStep({ draft }: StepProps): React.JSX.Element {
  return (
    <div className='space-y-5'>
      <NameField
        value={draft.legalName}
        type={typeOf(draft)}
        onChange={(legalName) => changeDraft({ legalName })}
        hint={
          draft.structure === 'llc'
            ? 'Must end with LLC or L.L.C.'
            : 'Must end with Inc., Corp. or a similar word.'
        }
      />
      <div>
        <p className={LABEL}>Company structure</p>
        <div className='space-y-2'>
          <Radio
            boxed
            name='structure'
            checked={draft.structure === 'corporation'}
            onSelect={() => changeDraft({ structure: 'corporation' })}
            label='C corporation'
            description='Best if you want to raise money from investors or give employees stock.'
          />
          <Radio
            boxed
            name='structure'
            checked={draft.structure === 'llc'}
            onSelect={() => changeDraft({ structure: 'llc', poolPercent: 0 })}
            label='Limited liability company (LLC)'
            description='Simple to run. Profits are taxed on the members’ own returns.'
          />
        </div>
      </div>
      <Field label='What does the company do?'>
        <TextArea
          value={draft.description}
          maxLength={500}
          placeholder='We make…'
          onChange={(description) => changeDraft({ description })}
        />
      </Field>
      <Field label='Industry'>
        <Select
          value={draft.industry}
          onChange={(industry) => changeDraft({ industry })}
          options={[{ value: '', label: 'Select an industry…' }, ...INDUSTRIES]}
        />
      </Field>
      <Field label='Website or social profile' optional>
        <Input
          value={draft.website}
          placeholder='https://example.com'
          onChange={(website) => changeDraft({ website })}
        />
      </Field>
    </div>
  );
}

export function AddressStep({ draft }: StepProps): React.JSX.Element {
  return (
    <div className='space-y-5'>
      <p className='text-[14px] leading-5 text-[#596171]'>
        The IRS and the State of Delaware send mail here. A home address is fine. Your registered agent in
        Delaware is included.
      </p>
      <AddressFields
        label='Company address'
        value={{
          line1: draft.line1,
          city: draft.city,
          state: draft.state || 'CA',
          zip: draft.zip,
          country: 'US'
        }}
        onChange={({ line1, city, state, zip }) => changeDraft({ line1, city, state, zip })}
      />
      <Field label='Phone number'>
        <Input type='tel' value={draft.phone} onChange={(phone) => changeDraft({ phone })} />
      </Field>
    </div>
  );
}

const editFounder = (draft: AtlasDraft, id: string, patch: Partial<FounderDraft>): void =>
  changeDraft({ founders: draft.founders.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

export function FoundersStep({ draft }: StepProps): React.JSX.Element {
  const { founders } = draft;
  const split = (rows: FounderDraft[]): FounderDraft[] => {
    const part = Math.floor(10_000 / rows.length) / 100;
    return rows.map((f, i) => ({
      ...f,
      percent: i ? part : Number((100 - part * (rows.length - 1)).toFixed(2))
    }));
  };
  return (
    <div className='space-y-4'>
      <p className='text-[14px] leading-5 text-[#596171]'>
        Add everyone who owns part of the company from the start. You can add up to five founders.
      </p>
      {founders.map((f, i) => (
        <div key={f.id} className='rounded-lg p-4 shadow-[0_0_0_1px_#d8dee4]'>
          <p className='mb-3 flex items-center justify-between text-[14px] font-semibold'>
            {f.isPlayer ? 'You' : `Founder ${i + 1}`}
            {!f.isPlayer && (
              <button
                type='button'
                aria-label={`Remove founder ${i + 1}`}
                className='rounded p-1 text-[#6a7383] hover:bg-[#f5f6f8]'
                onClick={() => {
                  const { officers } = draft;
                  const keep = (id: string): string => (id === f.id ? 'me' : id);
                  changeDraft({
                    founders: split(founders.filter((x) => x.id !== f.id)),
                    officers: {
                      president: keep(officers.president),
                      secretary: keep(officers.secretary),
                      treasurer: keep(officers.treasurer)
                    }
                  });
                }}
              >
                <Trash2 size={15} />
              </button>
            )}
          </p>
          <div className='grid gap-3 @xl/page:grid-cols-2'>
            <Field label='Legal name'>
              <Input value={f.name} onChange={(name) => editFounder(draft, f.id, { name })} />
            </Field>
            <Field label='Email'>
              <Input type='email' value={f.email} onChange={(email) => editFounder(draft, f.id, { email })} />
            </Field>
          </div>
        </div>
      ))}
      {founders.length < 5 && (
        <Button
          icon={<Plus size={14} />}
          onClick={() =>
            changeDraft({
              founders: split([
                ...founders,
                {
                  id: newId('fnd'),
                  name: '',
                  email: '',
                  percent: 0,
                  isPlayer: false,
                  title: 'Founder',
                  director: false
                }
              ])
            })
          }
        >
          Add founder
        </Button>
      )}
    </div>
  );
}

export function EquityStep({ draft }: StepProps): React.JSX.Element {
  const corporation = draft.structure === 'corporation';
  return (
    <div className='space-y-5'>
      <p className='text-[14px] leading-5 text-[#596171]'>
        {corporation
          ? 'Your corporation is set up with 10,000,000 authorized shares. Founders buy their shares at $0.00001 each and earn them over four years, with a one-year cliff.'
          : 'Members own the LLC in percentages, written down in the operating agreement.'}
      </p>
      <div className='rounded-lg shadow-[0_0_0_1px_#d8dee4]'>
        {draft.founders.map((f) => (
          <div
            key={f.id}
            className='flex items-center gap-3 border-b border-[#ebeef1] px-4 py-3 last:border-0'
          >
            <div className='min-w-0 flex-1 text-[14px] leading-5'>
              <p className='truncate font-medium'>{f.name || 'Founder'}</p>
              {corporation && <p className='text-[13px] text-[#6a7383]'>{shareLine(draft, f.percent)}</p>}
            </div>
            <div className='w-24'>
              <Input
                type='number'
                min={0}
                max={100}
                aria-label={`Ownership of ${f.name || 'founder'}`}
                suffix='%'
                value={String(f.percent)}
                onChange={(v) =>
                  editFounder(draft, f.id, { percent: Math.min(100, Math.max(0, Number(v) || 0)) })
                }
              />
            </div>
          </div>
        ))}
      </div>
      {corporation && (
        <Field
          label='Shares for future employees'
          hint='Investors usually ask for an option pool. You can also create it later.'
        >
          <Select
            value={String(draft.poolPercent)}
            onChange={(v) => changeDraft({ poolPercent: Number(v) })}
            options={[0, 5, 10, 15, 20].map((n) => ({
              value: String(n),
              label: n ? `${n}% (${(n * 100_000).toLocaleString('en-US')} shares)` : 'No option pool'
            }))}
          />
        </Field>
      )}
    </div>
  );
}

export function OfficersStep({ draft }: StepProps): React.JSX.Element {
  const people = draft.founders.map((f) => ({ value: f.id, label: f.name }));
  return (
    <div className='space-y-5'>
      {draft.structure === 'corporation' && (
        <>
          {(
            [
              ['president', 'President and CEO'],
              ['secretary', 'Secretary'],
              ['treasurer', 'Treasurer']
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <Select
                value={draft.officers[key]}
                onChange={(id) => changeDraft({ officers: { ...draft.officers, [key]: id } })}
                options={people}
              />
            </Field>
          ))}
          <div>
            <p className={LABEL}>Board of directors</p>
            <div className='space-y-2'>
              {draft.founders.map((f) => (
                <Checkbox
                  key={f.id}
                  checked={f.director}
                  onChange={(director) => editFounder(draft, f.id, { director })}
                  label={f.name}
                />
              ))}
            </div>
          </div>
        </>
      )}
      <div>
        <p className={LABEL}>Responsible party</p>
        <p className='mb-3 text-[13px] leading-[18px] text-[#6a7383]'>
          The IRS needs one person who controls the company to issue its EIN. That is you.
        </p>
        <div className='grid gap-3 @xl/page:grid-cols-2'>
          <Field label='Date of birth'>
            <Input type='date' value={draft.birthday} onChange={(birthday) => changeDraft({ birthday })} />
          </Field>
          <Field
            label='Last 4 digits of SSN or ITIN'
            hint='Simulation: make up four digits. Never enter your real number.'
          >
            <Input
              inputMode='numeric'
              maxLength={4}
              value={draft.ssnLast4}
              onChange={(ssnLast4) => changeDraft({ ssnLast4: ssnLast4.replace(/\D/g, '') })}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}
