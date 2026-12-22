import { useState } from 'react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { useActor } from '@/world/actors';
import { useAgreement } from '@/world/agreements';
import { dateOnly } from '../../shared/labels';
import { Badge, Button, Empty, Field, Input, Meter, Note, Panel, Stat, Stats } from '../kit';
import { kw } from '../logic';
import { Facts, numberOf, useRun } from './parts';
import { property, usd0 } from './use';
import type { GridStudy, Holding, Project } from '@/contracts/property';

const STATUS: Record<GridStudy['status'], [string, string]> = {
  studying: ['Being studied', '#5794f2'],
  offered: ['Offer of the utility', '#ff9830'],
  accepted: ['Under construction', '#b877d9'],
  energised: ['Connected', '#73bf69'],
  refused: ['Refused', '#f2495c'],
  withdrawn: ['Withdrawn', '#6e7079']
};

/** What the street can give, what the utility wants for more, and how long it takes. */
export function GridPage({
  holding,
  project,
  wanted
}: {
  holding: Holding;
  project?: Project;
  wanted?: number;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const { grid } = holding;
  const { feeder } = grid;
  const planner = useActor(grid.plannerId);
  const [load, setLoad] = useState(
    String(wanted ?? (project ? Math.ceil(project.design.meterKw / 10) * 10 : ''))
  );
  const [second, setSecond] = useState(project?.plan.secondFeeder ?? false);
  const [used, setUsed] = useState(project?.plan.usedTransformer ?? false);
  const [note, setNote] = useState('');
  const [flexible, setFlexible] = useState(String(grid.flexible?.kw ?? ''));
  const { run, problem } = useRun();
  const flex = useRun();
  const free = Math.max(0, feeder.limitKw - feeder.othersKw - grid.contractKw);
  const studying = grid.studies.some((s) => s.status === 'studying');
  const warning = grid.warnings.at(-1);
  return (
    <div className='grid grid-cols-1 gap-2'>
      {warning && now - warning.at < 40 * DAY && (
        <Note tone='error'>
          The utility measured {kw(warning.kw)} on {dateOnly(warning.at)}, more than the {kw(grid.contractKw)}{' '}
          you may take. Whoever goes on is disconnected.
        </Note>
      )}
      <Stats>
        <Stat
          label='Allowed at the meter'
          value={kw(grid.contractKw)}
          detail={project ? `${kw(project.design.meterKw)} planned` : undefined}
          level={project && project.design.meterKw > grid.contractKw ? 'warning' : 'plain'}
        />
        <Stat label='Transformer' value={grid.transformerKva.toLocaleString('en-US')} unit='kVA' />
        <Stat label='Line carries' value={kw(feeder.limitKw)} detail={`${feeder.kv} kV, ${feeder.name}`} />
        <Stat
          label='Others on a hot evening'
          value={kw(feeder.othersKw)}
          detail={`${feeder.homes.toLocaleString('en-US')} homes`}
        />
        <Stat label='Left on the line' value={kw(free)} level={free < 200 ? 'warning' : 'good'} />
        <Stat
          label='Substation'
          value={feeder.substation.km.toFixed(1)}
          unit='km'
          detail={feeder.substation.name}
        />
      </Stats>
      <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='grid grid-cols-1 gap-2'>
          {grid.studies.length ? (
            [...grid.studies].reverse().map((s) => <Study key={s.id} holding={holding} study={s} now={now} />)
          ) : (
            <Panel flush>
              <Empty>
                No application yet. For loads above what is allowed today the utility studies the line first,
                which takes weeks, then names works, a price and a date.
              </Empty>
            </Panel>
          )}
        </div>
        <div className='grid grid-cols-1 gap-2'>
          <Panel title='Apply for more power'>
            <form
              className='grid grid-cols-1 gap-3'
              onSubmit={(event) => {
                event.preventDefault();
                run(
                  property()?.askGrid(holding.id, {
                    kw: numberOf(load),
                    secondFeeder: second,
                    usedTransformer: used,
                    note
                  }),
                  'The utility has your application.'
                );
              }}
            >
              <Field
                label='Load in kW'
                hint={
                  project ? `The plan needs ${kw(project.design.meterKw)} in the hottest hour.` : undefined
                }
              >
                <Input inputMode='numeric' value={load} onChange={(e) => setLoad(e.target.value)} />
              </Field>
              <label className='flex items-center gap-2 text-[13px]'>
                <input
                  type='checkbox'
                  className='size-4 accent-[#5a8dee]'
                  checked={second}
                  onChange={(e) => setSecond(e.target.checked)}
                />{' '}
                Second line from another substation
              </label>
              <label className='flex items-center gap-2 text-[13px]'>
                <input
                  type='checkbox'
                  className='size-4 accent-[#5a8dee]'
                  checked={used}
                  onChange={(e) => setUsed(e.target.checked)}
                />{' '}
                We bring our own transformer
              </label>
              <Field label='Remarks'>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder='When you need it, in which steps'
                />
              </Field>
              {problem}
              <Button
                type='submit'
                tone='primary'
                disabled={studying || !!holding.endedAt}
                className='justify-self-start'
              >
                {studying ? 'Study is running' : 'Send application'}
              </Button>
            </form>
          </Panel>
          <Panel title='Paid for switching off'>
            <form
              className='grid grid-cols-1 gap-2'
              onSubmit={(event) => {
                event.preventDefault();
                flex.run(
                  property()?.setFlexible(holding.id, numberOf(flexible)),
                  numberOf(flexible) ? 'You are in the programme.' : 'You left the programme.'
                );
              }}
            >
              <Field
                label='Kilowatts you can drop'
                hint={
                  grid.flexible
                    ? `${usd0(grid.flexible.kw * grid.flexible.perKwCents)} a month since ${dateOnly(grid.flexible.since)}. When the line sags, your servers slow down first.`
                    : 'On hot evenings the utility pays large users who take less when it calls.'
                }
              >
                <Input
                  inputMode='numeric'
                  value={flexible}
                  onChange={(e) => setFlexible(e.target.value)}
                  placeholder='0'
                />
              </Field>
              {flex.problem}
              <Button type='submit' small className='justify-self-start'>
                {grid.flexible ? 'Change' : 'Join'}
              </Button>
            </form>
          </Panel>
          <Panel title='Who decides'>
            <Facts
              rows={[
                ['Utility', feeder.utility],
                ['Planner', planner?.name ?? ''],
                ['Mail', grid.utilityMail],
                ...(feeder.sensitive ? ([['Also on the line', feeder.sensitive]] as [string, string][]) : [])
              ]}
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Study({
  holding,
  study,
  now
}: {
  holding: Holding;
  study: GridStudy;
  now: number;
}): React.JSX.Element {
  const agreement = useAgreement(study.agreementId ?? '');
  const { run, problem } = useRun();
  const [label, colour] = STATUS[study.status];
  const total = Math.max(1, ...study.works.map((w) => w.weeks));
  const signed = agreement && agreement.status !== 'offered';
  return (
    <Panel
      title={`${kw(study.askedKw)}, asked ${dateOnly(study.askedAt)}`}
      actions={<Badge colour={colour}>{label}</Badge>}
    >
      {study.status === 'studying' ? (
        <div className='grid gap-2 text-[13px]'>
          <Meter
            share={(now - study.askedAt) / Math.max(1, study.readyAt - study.askedAt)}
            label='Study'
            warnAt={2}
            badAt={3}
          />
          <p className='text-[#9fa0ab]'>
            The result is expected around {dateOnly(study.readyAt)}. It comes by e-mail.
          </p>
        </div>
      ) : (
        <div className='grid grid-cols-1 gap-3 text-[13px]'>
          <ul className='space-y-2'>
            {study.works.map((w) => (
              <li key={w.title} className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-4'>
                <span className='text-[#e6e6f0]'>{w.title}</span>
                <span className='text-right tabular-nums'>
                  {usd0(w.costCents)}, {w.weeks} weeks
                </span>
                <span className='text-xs text-[#8e8f9a]'>{w.why}</span>
                <span className='col-span-2 mt-1 h-1.5 bg-[#25272d]'>
                  <span
                    className='block h-full bg-[#fade2a]/70'
                    style={{ width: `${(w.weeks / total) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <Facts
            rows={[
              ['At once', kw(study.nowKw)],
              ['After the works', kw(study.offeredKw)],
              ['Your share', <b key='c'>{usd0(study.costCents)}</b>],
              ['Takes', `${study.weeks} weeks from payment`],
              ...(study.readyBy && study.status === 'accepted'
                ? ([['Now expected', dateOnly(study.readyBy)]] as [string, string][])
                : [])
            ]}
          />
          {study.note && <p className='text-[#e0e0ea]'>{study.note}</p>}
          {problem}
          {study.status === 'offered' &&
            (agreement ? (
              <Button
                tone='primary'
                className='justify-self-start'
                onClick={() =>
                  openApp('docusign', signed ? `/agreements/${agreement.id}` : `/sign/${agreement.id}`)
                }
              >
                {signed ? 'Pay in DocuSign' : 'Review and sign'}
              </Button>
            ) : (
              <Button
                tone='primary'
                className='justify-self-start'
                onClick={() =>
                  run(property()?.acceptGrid(holding.id, study.id), 'The contract is in DocuSign.')
                }
              >
                Accept for {usd0(study.costCents)}
              </Button>
            ))}
        </div>
      )}
    </Panel>
  );
}
