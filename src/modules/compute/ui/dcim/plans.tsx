import { useMemo, useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { usd } from '@/world/money';
import { allRegions, datacenter, regionById } from '../../engine';
import { cityOf, countryName, rate } from '../shared/labels';
import { Button, Empty, Field, Input, Modal, Note, Panel, Select } from './kit';
import { kw, MONTH_HOURS } from './logic';
import { Pay } from './pay';
import type { SiteKind, SitePlan } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

const KINDS: Record<SiteKind, string> = {
  home: 'Your home',
  colo: 'Colocation',
  lease: 'Leased building',
  build: 'Own construction'
};
type Sort = 'monthly' | 'upfront' | 'lead' | 'energy';
const SORTS: Record<Sort, { label: string; by: (p: SitePlan) => number }> = {
  monthly: { label: 'Cost per kW and month', by: (p) => fullMonth(p) / p.powerKw },
  upfront: { label: 'Paid at signing', by: (p) => p.upfrontCents },
  lead: { label: 'Time to handover', by: (p) => p.leadDays },
  energy: { label: 'Electricity price', by: (p) => p.kwhCents }
};
/** Rent and metered power with the site at its full load. */
const fullMonth = (p: SitePlan): number => p.monthlyCents + p.powerKw * MONTH_HOURS * p.kwhCents;
const leadText = (days: number): string =>
  days === 0 ? 'Immediately' : days < 60 ? `${days} days` : `${Math.round(days / 30.4)} months`;

function Sign({
  plan,
  onClose,
  go
}: {
  plan: SitePlan;
  onClose: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sign = (): void => {
    if (!source) return setError('Choose how to pay.');
    const result = datacenter.open(plan.id, { name, source });
    if (!result.ok) return setError(result.message);
    toast(plan.leadDays ? `${result.site.name}: contract signed` : `${result.site.name} is ready`);
    go(`/site/${result.site.id}`);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={
        plan.kind === 'home'
          ? 'Use this space'
          : plan.kind === 'build'
            ? 'Start construction'
            : 'Sign the agreement'
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={sign}>
            {plan.upfrontCents ? `Sign and pay ${usd(plan.upfrontCents)}` : 'Use this space'}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4 text-[13px]'>
        <p className='text-sm font-medium text-white'>{plan.name}</p>
        <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 tabular-nums'>
          {(
            [
              ['Paid now', usd(plan.upfrontCents)],
              ['Per month', plan.monthlyCents ? `${usd(plan.monthlyCents)}, from handover` : 'Nothing'],
              ['Electricity', `${rate(plan.kwhCents)} per kWh of server load, cooling included`],
              ['Handover', leadText(plan.leadDays)],
              [
                'Term',
                plan.termMonths
                  ? `${plan.termMonths} months. Leaving early costs the rest of it, at most a year.`
                  : 'None'
              ]
            ] as const
          ).map(([label, value]) => (
            <div key={label} className='contents'>
              <dt className='text-[#8e8f9a]'>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Field label='Name of the site'>
          <Input
            name='site-name'
            value={name}
            maxLength={40}
            placeholder={plan.name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        <p className='text-xs text-[#8e8f9a]'>
          Monthly invoices are charged to the same method. You can change it later.
        </p>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

/** Every place where servers could stand, side by side. */
export function Plans({
  initialRegion,
  go
}: {
  initialRegion: string;
  go: (to: string) => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<SiteKind | ''>('');
  const [region, setRegion] = useState(initialRegion);
  const [power, setPower] = useState('');
  const [sort, setSort] = useState<Sort>('upfront');
  const [signing, setSigning] = useState<SitePlan | null>(null);
  const all = useMemo(() => datacenter.plans(), []);
  const regions = useMemo(() => allRegions().filter((r) => all.some((p) => p.regionId === r.id)), [all]);
  const shown = all
    .filter(
      (p) =>
        (!kind || p.kind === kind) &&
        (!region || p.regionId === region) &&
        (!power || p.powerKw >= Number(power))
    )
    .sort((a, b) => SORTS[sort].by(a) - SORTS[sort].by(b));
  return (
    <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
      <Panel>
        <div className='grid grid-cols-2 gap-3 @3xl:grid-cols-4'>
          <Field label='Kind'>
            <Select value={kind} onChange={(e) => setKind(e.target.value as SiteKind | '')}>
              <option value=''>All kinds</option>
              {Object.entries(KINDS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label='Region'>
            <Select value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value=''>All regions</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.city}, {r.countryCode}
                </option>
              ))}
            </Select>
          </Field>
          <Field label='Power needed (kW)'>
            <Input
              inputMode='decimal'
              value={power}
              placeholder='Any'
              onChange={(e) => setPower(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </Field>
          <Field label='Sort by'>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {Object.entries(SORTS).map(([id, s]) => (
                <option key={id} value={id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>
      {shown.length === 0 && (
        <Panel flush>
          <Empty>No location matches. Lower the power or choose another region.</Empty>
        </Panel>
      )}
      <ul className='grid grid-cols-1 gap-2 @3xl:grid-cols-2 @7xl:grid-cols-3'>
        {shown.slice(0, 60).map((p) => (
          <li
            key={p.id}
            className='flex flex-col rounded-[2px] border border-[#25272d] bg-[#181b1f] p-3 text-[13px]'
          >
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <h2 className='font-medium text-white'>{p.name}</h2>
                <p className='text-xs text-[#8e8f9a]'>
                  {KINDS[p.kind]}, {cityOf(p.regionId)},{' '}
                  {countryName(regionById(p.regionId)?.countryCode ?? '')}
                </p>
              </div>
              <Button small tone='primary' onClick={() => setSigning(p)}>
                {p.kind === 'home' && !p.upfrontCents ? 'Use' : p.kind === 'build' ? 'Build' : 'Sign'}
              </Button>
            </div>
            <dl className='my-3 grid grid-cols-3 gap-x-3 gap-y-2 tabular-nums'>
              {(
                [
                  ['Power', kw(p.powerKw)],
                  ['Racks', `${p.racks} x ${kw(p.rackKw)}`],
                  ['PUE', p.pue.toFixed(2)],
                  [
                    'At signing',
                    p.upfrontCents ? usd(p.upfrontCents, { compact: p.upfrontCents > 1e8 }) : 'Free'
                  ],
                  ['Per month', p.monthlyCents ? usd(p.monthlyCents) : 'Free'],
                  ['Electricity', `${rate(p.kwhCents)}/kWh`],
                  ['Handover', leadText(p.leadDays)],
                  ['Redundancy', p.redundancy === 'none' ? 'None' : p.redundancy],
                  ['Uplink', p.uplinkGbps >= 1000 ? `${p.uplinkGbps / 1000} Tb/s` : `${p.uplinkGbps} Gb/s`]
                ] as const
              ).map(([label, value]) => (
                <div key={label} className='min-w-0'>
                  <dt className='text-[11px] text-[#8e8f9a]'>{label}</dt>
                  <dd className='truncate text-[#e6e6f0]'>{value}</dd>
                </div>
              ))}
            </dl>
            <p className='text-xs leading-5 text-[#9fa0ab]'>
              {p.cooling}.{' '}
              {p.upsMinutes ? `${p.upsMinutes} min UPS, ${p.generatorHours} h of generator fuel. ` : ''}
              {p.notes.join(' ')}
            </p>
            <p className={cn('mt-auto pt-2 text-xs text-[#8e8f9a] tabular-nums')}>
              At full load: {usd(Math.round(fullMonth(p)), { compact: fullMonth(p) > 1e8 })} per month,{' '}
              {usd(Math.round(fullMonth(p) / p.powerKw))} per kW
            </p>
          </li>
        ))}
      </ul>
      {shown.length > 60 && (
        <p className='py-2 text-center text-xs text-[#8e8f9a]'>
          60 of {shown.length} shown. Narrow it down by region or kind.
        </p>
      )}
      {signing && <Sign plan={signing} onClose={() => setSigning(null)} go={go} />}
    </div>
  );
}
