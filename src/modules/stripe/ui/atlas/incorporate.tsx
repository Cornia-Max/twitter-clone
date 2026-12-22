import { addressLine } from '../../engine/address';
import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Check, FileText, Lock } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { bylaws, certificate, stockAgreement } from '../../registry/documents';
import { ATLAS_FEE, fileWithAtlas, PAR_CENTS } from '../../registry/filings';
import { AGENTS } from '../../registry/register';
import { registry } from '../../registry/state';
import { Button, Field, Input } from '../kit/controls';
import { Banner, EditorFrame } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { AUTHORIZED, changeDraft, newDraft, problemOf, shareLine, STEPS, typeOf } from './draft';
import { AddressStep, CompanyStep, EquityStep, FoundersStep, OfficersStep } from './steps';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { AtlasDraft, CompanyPapers } from '../../registry/state';
import type { Step } from './draft';

const HEADLINES: Record<Step, string> = {
  Company: 'Tell us about your company',
  Address: 'Where is your company located?',
  Founders: 'Who are the founders?',
  Equity: 'Divide ownership',
  Officers: 'Assign roles',
  'Review and sign': 'Review and sign your documents',
  Payment: 'Pay and incorporate'
};

/** The documents as they will read, before the state has numbered them. */
function documentsOf(d: AtlasDraft): { name: string; url: string }[] {
  const type = typeOf(d);
  const company: Company = {
    id: 'draft',
    name: d.legalName,
    legalName: d.legalName,
    type,
    state: 'Delaware',
    status: 'filing',
    sector: d.industry,
    description: d.description,
    filedAt: 0,
    fileNumber: 'pending',
    sharesAuthorized: AUTHORIZED,
    holders: d.founders.map((f) => ({
      name: f.name,
      shares: Math.round((8_000_000 * f.percent) / 100),
      class: 'common'
    }))
  };
  const papers: CompanyPapers = {
    companyId: 'draft',
    via: 'atlas',
    registeredAgent: AGENTS[0].name,
    parCents: PAR_CENTS
  };
  return [
    certificate(company, papers),
    bylaws(company, papers),
    ...(type === 'LLC' ? [] : [stockAgreement(company)])
  ];
}

function Sign({ draft }: { draft: AtlasDraft }): React.JSX.Element {
  const rows: [Step, string][] = [
    ['Company', `${draft.legalName}, a Delaware ${draft.structure === 'llc' ? 'LLC' : 'C corporation'}`],
    ['Address', addressLine({ ...draft, country: draft.country ?? 'US' })],
    ['Founders', draft.founders.map((f) => f.name).join(', ')],
    [
      'Equity',
      draft.founders
        .map((f) =>
          draft.structure === 'llc' ? `${f.name} ${f.percent}%` : `${f.name}: ${shareLine(draft, f.percent)}`
        )
        .join('; ')
    ]
  ];
  return (
    <div>
      <dl className='mb-6 rounded-lg shadow-[0_0_0_1px_#d8dee4]'>
        {rows.map(([step, text]) => (
          <div
            key={step}
            className='flex items-start gap-3 border-b border-[#ebeef1] px-4 py-3 text-[14px] leading-5 last:border-0'
          >
            <dt className='w-20 shrink-0 text-[#6a7383]'>{step}</dt>
            <dd className='min-w-0 flex-1'>{text}</dd>
            <button
              type='button'
              onClick={() => changeDraft({ step })}
              className='font-medium text-[#533afd]'
            >
              Edit
            </button>
          </div>
        ))}
      </dl>
      <p className='mb-2 text-[14px] font-medium'>Documents</p>
      <ul className='mb-6 space-y-2'>
        {documentsOf(draft).map((doc) => (
          <li key={doc.name}>
            <a
              href={doc.url}
              target='_blank'
              rel='noreferrer'
              download={doc.name}
              className='flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[14px] font-medium shadow-[0_0_0_1px_#d8dee4] hover:bg-[#f7f8fa]'
            >
              <FileText size={16} className='text-[#675dff]' />
              <span className='min-w-0 flex-1 truncate'>{doc.name}</span>
              <span className='text-[13px] text-[#533afd]'>Read</span>
            </a>
          </li>
        ))}
      </ul>
      <Field
        label='Signature'
        hint='Typing your legal name signs all documents above and authorizes Stripe to file them.'
      >
        <Input
          value={draft.signature}
          onChange={(signature) => changeDraft({ signature })}
          placeholder={draft.founders.find((f) => f.isPlayer)?.name}
          className='h-12 font-serif text-[20px] italic'
        />
      </Field>
    </div>
  );
}

function Included({ draft }: { draft: AtlasDraft }): React.JSX.Element {
  const items = [
    'Delaware state filing fees, with 24-hour processing',
    draft.structure === 'llc' ? 'Operating agreement' : 'Bylaws, board consent and founder stock agreements',
    'Your EIN from the IRS',
    ...(draft.structure === 'llc' ? [] : ['83(b) election, filed for you']),
    'Registered agent for the first year ($100 a year after that)'
  ];
  return (
    <div className='mb-6 rounded-lg bg-[#f5f6f8] p-5'>
      <p className='mb-3 flex justify-between text-[16px] font-semibold'>
        Stripe Atlas <span>{usd(ATLAS_FEE)}</span>
      </p>
      <ul className='space-y-2 text-[14px] leading-5 text-[#414552]'>
        {items.map((item) => (
          <li key={item} className='flex gap-2'>
            <Check size={15} className='mt-0.5 shrink-0 text-[#675dff]' /> {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Incorporate(): React.JSX.Element {
  const { path, go } = useNav();
  const account = useAccount('stripe');
  const { query } = parsePath(path);
  const { draft } = registry.use((s) => ({ draft: s.draft }));
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!registry.get().draft)
      registry.set(
        (s) =>
          void (s.draft = newDraft(
            account?.email ?? '',
            query.get('name') ?? '',
            query.get('type') === 'llc' ? 'llc' : 'corporation'
          ))
      );
    // Only for a new application.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!draft)
    return (
      <EditorFrame title='Stripe Atlas' onClose={() => go('/atlas')}>
        {null}
      </EditorFrame>
    );
  const step = STEPS.find((s) => s === draft.step) ?? 'Company';
  const at = STEPS.indexOf(step);
  const show = (to: Step): void => {
    setError('');
    changeDraft({ step: to });
  };
  const next = (): void => {
    const problem = problemOf(step, draft);
    if (problem) return setError(problem);
    if (step !== 'Payment') return show(STEPS[at + 1]);
    const open = STEPS.find((s) => problemOf(s, draft));
    if (open) return (show(open), setError(problemOf(open, draft)!));
    if (!source) return setError('Choose how to pay.');
    const result = fileWithAtlas(draft, source);
    if (result.ok) go(`/atlas/${result.filing.companyId}`, { replace: true });
    else setError(result.message);
  };
  const body: Record<Step, React.ReactNode> = {
    Company: <CompanyStep draft={draft} />,
    Address: <AddressStep draft={draft} />,
    Founders: <FoundersStep draft={draft} />,
    Equity: <EquityStep draft={draft} />,
    Officers: <OfficersStep draft={draft} />,
    'Review and sign': <Sign draft={draft} />,
    Payment: (
      <>
        <Included draft={draft} />
        <p className='mb-1.5 text-[14px] font-medium'>Payment method</p>
        <PayWith
          value={source}
          autoSelect
          allowAccounts={false}
          onChange={(s) => (setSource(s), setError(''))}
        />
      </>
    )
  };
  return (
    <EditorFrame
      title='Stripe Atlas'
      onClose={() => go('/atlas')}
      actions={
        <span className='hidden items-center gap-1.5 text-[13px] text-[#6a7383] @lg/page:flex'>
          <Lock size={13} /> Saved as you type
        </span>
      }
    >
      <div className='mx-auto flex max-w-[960px] gap-14 p-5 @3xl/page:p-10'>
        <nav aria-label='Steps' className='hidden w-52 shrink-0 @3xl/page:block'>
          {STEPS.map((s, i) => {
            const done = i < at || (i > at && STEPS.slice(0, i + 1).every((x) => !problemOf(x, draft)));
            return (
              <button
                key={s}
                type='button'
                disabled={!done && i > at}
                onClick={() => show(s)}
                className={cn(
                  'flex w-full items-center gap-2.5 py-2 text-left text-[14px]',
                  s === step ? 'font-semibold text-[#533afd]' : done ? 'text-[#353a44]' : 'text-[#818da0]'
                )}
              >
                <span
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded-full',
                    i < at
                      ? 'bg-[#675dff] text-white'
                      : s === step
                        ? 'border-[5px] border-[#675dff]'
                        : 'border border-[#c0c8d2]'
                  )}
                >
                  {i < at && <Check size={11} strokeWidth={3} />}
                </span>
                {s}
              </button>
            );
          })}
        </nav>
        <form
          className='w-full max-w-[540px] min-w-0'
          onChange={() => setError('')}
          onSubmit={(event) => {
            event.preventDefault();
            next();
          }}
        >
          <p className='text-[13px] font-medium text-[#6a7383] @3xl/page:hidden'>
            Step {at + 1} of {STEPS.length}
          </p>
          <h2 className='mb-5 text-[24px] leading-8 font-bold text-[#1a1b25]'>{HEADLINES[step]}</h2>
          {body[step]}
          {error && (
            <div className='mt-5'>
              <Banner tone='red'>{error}</Banner>
            </div>
          )}
          <div className='mt-7 flex gap-2'>
            <Button type='submit' kind='primary' size='medium'>
              {step === 'Payment'
                ? `Pay ${usd(ATLAS_FEE)} and incorporate`
                : step === 'Review and sign'
                  ? 'Sign and continue'
                  : 'Continue'}
            </Button>
            {at > 0 && (
              <Button size='medium' onClick={() => show(STEPS[at - 1])}>
                Back
              </Button>
            )}
          </div>
        </form>
      </div>
    </EditorFrame>
  );
}
