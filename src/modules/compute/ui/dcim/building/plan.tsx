import { useMemo, useState } from 'react';
import cn from 'clsx';
import { Button, Field, Input, Note, Panel, Select, Stat, Stats } from '../kit';
import { kw } from '../logic';
import { Floor } from './floor';
import { Facts, numberOf, useRun } from './parts';
import { area, brief, property, usd0 } from './use';
import type { HallPlan, Holding, Project } from '@/contracts/property';

const CHOICES = {
  cooling: [
    ['air', 'Air, chillers outside'],
    ['evaporative', 'Evaporative, needs water'],
    ['liquid', 'Liquid to the chip']
  ],
  redundancy: [
    ['N', 'N: nothing spare'],
    ['N+1', 'N+1: one spare unit'],
    ['2N', '2N: everything twice']
  ],
  shape: [
    ['hall', 'Hall inside the building'],
    ['containers', 'Modules in the yard']
  ],
  security: [
    ['fence', 'Fence and locks'],
    ['cameras', 'Cameras and card doors'],
    ['guards', 'Guards around the clock']
  ]
} as const;

function Count({
  label,
  value,
  onChange,
  hint
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
}): React.JSX.Element {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(String(value));
  }
  return (
    <Field label={label} hint={hint}>
      <Input
        inputMode='numeric'
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (/\d/.test(e.target.value)) onChange(numberOf(e.target.value));
        }}
        onBlur={() => setText(String(value))}
      />
    </Field>
  );
}
const Tick = ({
  label,
  checked,
  onChange
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}): React.JSX.Element => (
  <label className='flex items-center gap-2 text-[13px]'>
    <input
      type='checkbox'
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className='size-4 accent-[#5a8dee]'
    />
    {label}
  </label>
);

/** Every decision about the hall with what it costs, needs and does to the neighbours, while one decides. */
export function PlanPage({
  holding,
  project,
  go
}: {
  holding: Holding;
  project?: Project;
  go: (to: string) => void;
}): React.JSX.Element | null {
  const service = property();
  const fixed = !!project && !['planning', 'bidding', 'stopped'].includes(project.stage);
  const [plan, setPlan] = useState<HallPlan | undefined>(
    () => project?.plan ?? service?.defaultPlan(holding)
  );
  const [name, setName] = useState(project?.name ?? '');
  const { run, problem } = useRun();
  const design = useMemo(
    () => (plan && service ? service.design(holding, plan) : undefined),
    [plan, service, holding]
  );
  if (!service || !plan || !design) return null;
  const set = (change: Partial<HallPlan>): void => setPlan({ ...plan, ...change });
  const pick = <K extends keyof typeof CHOICES>(key: K, label: string): React.JSX.Element => (
    <Field label={label}>
      <Select value={plan[key]} onChange={(e) => set({ [key]: e.target.value })}>
        {CHOICES[key].map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </Select>
    </Field>
  );
  const stops = design.issues.some((i) => i.stops);
  const short = design.meterKw > holding.grid.contractKw;
  const loud = design.homesDb > design.nightLimitDb;
  const save = (): Project => service.savePlan(holding.id, plan, name);
  return (
    <div className='grid grid-cols-1 gap-2'>
      <Stats>
        <Stat
          label='For computers'
          value={kw(design.itKw)}
          detail={`${plan.racks} racks of ${plan.rackKw} kW`}
        />
        <Stat
          label='At the meter, hottest hour'
          value={kw(design.meterKw)}
          level={short ? 'warning' : 'plain'}
          detail={`${kw(holding.grid.contractKw)} allowed today`}
        />
        <Stat
          label='PUE over the year'
          value={design.pue.toFixed(2)}
          detail={design.waterM3Day ? `${Math.round(design.waterM3Day)} m³ of water a day` : 'No water'}
        />
        <Stat
          label='Noise at the homes'
          value={design.homesDb.toFixed(0)}
          unit='dB(A)'
          level={loud ? 'bad' : 'good'}
          detail={`${design.nightLimitDb} dB(A) allowed at night`}
        />
        <Stat
          label='Building works'
          value={brief(design.totalUsd * 100)}
          detail={`${usd0((design.totalUsd / Math.max(1, design.itKw)) * 100)} per kW`}
        />
        <Stat
          label='Floor needed'
          value={area(design.hallM2 + design.roomsM2, holding.listing.place).split(' ')[0]}
          unit={area(1, holding.listing.place).replace(/^\S+ /, '')}
          detail={`${area(design.yardM2, holding.listing.place)} of yard`}
        />
      </Stats>
      {design.issues.map((issue) => (
        <Note key={issue.text} tone={issue.stops ? 'error' : 'warning'}>
          {issue.text}
        </Note>
      ))}
      <div className='grid grid-cols-1 items-start gap-2 @4xl:grid-cols-[320px_minmax(0,1fr)]'>
        <Panel title='What you decide'>
          <fieldset disabled={fixed} className={cn('grid grid-cols-2 gap-3', fixed && 'opacity-60')}>
            <div className='col-span-2'>
              <Field label='Name of the hall'>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`${holding.title} hall`}
                />
              </Field>
            </div>
            <Count
              label='Racks'
              value={plan.racks}
              onChange={(racks) => set({ racks: Math.min(4000, Math.max(1, Math.round(racks))) })}
            />
            <Count
              label='kW per rack'
              value={plan.rackKw}
              onChange={(rackKw) => set({ rackKw: Math.min(200, Math.max(1, rackKw)) })}
            />
            <div className='col-span-2'>{pick('cooling', 'Cooling')}</div>
            <div className='col-span-2'>{pick('redundancy', 'Spare units')}</div>
            <div className='col-span-2'>{pick('shape', 'How it is built')}</div>
            <Field label='UPS'>
              <Select
                value={plan.upsMinutes}
                onChange={(e) => set({ upsMinutes: Number(e.target.value) as 5 | 10 | 15 })}
              >
                {[5, 10, 15].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </Select>
            </Field>
            <Field label='Diesel'>
              <Select
                value={plan.generatorHours}
                onChange={(e) => set({ generatorHours: Number(e.target.value) })}
              >
                {[0, 8, 24, 48, 72, 96].map((h) => (
                  <option key={h} value={h}>
                    {h ? `${h} hours` : 'No generators'}
                  </option>
                ))}
              </Select>
            </Field>
            <Count
              label='Batteries, kWh'
              value={plan.batteryKwh}
              onChange={(batteryKwh) => set({ batteryKwh })}
            />
            <Count
              label='Solar, kWp'
              value={plan.solarKwp}
              onChange={(solarKwp) => set({ solarKwp })}
              hint={`${Math.round(design.solarMaxKwp)} fit`}
            />
            <Field label='Fibre carriers'>
              <Select
                value={plan.carriers}
                onChange={(e) => set({ carriers: Number(e.target.value) as 1 | 2 | 3 })}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Field>
            {pick('security', 'Security')}
            <div className='col-span-2 grid gap-2'>
              {plan.generatorHours > 0 && (
                <Tick
                  label='Contract for diesel deliveries'
                  checked={plan.refuel}
                  onChange={(refuel) => set({ refuel })}
                />
              )}
              <Tick
                label='Second line from another substation'
                checked={plan.secondFeeder}
                onChange={(secondFeeder) => set({ secondFeeder })}
              />
              <Tick
                label='Buy a used transformer, do not wait'
                checked={plan.usedTransformer}
                onChange={(usedTransformer) => set({ usedTransformer })}
              />
              <Tick
                label='Sound walls around the coolers'
                checked={plan.screened}
                onChange={(screened) => set({ screened })}
              />
              <Tick
                label='Work at night: faster, dearer, louder'
                checked={plan.nightShifts}
                onChange={(nightShifts) => set({ nightShifts })}
              />
            </div>
          </fieldset>
        </Panel>
        <div className='grid grid-cols-1 gap-2'>
          <Panel title='Floor plan' flush>
            <Floor plan={service.floorPlan(holding, plan, design)} className='max-h-[520px]' />
          </Panel>
          <Panel
            title='Estimate'
            actions={<b className='text-[13px] text-[#e6e6f0]'>{usd0(design.totalUsd * 100)}</b>}
          >
            <Facts
              rows={[
                ...design.costs.map(({ label, usd }): [string, string] => [label, usd0(usd * 100)]),
                ['UPS', `${design.ups.units} × ${design.ups.unitKw} kW`],
                ['Coolers', `${design.coolers.units} × ${design.coolers.unitKw} kW`],
                ...(design.generators.units
                  ? ([
                      [
                        'Generators',
                        `${design.generators.units} × ${design.generators.unitKw} kW, ${Math.round(design.generators.litres).toLocaleString('en-US')} l`
                      ]
                    ] as [string, string][])
                  : []),
                ['Transformer', `${design.transformerKva.toLocaleString('en-US')} kVA`]
              ]}
            />
          </Panel>
        </div>
      </div>
      {problem}
      {!fixed && (
        <div className='sticky bottom-0 -mx-2 flex flex-wrap items-center gap-2 border-t border-[#25272d] bg-[#181b1f] px-3 py-2.5 @3xl:-mx-3'>
          <Button onClick={() => (save(), run({ ok: true }, 'Plan saved'))}>Save plan</Button>
          <Button
            tone='primary'
            disabled={stops}
            onClick={() => {
              if (run(service.askBids(save().id), 'The drawings are with three contractors.'))
                go(`/property/hall/${holding.id}/works`);
            }}
          >
            Ask three contractors for bids
          </Button>
          {short && (
            <Button
              tone='ghost'
              onClick={() => (
                save(),
                go(`/property/hall/${holding.id}/grid?kw=${Math.ceil(design.meterKw / 10) * 10}`)
              )}
            >
              Apply for {kw(Math.ceil(design.meterKw / 10) * 10)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
