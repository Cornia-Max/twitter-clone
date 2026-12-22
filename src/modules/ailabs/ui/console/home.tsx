import { ArrowUpRight, BookOpen, KeyRound, Play } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { plural, shortDate } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { modelsOf } from '../../engine/dev/answer';
import { dollars, monthStart, spentMicro } from '../../engine/dev/orgs';
import { apiId } from '../../engine/race/names';
import { race } from '../../engine/race/state';
import { TextLink } from '../chat/kit';
import { priceOf } from './draft';
import { Card, PageBody, useConsole } from './kit';
import { money } from './usage';
import { DOCS } from './vendor';
import type { ReactNode } from 'react';

export function Home(): React.JSX.Element {
  const { org, vendor, account, go } = useConsole();
  race.use((s) => s.sims);
  const models = modelsOf(vendor)
    .sort((a, b) => b.releasedAt - a.releasedAt)
    .slice(0, 6);
  const today = Math.floor(clock.now() / DAY) * DAY;
  const days = Array.from({ length: 14 }, (_, i) => today - (13 - i) * DAY);
  const active = org.keys.filter(({ disabled }) => !disabled).length;
  const hour = new Date(clock.now()).getHours();
  const start = (icon: ReactNode, title: string, text: string, onClick: () => void): React.JSX.Element => (
    <button
      type='button'
      onClick={onClick}
      className='flex cursor-pointer items-start gap-3 rounded-xl border border-(--line) bg-(--box) p-4 text-left hover:bg-(--hover) focus-visible:ring-2 focus-visible:ring-(--link)/60 focus-visible:outline-none'
    >
      <span className='mt-0.5 text-(--soft)'>{icon}</span>
      <span>
        <span className='block text-[15px] font-medium'>{title}</span>
        <span className='block text-[13px] text-(--soft)'>{text}</span>
      </span>
    </button>
  );
  return (
    <PageBody
      title={`Good ${hour < 5 ? 'evening' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${account.displayName.split(' ')[0]}`}
    >
      <div className='grid gap-3 @3xl/app:grid-cols-3'>
        {start(
          <KeyRound size={18} />,
          'Get API key',
          active ? plural(active, 'active key') : 'Call the API from your code',
          () => go('keys')
        )}
        {start(<Play size={18} />, 'Try a prompt', 'Write and test in the playground', () =>
          go('playground')
        )}
        {start(<BookOpen size={18} />, 'Read the docs', 'Quickstart, guides and reference', () =>
          openUrl(DOCS[vendor].home)
        )}
      </div>
      <div className='mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 @4xl/app:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
        <Card>
          <div className='mb-3 flex items-baseline justify-between'>
            <h2 className='font-medium'>Spend in the last 14 days</h2>
            <TextLink onClick={() => go('usage')}>Usage</TextLink>
          </div>
          <LineChart
            label='Spend per day in the last 14 days'
            height={190}
            area
            xType='time'
            formatX={(x) => shortDate(x)}
            formatY={money}
            series={[
              {
                name: 'Spend',
                color: 'var(--bar)',
                points: days.map((day) => ({ x: day, y: spentMicro(org, day, { to: day + DAY }) / 1e6 }))
              }
            ]}
          />
        </Card>
        <Card className='flex flex-col'>
          <h2 className='font-medium'>Credit balance</h2>
          <p className='mt-2 text-[28px] leading-9 font-medium tabular-nums'>
            {dollars(Math.max(0, org.creditMicro))}
          </p>
          <p className='text-(--soft)'>{dollars(spentMicro(org, monthStart()))} spent this month</p>
          <TextLink className='mt-3 self-start' onClick={() => go('billing')}>
            {org.creditMicro > 0 ? 'Billing' : 'Buy credits'}
          </TextLink>
        </Card>
      </div>
      <div className='mt-8 mb-2 flex items-baseline justify-between'>
        <h2 className='text-[16px] font-semibold'>Models</h2>
        <TextLink className='inline-flex items-center gap-1' onClick={() => openUrl(DOCS[vendor].pricing)}>
          Pricing <ArrowUpRight size={14} />
        </TextLink>
      </div>
      <ul className='divide-y divide-(--line)'>
        {models.map((model) => (
          <li key={model.id} className='flex flex-wrap items-center gap-x-4 gap-y-0.5 py-3'>
            <span className='flex min-w-0 flex-1 basis-60 items-center gap-2'>
              <span className='truncate text-[15px]'>{model.name}</span>
              <SimMark provenance={model.provenance} />
              <code className='truncate font-mono text-[13px] text-(--faint)'>{apiId(model)}</code>
            </span>
            <span className='text-[13px] text-(--soft)'>{priceOf(model)}</span>
          </li>
        ))}
      </ul>
    </PageBody>
  );
}
