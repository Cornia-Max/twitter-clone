import { useState } from 'react';
import cn from 'clsx';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp } from '@/os/api';
import { useAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { dateOnly, dateTime } from '../../shared/labels';
import { Badge, Button, Cell, Empty, Note, Panel, Stat, Stats, Table } from '../kit';
import { Pay } from '../pay';
import { byProgress, Floor } from './floor';
import { progressOf } from './list';
import { Facts, Steps, useRun } from './parts';
import { brief, property, usd0 } from './use';
import type { PaySource } from '@/contracts/money';
import type { Holding, Project, WorkTask } from '@/contracts/property';

const STEPS = ['Plan', 'Bids', 'Works', 'Defects', 'In service'];
const AT: Record<Project['stage'], number> = {
  planning: 0,
  bidding: 1,
  contracted: 2,
  building: 2,
  inspection: 3,
  defects: 3,
  done: 5,
  stopped: 2
};
const dayOnly = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const finish = (tasks: WorkTask[]): number => Math.max(...tasks.map((t) => t.endAt));

/** Bids, permit, schedule, changes and defects of one building site. */
export function WorksPage({
  holding,
  project,
  go
}: {
  holding: Holding;
  project?: Project;
  go: (to: string) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const service = property();
  const { run, problem } = useRun();
  if (!project || project.stage === 'planning')
    return (
      <Panel flush>
        <Empty
          action={
            <Button tone='primary' onClick={() => go(`/property/hall/${holding.id}/plan`)}>
              Plan the hall
            </Button>
          }
        >
          {project
            ? 'The plan is saved. Ask contractors for bids when it is ready.'
            : 'Nothing is planned here yet. Decide first what the hall has to carry.'}
        </Empty>
      </Panel>
    );
  const plan = service?.floorPlan(holding, project.plan, project.design);
  const late =
    project.promisedAt && project.tasks.length
      ? Math.round((finish(project.tasks) - project.promisedAt) / DAY)
      : 0;
  const open = project.defects.filter((d) => !d.fixed && (d.fixBy ?? Infinity) > now);
  return (
    <div className='grid grid-cols-1 gap-2'>
      <Panel>
        <Steps steps={STEPS} at={AT[project.stage]} dead={project.stage === 'stopped'} />
      </Panel>
      {problem}
      {project.stage === 'stopped' && (
        <Note tone='error'>
          {project.log.at(-1)?.text}. The contractor is gone; a new plan and new bids are needed to go on.
        </Note>
      )}
      {project.tasks.length > 0 && project.stage !== 'done' && (
        <Stats>
          <Stat
            label='Built'
            value={`${Math.round(progressOf(project, now) * 100)}%`}
            detail={`started ${dateOnly(project.startedAt ?? now)}`}
          />
          <Stat
            label='Ready'
            value={dayOnly(finish(project.tasks))}
            detail={`${new Date(finish(project.tasks)).getFullYear()}, promised ${dayOnly(project.promisedAt ?? now)}`}
            level={late > 0 ? 'warning' : 'plain'}
          />
          <Stat
            label='Behind'
            value={Math.max(0, late)}
            unit='days'
            level={late > 21 ? 'bad' : late > 0 ? 'warning' : 'good'}
          />
          <Stat
            label='Paid so far'
            value={brief(project.spentCents)}
            detail={`of ${brief((project.bids.find((b) => b.id === project.bidId)?.amountCents ?? 0) + project.changes.filter((c) => c.status === 'approved').reduce((sum, c) => sum + c.amountCents, 0))}`}
          />
          <Stat
            label='Change orders'
            value={project.changes.filter((c) => c.status === 'open').length}
            unit='open'
            level={project.changes.some((c) => c.status === 'open') ? 'warning' : 'plain'}
          />
          <Stat
            label='Permit'
            value={
              { filed: 'Filed', hearing: 'Hearing', granted: 'Granted', refused: 'Refused' }[
                project.permit?.status ?? 'filed'
              ]
            }
            level={
              project.permit?.status === 'refused'
                ? 'bad'
                : project.permit?.status === 'granted'
                  ? 'good'
                  : 'warning'
            }
          />
        </Stats>
      )}
      {project.stage === 'bidding' && <Bids project={project} now={now} />}
      <Permit project={project} now={now} />
      {project.changes.length > 0 && <Changes project={project} />}
      {project.stage === 'defects' && (
        <Panel
          title={`Defects, ${open.length} still open`}
          actions={
            <Button
              small
              tone='primary'
              onClick={() => run(service?.handover(project.id), 'The hall is yours to fill.')}
            >
              Take over
            </Button>
          }
          flush
        >
          <Table head={['Defect', '', 'Fixed']}>
            {project.defects.map((d) => {
              const done = d.fixed || (d.fixBy ?? Infinity) <= now;
              return (
                <tr key={d.id}>
                  <Cell className='whitespace-normal'>{d.text}</Cell>
                  <Cell>{d.serious && <Badge colour={done ? '#6e7079' : '#f2495c'}>Serious</Badge>}</Cell>
                  <Cell className={done ? 'text-[#73bf69]!' : undefined}>
                    {done ? 'Fixed' : d.fixBy ? `by ${dateOnly(d.fixBy)}` : 'no date'}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        </Panel>
      )}
      {project.tasks.length > 0 && (
        <div className='grid grid-cols-1 items-start gap-2 @5xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]'>
          <Panel title='Schedule'>
            <Gantt tasks={project.tasks} now={now} promisedAt={project.promisedAt} />
          </Panel>
          {plan && (
            <Panel title='The site today' flush>
              <Floor plan={plan} fill={byProgress(project, now)} className='max-h-[460px]' />
            </Panel>
          )}
        </div>
      )}
      <Panel title='Site diary' flush>
        <Table head={['Time', 'Entry']}>
          {project.log
            .filter((l) => l.at <= now)
            .slice(-24)
            .reverse()
            .map((l, i) => (
              <tr key={`${l.at}${i}`}>
                <Cell>{dateTime(l.at)}</Cell>
                <Cell className='whitespace-normal'>{l.text}</Cell>
              </tr>
            ))}
        </Table>
      </Panel>
    </div>
  );
}

/** On a phone the next step would open below the screen. */
const intoView = (box: HTMLElement | null): void =>
  box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

function Bids({ project, now }: { project: Project; now: number }): React.JSX.Element {
  const [chosen, setChosen] = useState<string>();
  const [source, setSource] = useState<PaySource | null>(null);
  const agreement = useAgreement(project.agreementId ?? '');
  const { run, problem } = useRun();
  const waiting = agreement?.status === 'offered';
  return (
    <Panel
      title='Bids'
      actions={
        project.askedAt && <span className='text-xs text-[#8e8f9a]'>Asked {dateOnly(project.askedAt)}</span>
      }
    >
      {waiting && (
        <div className='mb-3'>
          <Note
            action={
              <Button small tone='primary' onClick={() => openApp('docusign', `/sign/${agreement.id}`)}>
                Review and sign
              </Button>
            }
          >
            The contract with {agreement.counterpartyName} is in DocuSign. Work starts with your signature and
            the first instalment.
          </Note>
        </div>
      )}
      {project.bids.length ? (
        <div className='grid grid-cols-1 gap-2 @3xl:grid-cols-3'>
          {project.bids.map((bid) => (
            <article
              key={bid.id}
              className={cn(
                'flex flex-col rounded-[2px] border p-3 text-[13px]',
                chosen === bid.id ? 'border-[#5a8dee] bg-[#1c2538]' : 'border-[#34363d]'
              )}
            >
              <h3 className='font-medium text-white'>{bid.firm}</h3>
              <p className='text-xs text-[#8e8f9a]'>{bid.staff} employees</p>
              <p className='mt-2 text-xl font-medium text-white tabular-nums'>{usd0(bid.amountCents)}</p>
              <p>
                {bid.days} days, ready about {dateOnly(now + bid.days * DAY)}
              </p>
              {bid.letter && (
                <p className='mt-2 text-xs leading-5 whitespace-pre-line text-[#ccccdc]'>{bid.letter}</p>
              )}
              <p className='mt-2 mb-3 text-xs leading-5 text-[#ff9830]'>
                Not included: {bid.excludes.join(', ').toLowerCase()}
              </p>
              <Button
                small
                className='mt-auto self-start'
                disabled={bid.status !== 'open'}
                onClick={() => setChosen(bid.id)}
              >
                {bid.status === 'withdrawn' ? 'Withdrawn' : 'Choose'}
              </Button>
            </article>
          ))}
        </div>
      ) : (
        <p className='text-[13px] text-[#9fa0ab]'>
          Three contractors have the drawings. They need between four days and three weeks.
        </p>
      )}
      {chosen && !waiting && (
        <div key={chosen} ref={intoView} className='mt-3 grid max-w-xl grid-cols-1 gap-3'>
          <Pay value={source} onChange={setSource} />
          {problem}
          <Button
            tone='primary'
            className='justify-self-start'
            disabled={!source}
            onClick={() =>
              source && run(property()?.choose(project.id, chosen, source), 'The contract is in DocuSign.')
            }
          >
            Ask for the contract,{' '}
            {usd0(Math.round((project.bids.find((b) => b.id === chosen)?.amountCents ?? 0) * 0.25))} due at
            the start
          </Button>
        </div>
      )}
    </Panel>
  );
}

function Permit({ project, now }: { project: Project; now: number }): React.JSX.Element {
  const [paying, setPaying] = useState(false);
  const [source, setSource] = useState<PaySource | null>(null);
  const { run, problem } = useRun();
  const { permit } = project;
  const may = (!permit || permit.status === 'refused') && project.stage !== 'done';
  const visit = permit?.visitId
    ? tryService('outside')
        ?.visits()
        .find((v) => v.id === permit.visitId)
    : undefined;
  const fee = property()?.permitFeeCents(project) ?? 0;
  return (
    <Panel
      title='Permit'
      actions={
        may && (
          <Button small aria-expanded={paying} onClick={() => setPaying(!paying)}>
            {permit ? 'Apply again' : 'Apply now'}
          </Button>
        )
      }
    >
      {permit ? (
        <div className='grid grid-cols-1 gap-3 @3xl:grid-cols-2'>
          <Facts
            rows={[
              ['Filed', dateOnly(permit.filedAt)],
              [
                'Status',
                {
                  filed: 'With the building department',
                  hearing: 'Goes to a public hearing',
                  granted: 'Granted',
                  refused: 'Refused'
                }[permit.status]
              ],
              ...(permit.status === 'filed' || permit.status === 'hearing'
                ? ([
                    [
                      'Decision',
                      `${dateOnly(permit.decideAt)}, ${Math.max(0, Math.ceil((permit.decideAt - now) / DAY))} days`
                    ]
                  ] as [string, string][])
                : []),
              ...(permit.why ? ([['Reason', permit.why]] as [string, string][]) : [])
            ]}
          />
          <div className='text-[13px]'>
            {visit?.status === 'open' && (
              <Button small className='mb-2' onClick={() => openApp('outside', `/visit/${visit.id}`)}>
                Hearing {visit.at ? dateTime(visit.at) : ''}
              </Button>
            )}
            {permit.conditions.length > 0 && (
              <>
                <p className='text-xs text-[#9fa0ab]'>Conditions</p>
                <ul className='mb-2 list-disc pl-4'>
                  {permit.conditions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
            <p className='text-xs text-[#9fa0ab]'>
              {permit.objections.length ? 'Objections' : 'Nobody has objected.'}
            </p>
            <ul className='space-y-2'>
              {permit.objections.map((o) => (
                <li key={`${o.actorId}${o.at}`} className='border-l-2 border-[#ff9830] pl-2.5'>
                  {o.text}
                  <span className='block text-xs text-[#8e8f9a]'>
                    {o.name}, {dateOnly(o.at)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <p className='text-[13px] text-[#9fa0ab]'>
          Not filed yet. The contractor files it with the first instalment; applying earlier saves time.
        </p>
      )}
      {paying && may && (
        <div className='mt-3 grid max-w-xl grid-cols-1 gap-3 border-t border-[#25272d] pt-3'>
          <Pay value={source} onChange={setSource} />
          {problem}
          <Button
            tone='primary'
            className='justify-self-start'
            disabled={!source}
            onClick={() =>
              source &&
              run(property()?.filePermit(project.id, source), 'The town has your application.') &&
              setPaying(false)
            }
          >
            Pay {usd(fee)} and file
          </Button>
        </div>
      )}
    </Panel>
  );
}

function Changes({ project }: { project: Project }): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(project.payWith ?? null);
  const { run, problem } = useRun();
  const open = project.changes.filter((c) => c.status === 'open');
  return (
    <Panel title='Change orders' flush>
      <Table head={['What', 'Price', 'Days', '']} right={[1, 2]}>
        {[...project.changes].reverse().map((c) => (
          <tr key={c.id}>
            <Cell className='whitespace-normal'>
              <span className='text-[#e6e6f0]'>{c.title}</span>
              <span className='block text-xs text-[#8e8f9a]'>
                {c.reason}, {dateOnly(c.at)}
              </span>
            </Cell>
            <Cell right>{usd0(c.amountCents)}</Cell>
            <Cell right>+{c.days}</Cell>
            <Cell right>
              {c.status === 'open' ? (
                <span className='inline-flex gap-1.5'>
                  <Button
                    small
                    onClick={() => source && run(property()?.decideChange(project.id, c.id, false, source))}
                  >
                    Refuse
                  </Button>
                  <Button
                    small
                    tone='primary'
                    disabled={!source}
                    onClick={() =>
                      source &&
                      run(property()?.decideChange(project.id, c.id, true, source), 'Approved and paid')
                    }
                  >
                    Approve
                  </Button>
                </span>
              ) : (
                <Badge colour={c.status === 'approved' ? '#73bf69' : '#6e7079'}>
                  {c.status === 'approved' ? 'Approved' : 'Refused'}
                </Badge>
              )}
            </Cell>
          </tr>
        ))}
      </Table>
      {open.length > 0 && (
        <div className='grid max-w-xl grid-cols-1 gap-3 border-t border-[#25272d] p-3'>
          <p className='text-xs text-[#8e8f9a]'>
            The work concerned stands still until you decide. What you refuse stays as it is and ends up on
            the defects list.
          </p>
          <Pay value={source} onChange={setSource} />
          {problem}
        </div>
      )}
    </Panel>
  );
}

const TRADE: Record<WorkTask['trade'], string> = {
  design: '#8ab8ff',
  permit: '#fade2a',
  civil: '#c4875a',
  electrical: '#ff9830',
  mechanical: '#5cc8d7',
  supply: '#6e7aa8',
  fibre: '#73bf69',
  utility: '#fade2a',
  testing: '#b877d9'
};
/** Tasks over time. The outlined ones decide when everything is ready. */
export function Gantt({
  tasks,
  now,
  promisedAt
}: {
  tasks: WorkTask[];
  now: number;
  promisedAt?: number;
}): React.JSX.Element {
  const from = Math.min(...tasks.map((t) => t.startAt));
  const to = Math.max(finish(tasks), promisedAt ?? 0) + 3 * DAY;
  const at = (t: number): string => `${Math.min(100, Math.max(0, ((t - from) / (to - from)) * 100))}%`;
  const months: number[] = [];
  const first = new Date(from);
  for (let i = 1; ; i++) {
    const month = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1);
    if (month > to) break;
    months.push(month);
  }
  const every = Math.ceil(months.length / 7);
  return (
    <div className='text-xs'>
      <div className='relative ml-[38%] h-5 text-[#8e8f9a]'>
        {months.map((m, i) =>
          i % every ? null : (
            <span key={m} className='absolute' style={{ left: at(m) }}>
              {new Date(m).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}
            </span>
          )
        )}
      </div>
      <ul>
        {tasks.map((task) => {
          const slipped = task.delays.reduce((sum, d) => sum + d.days, 0);
          const running = !!task.startedAt && !task.doneAt;
          const share = task.doneAt
            ? 1
            : running
              ? Math.min(1, (now - task.startAt) / Math.max(1, task.endAt - task.startAt))
              : 0;
          return (
            <li key={task.id} className='flex min-h-6 items-center border-t border-[#25272d] py-0.5'>
              <span
                className={cn(
                  'w-[38%] shrink-0 pr-2 leading-4',
                  task.doneAt ? 'text-[#8e8f9a]' : running ? 'text-white' : 'text-[#ccccdc]'
                )}
              >
                {task.title}
              </span>
              <span className='relative h-5 flex-1'>
                {months.map((m) => (
                  <span key={m} className='absolute inset-y-0 w-px bg-[#25272d]' style={{ left: at(m) }} />
                ))}
                <span
                  className={cn(
                    'absolute top-1 h-3 overflow-hidden rounded-[1px]',
                    task.critical && !task.doneAt && 'ring-1 ring-[#f2495c]'
                  )}
                  style={{
                    left: at(task.startAt),
                    width: `max(3px, calc(${at(task.endAt)} - ${at(task.startAt)}))`,
                    background: `color-mix(in srgb, ${TRADE[task.trade]} 30%, #181b1f)`
                  }}
                  title={[
                    `${dateOnly(task.startAt)} to ${dateOnly(task.endAt)}`,
                    ...task.delays.map((d) => `${d.days} days: ${d.why}`)
                  ].join('\n')}
                >
                  <span
                    className='block h-full'
                    style={{ width: `${share * 100}%`, background: TRADE[task.trade] }}
                  />
                </span>
                {slipped > 0 && (
                  <span
                    className='absolute top-0.5 pl-1 text-[10px] whitespace-nowrap text-[#ff9830]'
                    style={
                      Number.parseFloat(at(task.endAt)) > 88
                        ? { right: `calc(100% - ${at(task.startAt)} + 4px)` }
                        : { left: at(task.endAt) }
                    }
                  >
                    +{slipped} d
                  </span>
                )}
                {promisedAt && (
                  <span
                    className='absolute inset-y-0 w-px bg-[#73bf69]/60'
                    style={{ left: at(promisedAt) }}
                  />
                )}
                {now < to && now > from && (
                  <span className='absolute inset-y-0 w-px bg-[#ff780a]' style={{ left: at(now) }} />
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className='mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[#8e8f9a]'>
        <span className='flex items-center gap-1.5'>
          <span className='h-3 w-px bg-[#ff780a]' /> Today
        </span>
        <span className='flex items-center gap-1.5'>
          <span className='h-3 w-px bg-[#73bf69]' /> Promised
        </span>
        <span className='flex items-center gap-1.5'>
          <span className='h-2 w-4 rounded-[1px] ring-1 ring-[#f2495c]' /> Decides the end date
        </span>
      </p>
    </div>
  );
}
