import { useState } from 'react';
import { openApp } from '@/os/api';
import { useAgreement } from '@/world/agreements';
import { MapView } from '@/ui/map';
import { SimMark } from '@/ui/sim-mark';
import { dateOnly } from '../../shared/labels';
import { Badge, Button, Cell, Empty, Field, Input, Note, Panel, Stat, Stats, Table, Tabs } from '../kit';
import { kw } from '../logic';
import { Pay } from '../pay';
import { GridPage } from './grid';
import { Facts, numberOf, useRun } from './parts';
import { PlanPage } from './plan';
import { area, brief, knownFaults, local, PROJECT, property, sizeOf, span, usd0, useBook } from './use';
import { WorksPage } from './works';
import type { PaySource } from '@/contracts/money';
import type { Holding, Project } from '@/contracts/property';

const TABS = [
  { id: 'building', label: 'Building' },
  { id: 'grid', label: 'Grid connection' },
  { id: 'plan', label: 'Plan' },
  { id: 'works', label: 'Works' },
  { id: 'people', label: 'Tenants and neighbours' }
] as const;
type Tab = (typeof TABS)[number]['id'];

export function HallPage({
  id,
  tab,
  query,
  go
}: {
  id: string;
  tab?: string;
  query: URLSearchParams;
  go: (to: string) => void;
}): React.JSX.Element {
  const book = useBook();
  const holding = book.holdings[id];
  if (!holding)
    return (
      <Empty action={<Button onClick={() => go('/property')}>Back</Button>}>
        This building does not exist.
      </Empty>
    );
  const project = holding.projectId ? book.projects[holding.projectId] : undefined;
  const current: Tab = TABS.find((t) => t.id === tab)?.id ?? 'building';
  return (
    <>
      <header className='border-b border-[#25272d] bg-[#181b1f] px-3 pt-3 @3xl:px-4'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <h1 className='text-lg font-medium text-white'>{holding.title}</h1>
          {holding.endedAt ? (
            <Badge colour='#6e7079'>Given up</Badge>
          ) : (
            <Badge colour='#73bf69'>{holding.tenure === 'owned' ? 'Owned' : 'Rented'}</Badge>
          )}
          {project && <Badge colour={PROJECT[project.stage].colour}>{PROJECT[project.stage].label}</Badge>}
          <SimMark provenance='simulated' />
          {holding.siteId && project?.stage === 'done' && !holding.endedAt && (
            <Button small className='ml-auto' onClick={() => go(`/site/${holding.siteId}`)}>
              Open the hall
            </Button>
          )}
        </div>
        <p className='mb-1 text-xs text-[#8e8f9a]'>
          {[holding.listing.area, sizeOf(holding.listing), `${kw(holding.grid.contractKw)} allowed`].join(
            ' · '
          )}
        </p>
        <Tabs
          label='Building'
          value={current}
          onChange={(next) => go(`/property/hall/${id}${next === 'building' ? '' : `/${next}`}`)}
          tabs={TABS.map((t) => ({
            ...t,
            count:
              t.id === 'works'
                ? project?.changes.filter((c) => c.status === 'open').length
                : t.id === 'people'
                  ? holding.tenants.filter((x) => x.status === 'offered').length
                  : t.id === 'grid'
                    ? holding.grid.studies.filter((s) => s.status === 'offered').length
                    : 0
          }))}
        />
      </header>
      <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
        {current === 'building' && <Building holding={holding} project={project} go={go} />}
        {current === 'grid' && (
          <GridPage
            key={query.get('kw')}
            holding={holding}
            project={project}
            wanted={Number(query.get('kw')) || undefined}
          />
        )}
        {current === 'plan' && <PlanPage key={project?.id} holding={holding} project={project} go={go} />}
        {current === 'works' && <WorksPage holding={holding} project={project} go={go} />}
        {current === 'people' && <People holding={holding} />}
      </div>
    </>
  );
}

function Building({
  holding,
  project,
  go
}: {
  holding: Holding;
  project?: Project;
  go: (to: string) => void;
}): React.JSX.Element {
  const { listing } = holding;
  const { run, problem } = useRun();
  const [source, setSource] = useState<PaySource | null>(holding.payWith);
  const loan = holding.loan;
  const known = knownFaults(listing, holding.known);
  const monthly = holding.rentCents + holding.taxCents + holding.insuranceCents + (loan?.monthlyCents ?? 0);
  const lease = useAgreement(holding.agreementId ?? '');
  const agreed = Object.values(useBook().pursuits).findLast(
    (p) => p.listingId === holding.listing.id && p.stage === 'done'
  )?.agreed;
  const aerial = listing.pictures.find((p) => p.what === 'aerial');
  return (
    <>
      {holding.owedCents > 0 && (
        <Note
          tone='error'
          action={
            <Button
              small
              tone='primary'
              disabled={!source}
              onClick={() => source && run(property()?.payOwed(holding.id, source), 'Paid')}
            >
              Pay {usd0(holding.owedCents)}
            </Button>
          }
        >
          Property tax and insurance are unpaid. After a year the town may sell the building.
        </Note>
      )}
      {problem}
      <Stats>
        <Stat
          label={holding.tenure === 'owned' ? 'Paid for it' : 'Rent a month'}
          value={brief(holding.tenure === 'owned' ? holding.paidCents : holding.rentCents)}
          detail={`since ${dateOnly(holding.since)}`}
        />
        <Stat label='Costs a month' value={brief(monthly)} detail={`next on ${dateOnly(holding.nextAt)}`} />
        <Stat
          label='Owed to the bank'
          value={loan ? brief(loan.owedCents ?? 0) : 'Nothing'}
          detail={loan ? `${loan.lender}, ${loan.aprPct?.toFixed(2)}%` : undefined}
        />
        <Stat
          label='Floor'
          value={area(listing.floorM2 || listing.lotM2, listing.place).split(' ')[0]}
          unit={area(1, listing.place).replace(/^\S+ /, '')}
          detail={`${area(listing.lotM2, listing.place)} of land`}
        />
        <Stat
          label='Clear height'
          value={listing.clearM ? span(listing.clearM, listing.place)[0] : '-'}
          unit={listing.clearM ? span(listing.clearM, listing.place)[1] : undefined}
          detail={`${listing.docks} dock${listing.docks === 1 ? '' : 's'}`}
        />
        <Stat
          label='Nearest homes'
          value={span(listing.homesM, listing.place)[0]}
          unit={span(listing.homesM, listing.place)[1]}
          level={listing.homesM < 80 ? 'warning' : 'plain'}
        />
      </Stats>
      <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]'>
        <div className='grid grid-cols-1 gap-2'>
          <Panel title='Where it stands' flush>
            <div className={aerial ? 'grid grid-cols-1 @2xl:grid-cols-2' : undefined}>
              {aerial && (
                <figure className='relative h-[260px]'>
                  <img
                    src={aerial.url}
                    alt={`${listing.address} from above`}
                    className='h-full w-full object-cover'
                  />
                  <figcaption className='absolute inset-x-0 bottom-0 bg-black/55 px-2 text-[10px] leading-4 text-white'>
                    {aerial.credit}
                  </figcaption>
                </figure>
              )}
              <MapView
                center={listing.place}
                zoom={15.5}
                pitch={50}
                theme='dark'
                markers={[
                  {
                    id: 'it',
                    lat: listing.place.lat,
                    lon: listing.place.lon,
                    look: 'pin',
                    label: listing.address
                  }
                ]}
                label={`Map of ${listing.address}`}
                className='h-[260px] w-full'
              />
            </div>
          </Panel>
          {!project && !holding.endedAt && (
            <Note
              action={
                <Button small tone='primary' onClick={() => go(`/property/hall/${holding.id}/plan`)}>
                  Plan a hall
                </Button>
              }
            >
              The building is empty. {kw(holding.grid.contractKw)} may be taken from the grid today.
            </Note>
          )}
          <Panel title='Condition'>
            {known.length ? (
              <ul className='space-y-1.5 text-[13px]'>
                {known.map((f) => (
                  <li key={f.id} className='flex justify-between gap-4'>
                    <span>{f.text}</span>
                    {holding.repaired?.includes(f.id) ? (
                      <span className='shrink-0 text-[#73bf69]'>Repaired</span>
                    ) : (
                      <span className='shrink-0 text-[#9fa0ab]'>{usd0(f.costUsd * 100)}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className='text-[13px] text-[#9fa0ab]'>Nothing that you know of.</p>
            )}
          </Panel>
          {holding.tenure === 'owned' && !holding.endedAt && <Sale holding={holding} />}
        </div>
        <div className='grid grid-cols-1 gap-2'>
          <Panel title='Every month'>
            <Facts
              rows={[
                ...(holding.rentCents ? ([['Rent', usd0(holding.rentCents)]] as [string, string][]) : []),
                ...(loan?.monthlyCents
                  ? ([[`Loan, ${loan.lender}`, usd0(loan.monthlyCents)]] as [string, string][])
                  : []),
                ['Property tax', usd0(holding.taxCents)],
                ['Building insurance', usd0(holding.insuranceCents)],
                ['Together', <b key='t'>{usd0(monthly)}</b>]
              ]}
            />
            <div className='mt-3'>
              <Pay
                value={source}
                onChange={(next) => {
                  setSource(next);
                  if (next) property()?.setPayment(holding.id, next);
                }}
              />
            </div>
          </Panel>
          {holding.tenure === 'leased' && lease && !holding.endedAt && (
            <Panel title='Lease'>
              <Facts
                rows={[
                  ['Landlord', lease.counterpartyName],
                  ['Rent', `${local(agreed ?? listing.ask, listing.currency)}${agreed ? '' : ' asked'}`],
                  ...(lease.endsAt ? ([['Runs until', dateOnly(lease.endsAt)]] as [string, string][]) : [])
                ]}
              />
              <div className='mt-3 flex gap-2'>
                <Button small onClick={() => openApp('docusign', `/agreements/${lease.id}`)}>
                  Read the lease
                </Button>
                <Button
                  small
                  tone='danger'
                  onClick={() => run(property()?.leave(holding.id), 'Notice given')}
                >
                  Give notice
                </Button>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

function Sale({ holding }: { holding: Holding }): React.JSX.Element {
  const { sale, listing } = holding;
  const [ask, setAsk] = useState(String(sale?.ask ?? ''));
  const { run, problem } = useRun();
  return (
    <Panel
      title='Sell the building'
      actions={sale && <Badge colour='#ff9830'>On the market since {dateOnly(sale.since)}</Badge>}
    >
      <form
        className='flex flex-wrap items-end gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          run(
            property()?.sell(holding.id, numberOf(ask)),
            numberOf(ask) ? 'It is on the market.' : undefined
          );
        }}
      >
        <div className='w-52'>
          <Field label={`Asking price in ${listing.currency}`}>
            <Input inputMode='numeric' value={ask} onChange={(e) => setAsk(e.target.value)} />
          </Field>
        </div>
        <Button type='submit'>{sale ? 'Change price' : 'Put on the market'}</Button>
        {sale && (
          <Button
            tone='ghost'
            onClick={() => (setAsk(''), run(property()?.sell(holding.id, 0), 'No longer for sale'))}
          >
            Take off the market
          </Button>
        )}
      </form>
      {problem && <div className='mt-2'>{problem}</div>}
      {sale && (
        <ul className='mt-3 divide-y divide-[#25272d] text-[13px]'>
          {sale.offers.map((o) => (
            <li key={o.id} className='flex flex-wrap items-center justify-between gap-2 py-2'>
              <span>
                {o.name}
                <span className='ml-2 text-xs text-[#8e8f9a]'>{dateOnly(o.at)}</span>
              </span>
              <span className='flex items-center gap-2'>
                <b className='tabular-nums'>{usd0(o.amountCents)}</b>
                {o.status === 'open' ? (
                  <>
                    <Button small onClick={() => run(property()?.acceptBuyer(holding.id, o.id, false))}>
                      Refuse
                    </Button>
                    <Button
                      small
                      tone='primary'
                      onClick={() =>
                        run(
                          property()?.acceptBuyer(holding.id, o.id, true),
                          'Agreed. It changes hands in 30 days.'
                        )
                      }
                    >
                      Accept
                    </Button>
                  </>
                ) : (
                  <Badge colour={o.status === 'agreed' ? '#73bf69' : '#6e7079'}>
                    {{ agreed: 'Agreed', refused: 'Refused', withdrawn: 'Withdrawn' }[o.status]}
                  </Badge>
                )}
              </span>
            </li>
          ))}
          {!sale.offers.length && <li className='py-2 text-[#9fa0ab]'>Nobody has made an offer yet.</li>}
        </ul>
      )}
    </Panel>
  );
}

function People({ holding }: { holding: Holding }): React.JSX.Element {
  return (
    <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-2'>
      <Panel title='Tenants' flush>
        {holding.tenants.length ? (
          <Table head={['Name', 'Racks', 'Power', 'A month', '']} right={[1, 2, 3]}>
            {holding.tenants.map((t) => (
              <tr key={t.id}>
                <Cell>{t.name}</Cell>
                <Cell right>{t.racks}</Cell>
                <Cell right>{kw(t.kw)}</Cell>
                <Cell right>{usd0(t.monthlyCents)}</Cell>
                <Cell right>
                  {t.status === 'offered' ? (
                    <Button
                      small
                      tone='primary'
                      onClick={() => openApp('docusign', `/sign/${t.agreementId}`)}
                    >
                      Read the offer
                    </Button>
                  ) : (
                    <Badge colour={t.status === 'running' ? '#73bf69' : '#6e7079'}>
                      {t.status === 'running' ? 'In the hall' : 'Left'}
                    </Badge>
                  )}
                </Cell>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>
            Nobody rents space here. Whoever has servers and no hall asks around, once yours runs.
          </Empty>
        )}
      </Panel>
      <Panel title='Complaints'>
        {holding.complaints.length ? (
          <ul className='space-y-3 text-[13px]'>
            {[...holding.complaints].reverse().map((c) => (
              <li key={`${c.at}${c.actorId}`} className='border-l-2 border-[#ff9830] pl-2.5'>
                {c.text}
                <span className='block text-xs text-[#8e8f9a]'>
                  {c.name}, {dateOnly(c.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-[13px] text-[#9fa0ab]'>
            Nobody has complained. The nearest homes are{' '}
            {span(holding.listing.homesM, holding.listing.place).join(' ')} away.
          </p>
        )}
      </Panel>
    </div>
  );
}
