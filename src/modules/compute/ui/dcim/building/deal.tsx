import { useState } from 'react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl } from '@/os/api';
import { useActor } from '@/world/actors';
import { useAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { SimMark } from '@/ui/sim-mark';
import { dateOnly, dateTime } from '../../shared/labels';
import { Badge, Button, Cell, Empty, Field, Input, Note, Panel, Table } from '../kit';
import { Pay } from '../pay';
import { Facts, numberOf, Steps, useRun } from './parts';
import { knownFaults, local, property, PURSUIT, sizeOf, span, usd0, useBook } from './use';
import type { PaySource } from '@/contracts/money';
import type { Listing, Pursuit } from '@/contracts/property';

const SITE = {
  loopnet: ['www.loopnet.com', '/Listing/x/{id}/'],
  crexi: ['www.crexi.com', '/properties/{id}/x'],
  propertyads: ['www.propertyadsja.com', '/{id}'],
  rightmove: ['www.rightmove.co.uk', '/properties/{id}'],
  immoscout: ['www.immobilienscout24.de', '/expose/{id}']
} as const;
const linkOf = (one: Listing): string => {
  const [host, path] = SITE[one.portals[0]];
  return `https://${host}${path.replace('{id}', one.id)}`;
};
const STEPS = ['Talks', 'Agreed', 'Contract', 'Closing', 'Yours'];

/** One building the player is after, from the first letter to the keys. */
export function DealPage({ id, go }: { id: string; go: (to: string) => void }): React.JSX.Element {
  const book = useBook();
  const now = useNow(MINUTE);
  const pursuit = book.pursuits[id];
  const one = pursuit && book.listings[pursuit.listingId];
  const broker = useActor(one?.brokerId);
  const agreement = useAgreement(pursuit?.agreementId ?? '');
  const { run, problem } = useRun();
  if (!pursuit || !one)
    return (
      <Empty action={<Button onClick={() => go('/property')}>Back</Button>}>
        This negotiation does not exist.
      </Empty>
    );
  const sale = one.deal === 'sale';
  const unit = sale ? '' : ' a month';
  const over = pursuit.stage === 'dead';
  const at = {
    talking: 0,
    exclusive: 1,
    contract: 2,
    closing: 3,
    done: 5,
    dead: pursuit.agreementId ? 2 : pursuit.agreed ? 1 : 0
  }[pursuit.stage];
  const known = knownFaults(one, pursuit.known);
  const holding = Object.values(book.holdings).find((h) => h.listing.id === one.id && !h.endedAt);
  const viewing = tryService('outside')
    ?.visits()
    .find((v) => v.ref === one.id && v.status === 'open');
  return (
    <>
      <header className='border-b border-[#25272d] bg-[#181b1f] px-3 py-3 @3xl:px-4'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <h1 className='text-lg font-medium text-white'>{one.address}</h1>
          <Badge colour={PURSUIT[pursuit.stage].colour}>{PURSUIT[pursuit.stage].label}</Badge>
          <SimMark provenance='simulated' />
        </div>
        <p className='mb-3 text-xs text-[#8e8f9a]'>
          {[
            one.area,
            sizeOf(one),
            `${one.powerKw.toLocaleString('en-US')} kW advertised`,
            `asking ${local(one.ask, one.currency)}${unit}`
          ].join(' · ')}
        </p>
        <Steps steps={STEPS} at={at} dead={over} />
      </header>
      <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
        {over && (
          <Note tone='warning'>
            {pursuit.why ?? 'These talks are over.'}.{' '}
            {one.goneAt ? '' : 'The property is still on the market; you can write to the broker again.'}
          </Note>
        )}
        {problem}
        {holding && (
          <Note
            action={
              <Button small tone='primary' onClick={() => go(`/property/hall/${holding.id}`)}>
                Open the building
              </Button>
            }
          >
            The keys are yours since {dateOnly(holding.since)}.
          </Note>
        )}
        {pursuit.stage === 'exclusive' && (
          <Note
            action={
              <Button
                small
                tone='primary'
                onClick={() =>
                  run(property()?.wantContract(pursuit.id), 'The lawyers are drafting the contract.')
                }
              >
                Ask for the contract
              </Button>
            }
          >
            Agreed on {local(pursuit.agreed ?? 0, one.currency)}
            {unit}. Nobody else gets it before {dateOnly(pursuit.exclusiveUntil ?? now)}. Look closely until
            then.
          </Note>
        )}
        {pursuit.stage === 'contract' && (
          <Note
            action={
              agreement && (
                <Button small tone='primary' onClick={() => openApp('docusign', `/sign/${agreement.id}`)}>
                  Review and sign
                </Button>
              )
            }
          >
            {agreement
              ? `The contract is in DocuSign.${agreement.expiresAt ? ` It has to be signed by ${dateOnly(agreement.expiresAt)}, or it lapses.` : ''}`
              : 'The lawyers are drafting the contract. It arrives in DocuSign within two days.'}
          </Note>
        )}
        {pursuit.stage === 'closing' && <Closing pursuit={pursuit} one={one} now={now} />}
        <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]'>
          <div className='grid grid-cols-1 gap-2'>
            <Checks pursuit={pursuit} one={one} now={now} />
            <Panel title='What you know about it'>
              {known.length ? (
                <ul className='space-y-2 text-[13px]'>
                  {known.map((fault) => (
                    <li
                      key={fault.id}
                      className='flex justify-between gap-4 border-l-2 border-[#ff9830] pl-2.5'
                    >
                      <span>{fault.text}</span>
                      <span className='shrink-0 text-right text-xs text-[#9fa0ab]'>
                        about {usd0(fault.costUsd * 100)}
                        {fault.days > 0 && <span className='block'>{fault.days} days of work</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className='text-[13px] text-[#9fa0ab]'>
                  {pursuit.visitedAt
                    ? 'Nothing struck you at the viewing. Reports look deeper.'
                    : 'Only what the broker writes. Go there, or order a report.'}
                </p>
              )}
              {!over && !pursuit.visitedAt && pursuit.stage !== 'done' && (
                <div className='mt-3'>
                  {viewing ? (
                    <Button small onClick={() => openApp('outside', `/visit/${viewing.id}`)}>
                      Viewing {viewing.at ? dateTime(viewing.at) : 'when you like'}
                    </Button>
                  ) : (
                    <Button
                      small
                      onClick={() => run(property()?.visit(one.id), 'Viewing arranged. It is in Outside.')}
                    >
                      Arrange a viewing
                    </Button>
                  )}
                </div>
              )}
            </Panel>
            {sale && <Bank pursuit={pursuit} one={one} />}
          </div>
          <div className='grid grid-cols-1 gap-2'>
            <Panel title='Offers'>
              <Offers pursuit={pursuit} one={one} />
            </Panel>
            <Panel title='Broker'>
              <Facts
                rows={[
                  ['Name', broker?.name ?? ''],
                  ['Phone', broker?.handles.phone ?? ''],
                  ['Zoning', one.zoning.code],
                  [
                    'Data hall there',
                    { allowed: 'Allowed', hearing: 'After a hearing', variance: 'Only with an exception' }[
                      one.zoning.dataHall
                    ]
                  ],
                  ['Nearest homes', span(one.homesM, one.place).join(' ')]
                ]}
              />
              <div className='mt-3 flex flex-wrap gap-2'>
                <Button small onClick={() => openUrl(linkOf(one))}>
                  Listing
                </Button>
                <Button small onClick={() => openApp('gmail')}>
                  Mail
                </Button>
                {!over && ['talking', 'exclusive', 'contract'].includes(pursuit.stage) && (
                  <Button small tone='ghost' onClick={() => property()?.walkAway(pursuit.id)}>
                    Walk away
                  </Button>
                )}
              </div>
            </Panel>
            {sale && <Costs one={one} price={pursuit.agreed ?? pursuit.offers.at(-1)?.amount ?? one.ask} />}
          </div>
        </div>
      </div>
    </>
  );
}

function Offers({ pursuit, one }: { pursuit: Pursuit; one: Listing }): React.JSX.Element {
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState('60');
  const [note, setNote] = useState('');
  const { run, problem } = useRun();
  const lease = one.deal === 'lease';
  const last = pursuit.offers.at(-1);
  return (
    <div className='grid grid-cols-1 gap-3 text-[13px]'>
      {pursuit.offers.length ? (
        <ol className='space-y-1.5'>
          {pursuit.offers.map((o) => (
            <li key={`${o.at}${o.by}`} className='flex justify-between gap-3'>
              <span className={o.by === 'player' ? '' : 'text-[#ff9830]'}>
                {o.by === 'player' ? 'You' : 'Seller'}
                <span className='ml-2 text-xs text-[#8e8f9a]'>{dateTime(o.at)}</span>
              </span>
              <b className='font-medium text-[#e6e6f0] tabular-nums'>
                {local(o.amount, one.currency)}
                {o.months ? ` × ${o.months} mo` : ''}
              </b>
            </li>
          ))}
          {!!pursuit.agreed && (
            <li className='flex justify-between gap-3 border-t border-[#25272d] pt-1.5'>
              <span className='text-[#73bf69]'>Agreed</span>
              <b className='font-medium text-[#e6e6f0] tabular-nums'>
                {local(pursuit.agreed, one.currency)}
                {lease && pursuit.months ? ` × ${pursuit.months} mo` : ''}
              </b>
            </li>
          )}
        </ol>
      ) : (
        <p className='text-[#9fa0ab]'>No figure has been named yet.</p>
      )}
      {pursuit.stage === 'talking' && last?.by === 'seller' && (
        <Button
          tone='primary'
          className='justify-self-start'
          onClick={() =>
            run(
              property()?.offer({
                listingId: one.id,
                amount: last.amount,
                months: lease ? numberOf(months) : undefined
              }),
              'You met their figure.'
            )
          }
        >
          Accept {local(last.amount, one.currency)}
        </Button>
      )}
      {pursuit.stage === 'talking' && (
        <form
          className='grid grid-cols-1 gap-2 border-t border-[#25272d] pt-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (
              run(
                property()?.offer({
                  listingId: one.id,
                  amount: numberOf(amount),
                  months: lease ? numberOf(months) : undefined,
                  note
                }),
                'Sent. The seller decides.'
              )
            )
              setAmount('');
          }}
        >
          <div className='flex gap-2'>
            <Field label={`Your offer in ${one.currency}${lease ? ' a month' : ''}`}>
              <Input inputMode='numeric' value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {lease && (
              <Field label='Months'>
                <Input inputMode='numeric' value={months} onChange={(e) => setMonths(e.target.value)} />
              </Field>
            )}
          </div>
          <Field label='What you add'>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder='Terms, reasons, a deadline'
            />
          </Field>
          {problem}
          <Button
            type='submit'
            tone={last?.by === 'seller' ? undefined : 'primary'}
            className='justify-self-start'
          >
            Send letter of intent
          </Button>
        </form>
      )}
    </div>
  );
}

function Checks({ pursuit, one, now }: { pursuit: Pursuit; one: Listing; now: number }): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [kind, setKind] = useState<string>();
  const { run, problem, clear } = useRun();
  const list = property()?.checkPrices(one) ?? [];
  const over = pursuit.stage === 'dead' || pursuit.stage === 'done';
  return (
    <Panel title='Due diligence' flush>
      <Table head={['Report', 'Price', 'Takes', 'Result', '']} right={[1]}>
        {list.map((c) => {
          const ordered = pursuit.checks.find((o) => o.kind === c.kind);
          return (
            <tr key={c.kind}>
              <Cell className='whitespace-normal'>
                <span className='text-[#e6e6f0]'>{c.title}</span>
                <span className='block text-xs leading-4 text-[#8e8f9a]'>{c.what}</span>
              </Cell>
              <Cell right>{usd0(ordered?.costCents ?? c.costCents)}</Cell>
              <Cell>{c.days} days</Cell>
              <Cell>
                {!ordered ? (
                  '-'
                ) : !ordered.done ? (
                  `${Math.max(1, Math.ceil((ordered.readyAt - now) / DAY))} days left`
                ) : ordered.found.length ? (
                  <Badge colour='#ff9830'>
                    {ordered.found.length} {ordered.found.length === 1 ? 'problem' : 'problems'}
                  </Badge>
                ) : (
                  <Badge colour='#73bf69'>Clean</Badge>
                )}
              </Cell>
              <Cell right>
                {!ordered && !over && (
                  <Button
                    small
                    aria-expanded={kind === c.kind}
                    onClick={() => (clear(), setKind(kind === c.kind ? undefined : c.kind))}
                  >
                    Order
                  </Button>
                )}
              </Cell>
            </tr>
          );
        })}
      </Table>
      {kind && (
        <div className='grid grid-cols-1 gap-3 border-t border-[#25272d] p-3'>
          <Pay value={source} onChange={setSource} />
          {problem}
          <Button
            tone='primary'
            className='justify-self-start'
            disabled={!source}
            onClick={() =>
              source &&
              run(
                property()?.order(pursuit.id, kind as 'title', source),
                'Ordered. The report comes by e-mail.'
              ) &&
              setKind(undefined)
            }
          >
            Order {list.find((c) => c.kind === kind)?.title.toLowerCase()}
          </Button>
        </div>
      )}
    </Panel>
  );
}

const LOAN: Record<NonNullable<Pursuit['loan']>['status'], [string, string]> = {
  review: ['In review', '#5794f2'],
  offered: ['Terms offered', '#ff9830'],
  committed: ['Committed', '#73bf69'],
  refused: ['Refused', '#f2495c'],
  running: ['Running', '#73bf69'],
  repaid: ['Repaid', '#73bf69'],
  called: ['Called', '#f2495c']
};
function Bank({ pursuit, one }: { pursuit: Pursuit; one: Listing }): React.JSX.Element | null {
  const [amount, setAmount] = useState('');
  const [story, setStory] = useState('');
  const { run, problem } = useRun();
  const { loan } = pursuit;
  const officer = useActor(loan?.officerId);
  const mayAsk =
    !['done', 'dead', 'closing'].includes(pursuit.stage) ||
    (pursuit.stage === 'closing' && loan?.status !== 'committed');
  if (pursuit.stage === 'dead' && !loan) return null;
  return (
    <Panel
      title='Financing'
      actions={loan && <Badge colour={LOAN[loan.status][1]}>{LOAN[loan.status][0]}</Badge>}
    >
      {loan && (
        <Facts
          rows={[
            ['Bank', loan.lender],
            ['Loan officer', officer?.name ?? ''],
            ['Asked for', usd0(loan.askedCents)],
            ...(loan.amountCents
              ? ([
                  ['They lend', usd0(loan.amountCents)],
                  ['Interest', `${loan.aprPct?.toFixed(2)}% over ${loan.years} years`],
                  ['Instalment', `${usd0(loan.monthlyCents ?? 0)} a month`]
                ] as [string, string][])
              : []),
            ...(loan.status !== 'review' && loan.appraisedCents
              ? ([['Appraised at', usd0(loan.appraisedCents)]] as [string, string][])
              : [])
          ]}
        />
      )}
      {loan?.why && <p className='mt-2 text-[13px] text-[#e0e0ea]'>{loan.why}</p>}
      {loan?.status === 'review' && (
        <p className='mt-2 text-xs text-[#8e8f9a]'>
          The officer reads your accounts and answers by e-mail. Reply there: what you say about income and
          security counts.
        </p>
      )}
      {mayAsk && (!loan || loan.status === 'refused') && (
        <form
          className='mt-1 grid grid-cols-1 gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            run(
              property()?.askBank(pursuit.id, numberOf(amount) * 100, story),
              'The bank has your application.'
            );
          }}
        >
          <Field label='Amount in US dollars'>
            <Input inputMode='numeric' value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field
            label='What you tell the bank'
            hint='What it is for, what pays it back, what you put in yourself.'
          >
            <textarea
              value={story}
              onChange={(e) => setStory(e.target.value)}
              rows={3}
              className='w-full resize-none rounded-[2px] border border-[#34363d] bg-[#111217] px-2.5 py-2 text-[13px] text-[#e6e6f0] outline-none focus:border-[#5a8dee]'
            />
          </Field>
          {problem}
          <Button type='submit' className='justify-self-start'>
            Ask {tryService('locality')?.bank(one.place).name ?? 'the bank'}
          </Button>
        </form>
      )}
    </Panel>
  );
}

function Costs({ one, price }: { one: Listing; price: number }): React.JSX.Element {
  const costs = property()?.closingCosts(one, price) ?? [];
  return (
    <Panel title={`Costs on top of ${local(price, one.currency)}`}>
      <Facts
        rows={[
          ...costs.map((c): [React.ReactNode, string] => [
            <span key='l'>
              {c.label}
              {c.source && <span className='block text-[11px] leading-4 text-[#6e7079]'>{c.source}</span>}
            </span>,
            usd0(c.amountCents)
          ]),
          ['Together', <b key='t'>{usd0(costs.reduce((sum, c) => sum + c.amountCents, 0))}</b>]
        ]}
      />
    </Panel>
  );
}

function Closing({
  pursuit,
  one,
  now
}: {
  pursuit: Pursuit;
  one: Listing;
  now: number;
}): React.JSX.Element | null {
  const agreement = useAgreement(pursuit.agreementId ?? '');
  const [source, setSource] = useState<PaySource | null>(null);
  const { run, problem } = useRun();
  const open =
    agreement?.obligations.filter(
      (o) => o.by === 'player' && !o.everyMs && o.status !== 'met' && o.status !== 'waived'
    ) ?? [];
  const next = open[0];
  if (!next || next.check?.kind !== 'payment') return null;
  const last = one.deal === 'sale' && open.length === 1;
  const costs = last
    ? (property()?.closingCosts(one, pursuit.agreed ?? one.ask) ?? []).reduce(
        (sum, c) => sum + c.amountCents,
        0
      )
    : 0;
  const lent =
    last && pursuit.loan?.status === 'committed'
      ? Math.min(pursuit.loan.amountCents ?? 0, next.check.amountCents)
      : 0;
  const early = last && !!pursuit.closesAt && now < pursuit.closesAt;
  return (
    <Panel title={last ? `Closing on ${dateOnly(pursuit.closesAt ?? now)}` : 'Due now'}>
      <div className='grid grid-cols-1 gap-4 @3xl:grid-cols-2'>
        <Facts
          rows={[
            [next.text, usd(next.check.amountCents)],
            ...(costs ? ([['Taxes and fees', usd(costs)]] as [string, string][]) : []),
            ...(lent ? ([['Paid by the bank', `-${usd(lent)}`]] as [string, string][]) : []),
            ['From your account', <b key='s'>{usd(next.check.amountCents + costs - lent)}</b>],
            ...(next.dueAt ? ([['Due', dateOnly(next.dueAt)]] as [string, string][]) : [])
          ]}
        />
        <div className='grid grid-cols-1 gap-3'>
          <Pay value={source} onChange={setSource} />
          {problem}
          {early && (
            <p className='text-xs text-[#8e8f9a]'>
              Title search and registration take until then. The deposit is paid.
            </p>
          )}
          <Button
            tone='primary'
            className='justify-self-start'
            disabled={!source || early}
            onClick={() =>
              source && run(property()?.close(pursuit.id, source), last ? 'It is yours.' : 'Paid.')
            }
          >
            {last ? 'Pay and take over' : 'Pay'}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
