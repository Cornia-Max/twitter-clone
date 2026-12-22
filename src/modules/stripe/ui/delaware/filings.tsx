import { useState } from 'react';
import { PayWith } from '@/ui/pay-with';
import { useNow } from '@/kernel/clock';
import { companies } from '@/world/company';
import { usd } from '@/world/money';
import { SPEEDS, speedFee, speedLabel } from '../../registry/fees';
import { correctFiling, fileChange, filingCost } from '../../registry/filings';
import { registry } from '../../registry/state';
import { owedOn } from '../../registry/taxes';
import { day, dayTime } from '../kit/format';
import { A, parsePath, useNav } from '../kit/nav';
import { FIELD, Labelled, Notice, PageBody, PRIMARY, SERVICES } from './ecorp-frame';
import type { PaySource } from '@/contracts/money';
import type { Filing } from '../../registry/state';
import type { FilingKind, Speed } from '../../registry/fees';

export const KINDS: Record<FilingKind, string> = {
  formation: 'Formation',
  amendment: 'Certificate of Amendment',
  dissolution: 'Certificate of Dissolution',
  trade_name: 'Business License'
};
const STATUS: Record<Filing['status'], string> = {
  pending: 'In process',
  approved: 'Filed',
  rejected: 'Rejected'
};
const LINK = 'font-semibold text-[#005f85] underline';
const TAXES = 'https://corp.delaware.gov/paytaxes';

export function MyFilings(): React.JSX.Element {
  const now = useNow(60_000);
  const { filings, taxes } = registry.use((s) => ({ filings: s.filings, taxes: s.taxes }));
  const { items } = companies.use((s) => ({ items: s.items }));
  const rows = Object.values(filings).sort((a, b) => b.submittedAt - a.submittedAt);
  const due = Object.values(taxes).filter((t) => t.status === 'open');
  const own = Object.values(items).filter((c) => c.fileNumber);
  return (
    <PageBody title='myEcorp' lead='Everything you filed with the Division of Corporations, and what is due.'>
      <h2 className='mb-3 text-[22px] font-semibold'>Payments due</h2>
      {due.length === 0 && <p className='mb-9 text-[16px]'>Nothing is due.</p>}
      {due.map((t) => (
        <p
          key={t.id}
          className='flex flex-wrap items-center justify-between gap-3 border-b border-black/10 py-3 text-[16px]'
        >
          <span>
            <strong>{items[t.companyId]?.legalName}</strong>
            <br />
            Tax year {t.year}, due {day(t.dueAt - 43_200_000, true)}
          </span>
          <A to={`${TAXES}?file=${items[t.companyId]?.fileNumber}`} className={LINK}>
            Pay {usd(owedOn(t, now).totalCents)}
          </A>
        </p>
      ))}
      <h2 className='mt-9 mb-3 text-[22px] font-semibold'>Your entities</h2>
      {own.length === 0 && <p className='text-[16px]'>No entity is on file for you yet.</p>}
      {own.map((c) => (
        <p
          key={c.id}
          className='flex flex-wrap items-center justify-between gap-3 border-b border-black/10 py-3 text-[16px]'
        >
          <span>
            <strong>{c.legalName}</strong>
            <br />
            File number {c.fileNumber}
          </span>
          {c.type !== 'Sole Proprietorship' && c.status !== 'dissolved' ? (
            <span className='flex gap-5'>
              <A to={`${SERVICES}/amendment?file=${c.fileNumber}`} className={LINK}>
                Change name
              </A>
              <A to={`${SERVICES}/dissolution?file=${c.fileNumber}`} className={LINK}>
                Dissolve
              </A>
            </span>
          ) : (
            c.status === 'dissolved' && 'Dissolved'
          )}
        </p>
      ))}
      <h2 className='mt-9 mb-3 text-[22px] font-semibold'>Submissions</h2>
      {rows.length === 0 && (
        <p className='text-[16px]'>
          You have not filed anything.{' '}
          <A to={`${SERVICES}/filing`} className={LINK}>
            Start a filing
          </A>
        </p>
      )}
      {rows.map((f) => (
        <p
          key={f.id}
          className='grid gap-x-4 border-b border-black/10 py-3 text-[16px] @2xl:grid-cols-[1fr_auto_120px]'
        >
          <A to={`https://icis.corp.delaware.gov/filings/${f.id}`} className={LINK}>
            {f.name}
          </A>
          <span>
            {KINDS[f.kind]}, {day(f.submittedAt, true)}
          </span>
          <strong className={f.status === 'rejected' ? 'text-[#b3261e]' : ''}>{STATUS[f.status]}</strong>
        </p>
      ))}
    </PageBody>
  );
}

export function FilingPage({ id }: { id: string }): React.JSX.Element {
  const { filings } = registry.use((s) => ({ filings: s.filings }));
  const { items } = companies.use((s) => ({ items: s.items }));
  const filing = filings[id];
  const [name, setName] = useState(filing?.name ?? '');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  if (!filing)
    return (
      <PageBody title='Submission not found'>
        <A to={`${SERVICES}/my-filings`} className={LINK}>
          Show your submissions
        </A>
      </PageBody>
    );
  const company = items[filing.companyId];
  const again = filing.via === 'state' ? speedFee(filing.speed, filing.kind) : 0;
  const rows: [string, string][] = [
    ['Submission number', filing.number],
    ['Document', KINDS[filing.kind]],
    ['Entity name', filing.name],
    ['Service', speedLabel(filing.speed)],
    ['Received', dayTime(filing.submittedAt)],
    [filing.status === 'pending' ? 'Expected by' : 'Reviewed', dayTime(filing.decidedAt ?? filing.decidesAt)],
    ['Amount paid', usd(filing.costCents)],
    ...(company?.fileNumber ? [['File number', company.fileNumber] as [string, string]] : [])
  ];
  return (
    <PageBody title={`Submission ${filing.number}`}>
      <Notice tone={filing.status === 'approved' ? 'green' : filing.status === 'rejected' ? 'red' : 'blue'}>
        <strong>{STATUS[filing.status]}.</strong>{' '}
        {filing.status === 'approved'
          ? 'The document is on file. The certificate was sent to you by email.'
          : filing.status === 'rejected'
            ? filing.reason
            : 'A clerk is reviewing your document. You get an email when it is done.'}
      </Notice>
      <dl className='max-w-[640px]'>
        {rows.map(([label, value]) => (
          <div key={label} className='flex gap-4 border-b border-black/10 py-2.5 text-[16px]'>
            <dt className='w-44 shrink-0 text-[#595959]'>{label}</dt>
            <dd className='min-w-0 font-semibold'>{value}</dd>
          </div>
        ))}
      </dl>
      {filing.status === 'rejected' && (
        <form
          className='mt-8 max-w-[640px] space-y-5'
          onSubmit={(event) => {
            event.preventDefault();
            const result = correctFiling(filing.id, name, source ?? undefined);
            setError(result.ok ? '' : result.message);
          }}
        >
          <h2 className='text-[22px] font-semibold'>Correct and resubmit</h2>
          {error && <Notice tone='red'>{error}</Notice>}
          <Labelled label='Entity name'>
            <input value={name} onChange={(event) => setName(event.target.value)} className={FIELD} />
          </Labelled>
          {again > 0 && <PayWith value={source} autoSelect allowAccounts={false} onChange={setSource} />}
          <button type='submit' disabled={!name.trim() || name.trim() === filing.name} className={PRIMARY}>
            Resubmit{again > 0 && ` for ${usd(again)}`}
          </button>
        </form>
      )}
      {filing.status === 'approved' && filing.kind === 'formation' && !company?.ein && (
        <p className='mt-7 text-[16px]'>
          Next, get an Employer Identification Number from the{' '}
          <A to='https://www.irs.gov/ein' className={LINK}>
            IRS
          </A>
          . It is free.
        </p>
      )}
    </PageBody>
  );
}

export function ChangeEntity({ kind }: { kind: 'amendment' | 'dissolution' }): React.JSX.Element {
  const { path, go } = useNav();
  const file = parsePath(path).query.get('file') ?? '';
  const { items } = companies.use((s) => ({ items: s.items }));
  const company = Object.values(items).find((c) => c.fileNumber === file);
  const [name, setName] = useState(company?.legalName ?? '');
  const [speed, setSpeed] = useState<Speed>('standard');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  if (!company)
    return (
      <PageBody title={KINDS[kind]} lead='Choose the entity in your account first.'>
        <A to={`${SERVICES}/my-filings`} className={LINK}>
          Your entities
        </A>
      </PageBody>
    );
  const cost = filingCost(kind, company, speed);
  return (
    <PageBody title={KINDS[kind]} lead={`${company.legalName}, file number ${company.fileNumber}`}>
      {error && <Notice tone='red'>{error}</Notice>}
      <form
        className='max-w-[640px] space-y-6'
        onSubmit={(event) => {
          event.preventDefault();
          if (!source) return setError('Choose how to pay.');
          const result = fileChange(kind, company.id, speed, source, name);
          if (result.ok) go(`https://icis.corp.delaware.gov/filings/${result.filing.id}`, { replace: true });
          else setError(result.message);
        }}
      >
        {kind === 'amendment' ? (
          <Labelled label='New name'>
            <input value={name} onChange={(event) => setName(event.target.value)} className={FIELD} />
          </Labelled>
        ) : (
          <Notice tone='blue'>
            Dissolution ends the entity. All franchise taxes, including those for this year, are collected
            with the filing.
          </Notice>
        )}
        <Labelled label='Service' hint={SPEEDS[speed].note}>
          <select value={speed} onChange={(event) => setSpeed(event.target.value as Speed)} className={FIELD}>
            {(Object.keys(SPEEDS) as Speed[]).map((id) => (
              <option key={id} value={id}>
                {SPEEDS[id].label}
                {speedFee(id, kind) ? ` (+${usd(speedFee(id, kind))})` : ''}
              </option>
            ))}
          </select>
        </Labelled>
        <PayWith value={source} autoSelect allowAccounts={false} onChange={setSource} />
        <button
          type='submit'
          disabled={kind === 'amendment' && (!name.trim() || name.trim() === company.legalName)}
          className={PRIMARY}
        >
          Pay {usd(cost)} and submit
        </button>
      </form>
    </PageBody>
  );
}
