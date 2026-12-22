import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { BarChart } from '@/ui/charts';
import { compact, count } from '@/ui/format';
import { dollars, keyName, monthStart, nextMonth, projectsOf } from '../../engine/dev/orgs';
import { modelById } from '../../engine/race/state';
import { saveFile } from '../chat/files';
import { IconButton, Outline } from '../chat/kit';
import { Card, Empty, PageBody, Select, TH, useConsole } from './kit';
import type { UsageRow } from '../../engine/dev/orgs';

const nameOf = (id: string): string => modelById(id)?.name ?? id;
const sum = (rows: UsageRow[], pick: (row: UsageRow) => number): number =>
  rows.reduce((total, row) => total + pick(row), 0);
/** Cents are too coarse for a few requests. */
export const money = (value: number): string =>
  `$${value.toFixed(value >= 1 || Math.abs(value * 100 - Math.round(value * 100)) < 1e-9 ? 2 : 4)}`;
const METRICS = {
  micro: {
    name: 'Cost',
    pick: (row: UsageRow) => row.micro / 1e6,
    show: money
  },
  tokens: { name: 'Tokens', pick: (row: UsageRow) => row.tokensIn + row.tokensOut, show: compact },
  requests: { name: 'Requests', pick: (row: UsageRow) => row.requests, show: compact }
};

export function Usage(): React.JSX.Element {
  const { org, vendor, go } = useConsole();
  const thisMonth = monthStart();
  const [from, setFrom] = useState(thisMonth);
  const [metric, setMetric] = useState<keyof typeof METRICS>('micro');
  /** A key, or everything of a project. */
  const [whose, setWhose] = useState('all');
  const to = nextMonth(from);
  const month = new Date(from).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
  const projects = projectsOf(org);
  const rows = org.usage.filter(
    ({ hour, keyId, projectId = projects[0].id }) =>
      hour >= from && hour < to && ['all', keyId, `project:${projectId}`].includes(whose)
  );
  const models = [...new Set(rows.map(({ modelId }) => modelId))].sort(
    (a, b) =>
      sum(
        rows.filter((row) => row.modelId === b),
        (row) => row.micro
      ) -
      sum(
        rows.filter((row) => row.modelId === a),
        (row) => row.micro
      )
  );
  const { pick, show } = METRICS[metric];
  const days = Array.from({ length: Math.round((to - from) / DAY) }, (_, i) => from + i * DAY);
  const usedKeys = [...new Set(org.usage.map((row) => row.keyId))];
  const first = Math.min(...org.usage.map(({ hour }) => hour), clock.now());
  const csv = (): void =>
    void saveFile(
      `usage-${new Date(from).toISOString().slice(0, 7)}.csv`,
      [
        'hour_utc,model,key,requests,errors,input_tokens,output_tokens,cost_usd',
        ...rows.map((row) =>
          [
            new Date(row.hour).toISOString(),
            row.modelId,
            `"${keyName(org, row.keyId).replace(/"/g, '""')}"`,
            row.requests,
            row.errors,
            row.tokensIn,
            row.tokensOut,
            (row.micro / 1e6).toFixed(6)
          ].join(',')
        )
      ].join('\n')
    );
  return (
    <PageBody
      title='Usage'
      actions={
        <Outline disabled={!rows.length} onClick={csv}>
          <Download size={15} /> Export
        </Outline>
      }
    >
      <div className='mb-4 flex flex-wrap items-center gap-2'>
        <div className='flex h-9 items-center rounded-lg border border-(--box-line) bg-(--box)'>
          <IconButton
            label='Previous month'
            disabled={first >= from}
            onClick={() => setFrom(monthStart(from - DAY))}
          >
            <ChevronLeft size={16} />
          </IconButton>
          <span className='min-w-32 text-center'>{month}</span>
          <IconButton label='Next month' disabled={from >= thisMonth} onClick={() => setFrom(to)}>
            <ChevronRight size={16} />
          </IconButton>
        </div>
        <Select
          label='API key'
          value={whose}
          onChange={setWhose}
          options={[
            ['all', 'All API keys'],
            ...(projects.length > 1
              ? projects.map(({ id, name }): [string, string] => [`project:${id}`, name])
              : []),
            ...usedKeys.map((id): [string, string] => [id, keyName(org, id)])
          ]}
        />
        <Select
          label='Measure'
          value={metric}
          onChange={(value) => setMetric(value as keyof typeof METRICS)}
          options={(Object.keys(METRICS) as (keyof typeof METRICS)[]).map((id) => [id, METRICS[id].name])}
        />
      </div>
      {rows.length ? (
        <>
          <dl className='mb-4 grid grid-cols-2 gap-3 @3xl/app:grid-cols-4'>
            {(
              [
                ['Total cost', dollars(sum(rows, (row) => row.micro))],
                ['Requests', count(sum(rows, (row) => row.requests))],
                ['Input tokens', count(sum(rows, (row) => row.tokensIn))],
                ['Output tokens', count(sum(rows, (row) => row.tokensOut))]
              ] as const
            ).map(([name, value]) => (
              <Card key={name} className='p-4!'>
                <dt className='text-[13px] text-(--soft)'>{name}</dt>
                <dd className='mt-1 text-[22px] leading-7 font-medium tabular-nums'>{value}</dd>
              </Card>
            ))}
          </dl>
          <Card>
            <h2 className='mb-3 font-medium'>{METRICS[metric].name} per day (UTC)</h2>
            <BarChart
              label={`${METRICS[metric].name} per day in ${month}`}
              height={260}
              stacked
              xType='category'
              showValues={false}
              legend
              formatX={(x) => String(new Date(Number(x)).getUTCDate())}
              formatY={show}
              series={models.slice(0, 5).map((id) => ({
                name: nameOf(id),
                points: days.map((day) => ({
                  x: String(day),
                  y: sum(
                    rows.filter((row) => row.modelId === id && row.hour >= day && row.hour < day + DAY),
                    pick
                  )
                }))
              }))}
            />
          </Card>
          <div className='thin-scrollbar mt-6 overflow-x-auto'>
            <table className='w-full min-w-[520px] tabular-nums'>
              <thead>
                <tr className='border-b border-(--line) [&>th:not(:first-child)]:text-right!'>
                  <th className={TH}>Model</th>
                  <th className={TH}>Requests</th>
                  <th className={TH}>Errors</th>
                  <th className={TH}>Input</th>
                  <th className={TH}>Output</th>
                  <th className={TH}>Cost</th>
                </tr>
              </thead>
              <tbody>
                {models.map((id) => {
                  const mine = rows.filter((row) => row.modelId === id);
                  return (
                    <tr
                      key={id}
                      className='h-11 border-b border-(--line) last:border-0 [&>td:not(:first-child)]:text-right'
                    >
                      <td>{nameOf(id)}</td>
                      <td>{count(sum(mine, (row) => row.requests))}</td>
                      <td>{count(sum(mine, (row) => row.errors))}</td>
                      <td>{count(sum(mine, (row) => row.tokensIn))}</td>
                      <td>{count(sum(mine, (row) => row.tokensOut))}</td>
                      <td>{dollars(sum(mine, (row) => row.micro))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Empty
          title={`No usage in ${month}`}
          text='Requests from your keys and from the playground show up here within seconds.'
        >
          <Outline onClick={() => go('playground')}>
            Open {vendor === 'openai' ? 'the playground' : 'Playground'}
          </Outline>
        </Empty>
      )}
    </PageBody>
  );
}
