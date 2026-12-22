import { useState } from 'react';
import { plural } from '@/ui/format';
import { useEmployees } from '@/world/company';
import { changeSetup, HEALTH_PLANS } from '../../engine/payroll';
import { payroll, staff } from '../../engine/state';
import { usd } from '../../engine/words';
import { Btn, Card, Facts, Modal, Page, Pick, Pill, Title } from './kit';

/** Health insurance and the 401(k). Both change every paycheck from the open pay period on. */
export function Benefits(): React.JSX.Element {
  const setup = payroll.use((s) => s.setup)!;
  const files = staff.use((s) => s.files);
  const team = useEmployees().filter((e) => !files[e.id]?.contractor);
  const [open, setOpen] = useState<'health' | 'retirement'>();
  const plan = HEALTH_PLANS.find(({ id }) => id === setup.health?.planId);
  const mine = plan ? Math.round(plan.cents * setup.health!.companyPart) : 0;
  return (
    <Page title='Benefits' text='What people get on top of their pay. Costs are part of every payroll.'>
      <Title>Health insurance</Title>
      <Card className='p-5'>
        {plan ? (
          <>
            <div className='flex items-start justify-between gap-3'>
              <h3 className='text-[17px] font-semibold'>{plan.name}</h3>
              <Pill tone='good'>Active</Pill>
            </div>
            <Facts
              rows={[
                ['Deductible', plan.deductible],
                ['Price', `${usd(plan.cents)} per person and month`],
                ['You pay', `${Math.round(setup.health!.companyPart * 100)}%, ${usd(mine)}`],
                [
                  'Covers',
                  `${plural(team.length, 'person', 'people')}, ${usd(mine * team.length)} a month for you`
                ]
              ]}
            />
            <div className='mt-3 flex gap-3'>
              <Btn look='line' onClick={() => setOpen('health')}>
                Change plan
              </Btn>
              <Btn look='link' onClick={() => changeSetup({ health: null })}>
                Cancel insurance
              </Btn>
            </div>
          </>
        ) : (
          <>
            <p className='text-[15px] leading-6 text-(--g-soft)'>
              You do not offer health insurance. In a small company it is often what decides between two
              offers.
            </p>
            <Btn className='mt-4' onClick={() => setOpen('health')}>
              Compare plans
            </Btn>
          </>
        )}
      </Card>
      <Title>401(k) retirement plan</Title>
      <Card className='p-5'>
        {setup.retirement ? (
          <>
            <Facts
              rows={[
                ['You match', `up to ${Math.round(setup.retirement.match * 100)}% of the pay`],
                [
                  'Saving now',
                  `${plural(team.filter((e) => (files[e.id]?.saves ?? 0) > 0).length, 'person', 'people')} of ${team.length}`
                ]
              ]}
            />
            <div className='mt-3 flex gap-3'>
              <Btn look='line' onClick={() => setOpen('retirement')}>
                Change match
              </Btn>
              <Btn look='link' onClick={() => changeSetup({ retirement: null })}>
                End the plan
              </Btn>
            </div>
          </>
        ) : (
          <>
            <p className='text-[15px] leading-6 text-(--g-soft)'>
              People put part of their pay aside before income tax, and you can add to it.
            </p>
            <Btn className='mt-4' onClick={() => setOpen('retirement')}>
              Start a 401(k)
            </Btn>
          </>
        )}
      </Card>
      <Modal open={open === 'health'} onClose={() => setOpen(undefined)} title='Health insurance'>
        {open === 'health' && <HealthForm heads={team.length} onDone={() => setOpen(undefined)} />}
      </Modal>
      <Modal open={open === 'retirement'} onClose={() => setOpen(undefined)} title='401(k)'>
        {open === 'retirement' && <MatchForm onDone={() => setOpen(undefined)} />}
      </Modal>
    </Page>
  );
}
function HealthForm({ heads, onDone }: { heads: number; onDone: () => void }): React.JSX.Element {
  const now = payroll.use((s) => s.setup?.health);
  const [id, setId] = useState(now?.planId ?? 'silver');
  const [part, setPart] = useState(now?.companyPart ?? 0.8);
  const plan = HEALTH_PLANS.find((p) => p.id === id)!;
  return (
    <div className='space-y-4 pb-3'>
      {HEALTH_PLANS.map((p) => (
        <label
          key={p.id}
          className='flex cursor-pointer items-center gap-3 rounded-md border border-(--g-edge) p-4 text-[15px] leading-6 has-checked:border-(--g-teal) has-checked:bg-(--g-tint)'
        >
          <input
            type='radio'
            name='plan'
            className='size-4 accent-(--g-teal)'
            checked={id === p.id}
            onChange={() => setId(p.id)}
          />
          <span className='flex-1'>
            <b className='block font-semibold'>{p.name}</b>
            <span className='text-(--g-soft)'>Deductible {p.deductible}</span>
          </span>
          {usd(p.cents)}
        </label>
      ))}
      <Pick
        label='You pay'
        value={part}
        hint={`${usd(Math.round(plan.cents * part))} per person and month${heads ? `, ${usd(Math.round(plan.cents * part) * heads)} for your team` : ''}. The rest comes out of their pay before taxes.`}
        onChange={({ target }) => setPart(Number(target.value))}
      >
        {[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((p) => (
          <option key={p} value={p}>
            {Math.round(p * 100)}% of the premium
          </option>
        ))}
      </Pick>
      <div className='flex justify-end'>
        <Btn onClick={() => (changeSetup({ health: { planId: id, companyPart: part } }), onDone())}>Save</Btn>
      </div>
    </div>
  );
}
function MatchForm({ onDone }: { onDone: () => void }): React.JSX.Element {
  const now = payroll.use((s) => s.setup?.retirement);
  const [match, setMatch] = useState(now?.match ?? 0.04);
  return (
    <div className='space-y-4 pb-3'>
      <Pick
        label='Match what people save, up to'
        value={match}
        hint='Paid with every payroll, only for those who save.'
        onChange={({ target }) => setMatch(Number(target.value))}
      >
        {[0, 0.03, 0.04, 0.05, 0.06].map((m) => (
          <option key={m} value={m}>
            {m ? `${Math.round(m * 100)}% of the pay` : 'No match'}
          </option>
        ))}
      </Pick>
      <div className='flex justify-end'>
        <Btn onClick={() => (changeSetup({ retirement: { match } }), onDone())}>Save</Btn>
      </div>
    </div>
  );
}
