import { useState } from 'react';
import cn from 'clsx';
import { DAY, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { BarChart } from '@/ui/charts';
import { bytes, compact, shortDate } from '@/ui/format';
import { useProjects } from '../../../engine';
import { projectUsage, teamUsage, usePeriodUsage, usePlan } from '../engine/plan';
import { METERS, onDemandCents, PRO_CREDIT } from '../engine/usage';
import { Button, ring } from '../kit/controls';
import { Card, Note, PageTitle } from '../kit/surface';
import { useNav } from '../nav';
import type { Meter } from '../engine/usage';

const amount = (unit: Meter['unit'], n: number): string => (unit === 'bytes' ? bytes(n) : compact(n));

export function UsagePage(): React.JSX.Element {
  const { go, team, project: page } = useNav();
  const { plan } = usePlan();
  const { from, to, used } = usePeriodUsage();
  const projects = useProjects();
  const now = useNow(60_000);
  const [meter, setMeter] = useState<Meter['id']>('transfer');
  const chosen = METERS.find(({ id }) => id === meter)!;
  const start = new Date(from).setHours(0, 0, 0, 0);
  const days = Array.from(
    { length: Math.min(31, Math.ceil((now - start) / DAY)) },
    (_, i) => start + i * DAY
  );
  const over = onDemandCents(used);
  return (
    <>
      <PageTitle
        title='Usage'
        text={`${shortDate(from)} – ${shortDate(to)} · ${plan === 'pro' ? 'Pro' : 'Hobby'} plan`}
      >
        {plan === 'hobby' && <Button onClick={() => go(team('settings/billing'))}>Upgrade to Pro</Button>}
      </PageTitle>
      {plan === 'pro' && (
        <Card className='mt-6 p-5'>
          <div className='flex justify-between'>
            <span className='font-medium'>Included Credit</span>
            <span className='tabular-nums'>
              {usd(Math.min(over, PRO_CREDIT))} / {usd(PRO_CREDIT)}
            </span>
          </div>
          <div className='mt-3 h-2 overflow-hidden rounded-full bg-(--fill)'>
            <div
              className='h-full rounded-full bg-(--blue)'
              style={{ width: `${Math.min(100, (over / PRO_CREDIT) * 100)}%` }}
            />
          </div>
          <p className='mt-3 text-(--muted)'>
            {over > PRO_CREDIT
              ? `On-demand charges beyond the credit so far: ${usd(over - PRO_CREDIT)}.`
              : 'On-demand usage beyond the included amounts uses this credit first.'}
          </p>
        </Card>
      )}
      <div className='mt-6 grid gap-4 @2xl:grid-cols-3'>
        {METERS.map(({ id, name, unit, included, per }) => {
          const share = used[id] / included[plan];
          return (
            <button
              key={id}
              type='button'
              aria-pressed={meter === id}
              onClick={() => setMeter(id)}
              className={cn(
                ring,
                'rounded-xl bg-(--card) p-5 text-left',
                meter === id
                  ? 'shadow-[0_0_0_1px_var(--ink)]'
                  : 'shadow-[0_0_0_1px_var(--edge)] hover:shadow-[0_0_0_1px_var(--faint)]'
              )}
            >
              <span className='block font-medium'>{name}</span>
              <span className='mt-3 block text-2xl font-semibold tracking-[-0.04em] tabular-nums'>
                {amount(unit, used[id])}
              </span>
              <span className='text-(--muted)'>of {amount(unit, included[plan])} included</span>
              <span className='mt-3 block h-1.5 overflow-hidden rounded-full bg-(--fill)'>
                <span
                  className='block h-full rounded-full'
                  style={{
                    width: `${Math.min(100, share * 100)}%`,
                    background: share >= 1 ? 'var(--red)' : share > 0.75 ? 'var(--amber)' : 'var(--blue)'
                  }}
                />
              </span>
              {plan === 'pro' && <span className='mt-2 block text-xs text-(--muted)'>then {per?.label}</span>}
            </button>
          );
        })}
      </div>
      {plan === 'hobby' && METERS.some(({ id, included }) => used[id] > included.hobby * 0.75) && (
        <Note kind='warning' className='mt-4'>
          When an included amount is used up, Hobby projects are paused until the next month.
        </Note>
      )}
      <Card className='mt-6 p-5'>
        <h2 className='mb-4 font-medium'>{chosen.name} by day</h2>
        {used[meter] ? (
          <BarChart
            label={`${chosen.name} by day`}
            height={240}
            color='var(--chart-1)'
            data={days.map((day) => ({
              label: new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
              value: teamUsage(day, Math.min(now, day + DAY - 1))[meter]
            }))}
            formatY={(n) => amount(chosen.unit, n)}
          />
        ) : (
          <p className='py-16 text-center text-(--muted)'>Nothing was used in this period yet.</p>
        )}
      </Card>
      <Card className='mt-6 overflow-hidden'>
        <h2 className='border-b border-(--edge) px-5 py-3.5 font-medium'>Projects</h2>
        {projects
          .map((project) => ({ project, value: projectUsage(project, from, now)[meter] }))
          .sort((a, b) => b.value - a.value)
          .map(({ project, value }) => (
            <button
              key={project.id}
              type='button'
              onClick={() => go(page(project))}
              className='flex w-full justify-between px-5 py-3 text-left not-first:border-t not-first:border-(--edge) hover:bg-(--hover)'
            >
              {project.name} <span className='text-(--muted) tabular-nums'>{amount(chosen.unit, value)}</span>
            </button>
          ))}
        {!projects.length && <p className='px-5 py-8 text-center text-(--muted)'>No projects yet.</p>}
      </Card>
    </>
  );
}
