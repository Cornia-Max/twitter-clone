import { useState } from 'react';
import { PayWith } from '@/ui/pay-with';
import { companies } from '@/world/company';
import { usd } from '@/world/money';
import {
  authorizedSharesTax,
  baseFee,
  CERTIFIED_COPY,
  GOOD_STANDING,
  LLC_TAX,
  REPORT_FEE,
  speedFee,
  SPEEDS
} from '../../registry/fees';
import { orderGoodStanding, reserveName, RESERVATION_FEE } from '../../registry/orders';
import { registry } from '../../registry/state';
import { day } from '../kit/format';
import { FIELD, Labelled, Notice, PageBody, PRIMARY } from './ecorp-frame';
import type { PaySource } from '@/contracts/money';
import type { Speed } from '../../registry/fees';

type Answer = { tone: 'green' | 'red'; text: string } | null;

export function GoodStanding(): React.JSX.Element {
  const { items } = companies.use((s) => ({ items: s.items }));
  const own = Object.values(items).filter((c) => c.fileNumber && c.type !== 'Sole Proprietorship');
  const [id, setId] = useState(own[0]?.id ?? '');
  const [source, setSource] = useState<PaySource | null>(null);
  const [answer, setAnswer] = useState<Answer>(null);
  return (
    <PageBody
      title='Good Standing Certificate'
      lead='Proves that an entity exists and owes nothing to the state. Banks, investors and other states ask for it. Sent by email at once.'
    >
      {answer && <Notice tone={answer.tone}>{answer.text}</Notice>}
      {own.length === 0 ? (
        <p>You have no registered entity.</p>
      ) : (
        <form
          className='max-w-[640px] space-y-6'
          onSubmit={(event) => {
            event.preventDefault();
            if (!source) return;
            const result = orderGoodStanding(id, source);
            setAnswer(
              result.ok
                ? { tone: 'green', text: `Certificate sent. Authentication number ${result.number}.` }
                : { tone: 'red', text: result.message }
            );
          }}
        >
          <Labelled label='Entity'>
            <select
              value={id}
              onChange={(event) => (setId(event.target.value), setAnswer(null))}
              className={FIELD}
            >
              {own.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName} ({c.fileNumber})
                </option>
              ))}
            </select>
          </Labelled>
          <PayWith value={source} autoSelect allowAccounts={false} onChange={setSource} />
          <button type='submit' disabled={!source} className={PRIMARY}>
            Order for {usd(GOOD_STANDING)}
          </button>
        </form>
      )}
    </PageBody>
  );
}

export function NameReservation(): React.JSX.Element {
  const { reserved } = registry.use((s) => ({ reserved: s.reserved }));
  const [name, setName] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [answer, setAnswer] = useState<Answer>(null);
  const [busy, setBusy] = useState(false);
  return (
    <PageBody
      title='Name Reservation'
      lead='Keeps a name for you for 120 days, before you file the certificate that creates the entity.'
    >
      {answer && <Notice tone={answer.tone}>{answer.text}</Notice>}
      <form
        className='max-w-[640px] space-y-6'
        onSubmit={(event) => {
          event.preventDefault();
          if (!source || busy) return;
          setBusy(true);
          void reserveName(name, source).then((result) => {
            setBusy(false);
            setAnswer(
              result.ok
                ? { tone: 'green', text: `${name.trim()} is reserved. Reservation number ${result.number}.` }
                : { tone: 'red', text: result.message }
            );
            if (result.ok) setName('');
          });
        }}
      >
        <Labelled label='Entity name to reserve'>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            className={FIELD}
          />
        </Labelled>
        <PayWith value={source} autoSelect allowAccounts={false} onChange={setSource} />
        <button type='submit' disabled={!source || name.trim().length < 3 || busy} className={PRIMARY}>
          {busy ? 'Checking the register...' : `Reserve for ${usd(RESERVATION_FEE)}`}
        </button>
      </form>
      {Object.values(reserved).length > 0 && (
        <>
          <h2 className='mt-10 mb-2 text-[22px] font-semibold'>Your reservations</h2>
          {Object.values(reserved).map((r) => (
            <p key={r.name} className='flex justify-between border-b border-black/10 py-2.5'>
              <strong>{r.name}</strong> until {day(r.until, true)}
            </p>
          ))}
        </>
      )}
    </PageBody>
  );
}

export function Validate(): React.JSX.Element {
  const [number, setNumber] = useState('');
  const [answer, setAnswer] = useState<Answer>(null);
  return (
    <PageBody
      title='Validate a certificate'
      lead='Enter the authentication number printed on a certificate of this office.'
    >
      {answer && <Notice tone={answer.tone}>{answer.text}</Notice>}
      <form
        className='max-w-[480px] space-y-6'
        onSubmit={(event) => {
          event.preventDefault();
          const found = registry.get().certificates[number.trim()];
          const company = found && companies.get().items[found.companyId];
          setAnswer(
            company
              ? {
                  tone: 'green',
                  text: `Valid. Certificate of good standing for ${company.legalName}, file number ${company.fileNumber}, issued ${day(found.at, true)}.`
                }
              : { tone: 'red', text: 'No certificate with this number was issued.' }
          );
        }}
      >
        <Labelled label='Authentication number'>
          <input
            inputMode='numeric'
            maxLength={9}
            value={number}
            onChange={(event) => setNumber(event.target.value.replace(/\D/g, ''))}
            className={FIELD}
          />
        </Labelled>
        <button type='submit' disabled={number.length < 9} className={PRIMARY}>
          Validate
        </button>
      </form>
    </PageBody>
  );
}

const Rows = ({ title, rows }: { title: string; rows: [string, string][] }): React.JSX.Element => (
  <section className='mb-9 max-w-[720px]'>
    <h2 className='mb-2 text-[22px] font-semibold'>{title}</h2>
    {rows.map(([label, fee]) => (
      <p key={label} className='flex justify-between gap-6 border-b border-black/10 py-2.5 text-[16px]'>
        <span>{label}</span> <strong>{fee}</strong>
      </p>
    ))}
  </section>
);

export const Fees = (): React.JSX.Element => (
  <PageBody title='Fees' lead='Division of Corporations fee schedule.'>
    <Rows
      title='Filings'
      rows={[
        ['Certificate of Incorporation (stock corporation)', usd(baseFee('formation', 'C Corporation'))],
        ['Certificate of Formation (LLC)', usd(baseFee('formation', 'LLC'))],
        ['Certificate of Amendment', usd(baseFee('amendment', 'C Corporation'))],
        ['Certificate of Dissolution', usd(baseFee('dissolution', 'C Corporation'))],
        ['Name reservation', usd(RESERVATION_FEE)],
        ['Certificate of good standing, short form', usd(GOOD_STANDING)],
        ['Certified copy', usd(CERTIFIED_COPY)]
      ]}
    />
    <Rows
      title='Expedited services'
      rows={(Object.keys(SPEEDS) as Speed[])
        .filter((s) => s !== 'standard')
        .map((s) => [SPEEDS[s].label, usd(speedFee(s, 'formation'))])}
    />
    <Rows
      title='Annual taxes'
      rows={[
        ['LLC annual tax, due June 1', usd(LLC_TAX)],
        ['Corporation, 5,000 shares or fewer', usd(authorizedSharesTax(5000))],
        ['Corporation, up to 10,000 shares', usd(authorizedSharesTax(10_000))],
        ['Annual report filing fee', usd(REPORT_FEE)]
      ]}
    />
  </PageBody>
);
