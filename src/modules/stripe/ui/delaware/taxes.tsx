import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { PayWith } from '@/ui/pay-with';
import { companies } from '@/world/company';
import { usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { registry } from '../../registry/state';
import { grossAssets, owedOn, payFranchiseTax, recalculate } from '../../registry/taxes';
import { day } from '../kit/format';
import { A, parsePath, useNav } from '../kit/nav';
import { ImageCode, useImageCode } from './image-code';
import type { ReactNode } from 'react';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { FranchiseTax } from '../../registry/state';

/** Annual reports and franchise tax, in the older DCIS eCorp system. */

const LINK = 'text-[#003399] underline';
const GREEN =
  'rounded-[5px] border border-[#28a745] bg-[#28a745] px-4 py-2 text-[20px] leading-[30px] text-white hover:bg-[#218838] disabled:opacity-50';
const HEAD = 'mt-7 mb-2 border-b-2 border-[#02549d] pb-1 text-[18px] font-bold text-[#02549d]';
const BOX = 'h-[30px] w-full border-2 border-[#767676] px-1.5 text-[14px]';

function Frame({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div
      className='light @container h-full overflow-y-auto bg-white text-[#212529]'
      style={{ fontFamily: 'Arial, Verdana, sans-serif' }}
    >
      <header className='relative h-[100px] bg-[#02549d] text-center text-white'>
        <h1 className='text-[28px] leading-[43px] @2xl:text-[36px]'>DCIS - eCorp</h1>
        <p className='text-[10.4px] italic'>Delaware Corporations Information System</p>
        <p className='absolute bottom-0.5 left-2.5 text-[13px]'>
          Department of State &gt; Division of Corporations
        </p>
      </header>
      <div className='h-[11px] border-t-[3px] border-[#808080] bg-[#dddbdb]' />
      <div className='h-[4px] border-y border-[#777] bg-[#969293]' />
      <main className='mx-auto min-h-[420px] max-w-[1090px] px-4 py-10'>{children}</main>
      <footer className='border-t-4 border-[#808080] bg-[#e3e3e3] px-4 pt-1 pb-4 text-center text-[13px]'>
        <p className='mb-5'>
          For help filing your annual report, call: 302-739-3073, Option 3, or click below
        </p>
        <A to='https://delaware.gov/' className={LINK}>
          Delaware.gov
        </A>{' '}
        |{' '}
        <A to='https://corp.delaware.gov/paytaxes/' className={LINK}>
          System Status - Tax Instructions
        </A>
      </footer>
    </div>
  );
}

function FileNumberEntry({ wrong }: { wrong?: string }): React.JSX.Element {
  const { go } = useNav();
  const image = useImageCode();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(wrong ? `File number ${wrong} is not one of your entities.` : '');
  const [file, setFile] = useState(wrong ?? '');
  return (
    <Frame>
      <form
        className='text-center text-[16px] leading-[18px]'
        onSubmit={(event) => {
          event.preventDefault();
          if (!file) return setError('The File Number is required.');
          if (typed.trim().toUpperCase() !== image.code) {
            image.renew();
            setTyped('');
            return setError('The code does not match the image. Try again.');
          }
          go(`/paytaxes?file=${file}`);
        }}
      >
        <h2 className='text-[28px] font-bold text-[#02549d] @2xl:text-[36px]'>File Number Entry</h2>
        <p className='mt-3 mb-8'>
          Please enter your Business Entity File Number below to start filing your Annual Report or Pay Taxes.
        </p>
        <p className='mb-4 text-[13px]'>
          Need your business entity number?{' '}
          <A to='https://icis.corp.delaware.gov/Ecorp/EntitySearch/NameSearch.aspx' className={LINK}>
            Search for your business by name
          </A>
        </p>
        <label className='mx-auto block max-w-[540px]'>
          Please enter a Business Entity File Number. The File Number can be up to 9 digits in length.{' '}
          <span className='text-[13px] text-red-600'>( ✱ Required)</span>
          <br />
          <input
            value={file}
            inputMode='numeric'
            maxLength={9}
            onChange={(event) => setFile(event.target.value.replace(/\D/g, ''))}
            className='h-[21px] w-[184px] border-2 border-[#dc3545] px-1'
          />
          <span className='ml-0.5 text-red-600'>✱</span>
        </label>
        <ImageCode {...image} value={typed} onChange={setTyped} />
        {error && (
          <p role='alert' className='mt-4 text-red-600'>
            {error}
          </p>
        )}
        <button type='submit' className={`${GREEN} mt-5`}>
          Continue
        </button>
        <p className='mx-auto mt-6 text-[13px] text-red-600'>
          This portal is intended for Annual Report filing and tax payments for Corporations and Alternative
          Entities. The Division of Corporations strictly prohibits mining data. Excessive and repeated
          searches that may have a negative impact on our systems and customer experience are also prohibited.
          Use of automated tools in any form may result in the suspension of your access to utilize this
          service.
        </p>
      </form>
    </Frame>
  );
}

function Report({
  tax,
  company,
  onError
}: {
  tax: FranchiseTax;
  company: Company;
  onError: (message: string) => void;
}): React.JSX.Element {
  const now = useNow(60_000);
  const llc = tax.type === 'LLC';
  const issuedNow = company.holders.reduce((sum, h) => sum + (h.class === 'option' ? 0 : h.shares), 0);
  const [issued, setIssued] = useState(String(issuedNow));
  const [assets, setAssets] = useState(String(Math.round(grossAssets() / 100)));
  const [signature, setSignature] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const { lateCents, totalCents } = owedOn(tax, now);
  const signed = llc || signature.trim().toLowerCase() === playerName().toLowerCase();
  const rows: [string, string][] = [
    [
      llc
        ? 'Annual tax'
        : tax.taxCents < tax.assessedCents
          ? 'Franchise tax (assumed par value capital method)'
          : 'Franchise tax (authorized shares method)',
      usd(tax.taxCents)
    ],
    ...(tax.reportCents ? [['Annual report filing fee', usd(tax.reportCents)] as [string, string]] : []),
    ...(lateCents ? [['Penalty and interest', usd(lateCents)] as [string, string]] : [])
  ];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!source) return onError('Choose how to pay.');
        if (!signed) return onError(`Sign the report with your full name, ${playerName()}.`);
        const result = payFranchiseTax(tax.id, source);
        onError(result.ok ? '' : result.message);
      }}
    >
      <h2 className='text-center text-[24px] font-bold text-[#02549d]'>
        {tax.year} {llc ? 'Annual Tax' : 'Annual Franchise Tax Report'}
      </h2>
      <p className='mt-1 text-center text-[13px]'>Due {day(tax.dueAt - 43_200_000, true)}</p>
      {!llc && (
        <>
          <h3 className={HEAD}>Stock information</h3>
          <p className='text-[13px] leading-5'>
            Authorized: {company.sharesAuthorized.toLocaleString('en-US')} shares of common stock.
            Corporations with many authorized shares usually owe less with the assumed par value capital
            method. Enter issued shares and total gross assets, then recalculate.
          </p>
          <div className='mt-3 grid items-end gap-3 @2xl:grid-cols-[1fr_1fr_auto]'>
            <label className='text-[13px]'>
              Issued shares
              <input
                value={issued}
                inputMode='numeric'
                onChange={(event) => setIssued(event.target.value.replace(/\D/g, ''))}
                className={BOX}
              />
            </label>
            <label className='text-[13px]'>
              Total gross assets, in dollars
              <input
                value={assets}
                inputMode='numeric'
                onChange={(event) => setAssets(event.target.value.replace(/\D/g, ''))}
                className={BOX}
              />
            </label>
            <button
              type='button'
              onClick={() => recalculate(tax.id, Number(issued || 0), Number(assets || 0) * 100)}
              className='h-[30px] border-2 border-black bg-[#efefef] px-3 text-[13px] hover:bg-[#ddd]'
            >
              Recalculate Tax
            </button>
          </div>
          <h3 className={HEAD}>Directors and officers</h3>
          {(registry.get().papers[company.id]?.officers ?? [`Director: ${playerName()}`]).map((line) => (
            <p key={line} className='text-[13px] leading-6'>
              {line}
            </p>
          ))}
        </>
      )}
      <h3 className={HEAD}>Amount due</h3>
      {rows.map(([label, value]) => (
        <p key={label} className='flex justify-between py-1 text-[14px]'>
          <span>{label}</span> <span>{value}</span>
        </p>
      ))}
      <p className='mt-1 flex justify-between border-t border-black/40 py-2 text-[18px] font-bold'>
        Total <span>{usd(totalCents)}</span>
      </p>
      {!llc && (
        <label className='mt-3 block max-w-[360px] text-[13px]'>
          Authorized signature (your full name)
          <input value={signature} onChange={(event) => setSignature(event.target.value)} className={BOX} />
        </label>
      )}
      <div className='mt-5 max-w-[560px]'>
        <PayWith value={source} autoSelect onChange={setSource} />
      </div>
      <div className='mt-6 text-center'>
        <button type='submit' className={GREEN}>
          Pay {usd(totalCents)}
        </button>
      </div>
    </form>
  );
}

export function PayTaxes(): React.JSX.Element {
  const { path, go } = useNav();
  const file = parsePath(path).query.get('file') ?? '';
  const { items } = companies.use((s) => ({ items: s.items }));
  const { taxes } = registry.use((s) => ({ taxes: s.taxes }));
  const [error, setError] = useState('');
  const company = Object.values(items).find((c) => c.fileNumber === file);
  if (!company || !getPlayer()) return <FileNumberEntry key={file} wrong={file || undefined} />;
  const mine = Object.values(taxes)
    .filter((t) => t.companyId === company.id)
    .sort((a, b) => a.year - b.year);
  const open = mine.find((t) => t.status === 'open');
  return (
    <Frame>
      <p className='mb-6 flex flex-wrap justify-between gap-2 bg-[#cce5ff] px-4 py-3 text-[14px]'>
        <strong>{company.legalName.toUpperCase()}</strong> File Number {company.fileNumber}
      </p>
      {error && (
        <p role='alert' className='mb-4 text-center text-[14px] text-red-600'>
          {error}
        </p>
      )}
      {open ? (
        <Report key={open.id} tax={open} company={company} onError={setError} />
      ) : (
        <div className='text-center text-[16px]'>
          <h2 className='mb-3 text-[24px] font-bold text-[#02549d]'>No taxes are due</h2>
          <p>
            {mine.some((t) => t.status === 'paid')
              ? 'Your last report was received. A receipt was sent by email.'
              : company.type === 'LLC'
                ? 'The annual tax notice is sent in spring. The tax is due June 1.'
                : 'The annual report notice is sent in December. Report and tax are due March 1.'}
          </p>
        </div>
      )}
      {mine.some((t) => t.status === 'paid') && (
        <>
          <h3 className={HEAD}>History</h3>
          {mine
            .filter((t) => t.status === 'paid')
            .map((t) => (
              <p key={t.id} className='flex justify-between py-1 text-[14px]'>
                <span>
                  {t.year}, paid {day(t.paidAt!, true)}
                </span>
                <span>{usd(t.paidCents ?? 0)}</span>
              </p>
            ))}
        </>
      )}
      <p className='mt-8 text-center text-[13px]'>
        <button type='button' onClick={() => go('/paytaxes?file=')} className={LINK}>
          Enter another file number
        </button>
      </p>
    </Frame>
  );
}
