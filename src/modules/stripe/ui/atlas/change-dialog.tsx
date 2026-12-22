import { useState } from 'react';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { speedFee, SPEEDS } from '../../registry/fees';
import { nameProblem } from '../../registry/names';
import { correctFiling, fileChange, filingCost } from '../../registry/filings';
import { unpaidTaxes } from '../../registry/taxes';
import { Button, Checkbox, Field, Select } from '../kit/controls';
import { Banner, Details, Modal } from '../kit/layout';
import { NameField } from './name-field';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Filing } from '../../registry/state';
import type { Speed } from '../../registry/fees';

const SPEED_IDS = Object.keys(SPEEDS) as Speed[];

/** Change of name, end of the company, or another try after a rejection. */
export function ChangeDialog({
  kind,
  company,
  rejected,
  onClose
}: {
  kind: 'amendment' | 'dissolution' | 'correction';
  company: Company;
  rejected?: Filing;
  onClose: () => void;
}): React.JSX.Element {
  const [name, setName] = useState(
    kind === 'correction' ? (rejected?.name ?? '') : kind === 'amendment' ? company.legalName : ''
  );
  const [speed, setSpeed] = useState<Speed>('standard');
  const [source, setSource] = useState<PaySource | null>(null);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const cost =
    kind === 'correction'
      ? rejected?.via === 'state'
        ? speedFee(rejected.speed, rejected.kind)
        : 0
      : filingCost(kind, company, speed);
  const taxes =
    kind === 'dissolution' ? unpaidTaxes(company.id).reduce((sum, t) => sum + t.totalCents, 0) : 0;
  const renames = kind !== 'dissolution';
  const good =
    (cost === 0 || !!source) &&
    (renames
      ? !nameProblem(name, company.type) && (kind === 'correction' || name.trim() !== company.legalName)
      : sure);
  const submit = (): void => {
    const result =
      kind === 'correction'
        ? correctFiling(rejected!.id, name, source ?? undefined)
        : fileChange(kind, company.id, speed, source!, name);
    if (result.ok) onClose();
    else setError(result.message);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={
        { amendment: 'Change company name', dissolution: 'Dissolve company', correction: 'Correct the name' }[
          kind
        ]
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind={kind === 'dissolution' ? 'danger' : 'primary'} disabled={!good} onClick={submit}>
            {kind === 'correction' ? 'Submit again' : 'File with Delaware'}
            {cost > 0 && ` for ${usd(cost)}`}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        {error && <Banner tone='red'>{error}</Banner>}
        {rejected?.reason && kind === 'correction' && <Banner tone='amber'>{rejected.reason}</Banner>}
        {renames && (
          <NameField
            label='New legal name'
            value={name}
            type={company.type}
            except={company.id}
            onChange={setName}
          />
        )}
        {kind === 'dissolution' && (
          <p className='text-[14px] leading-5 text-[#414552]'>
            Dissolving ends {company.legalName} for good. Pay its debts, close its accounts and tell your
            customers first. All franchise taxes must be paid with the filing.
          </p>
        )}
        {kind !== 'correction' && (
          <Field label='Processing' hint={SPEEDS[speed].note}>
            <Select
              value={speed}
              onChange={setSpeed}
              options={SPEED_IDS.map((id) => ({
                value: id,
                label: `${SPEEDS[id].label}${speedFee(id, kind) ? ` (+${usd(speedFee(id, kind))})` : ''}`
              }))}
            />
          </Field>
        )}
        {cost > 0 && (
          <>
            {taxes > 0 && (
              <Details
                rows={[
                  ['Franchise taxes due', usd(taxes)],
                  ['Filing and processing', usd(cost - taxes)]
                ]}
              />
            )}
            <PayWith
              value={source}
              autoSelect
              allowAccounts={false}
              onChange={(s) => (setSource(s), setError(''))}
            />
          </>
        )}
        {kind === 'dissolution' && (
          <Checkbox checked={sure} onChange={setSure} label='I understand that this can’t be undone.' />
        )}
      </div>
    </Modal>
  );
}
