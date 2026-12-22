import { useState } from 'react';
import { Download } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { BarChart } from '@/ui/charts';
import { payroll } from '../../engine/state';
import { sumLines } from '../../engine/pay';
import { totalsOf } from '../../engine/payroll';
import { dayAt } from '../../engine/worktime';
import { Btn, Card, csv, dayOf, full, Nothing, Page, Pick, Pill, saveText, Title, To } from './kit';
import { Table, taxLines } from './pay';
import type { PayrollRun } from '../../engine/types';

const settled = (runs: PayrollRun[]): PayrollRun[] =>
  runs.filter((r) => (r.status === 'paid' || r.status === 'processing') && r.rows.length);

/** What the team has cost, payday by payday and person by person. */
export function Reports(): React.JSX.Element {
  const runs = payroll.use((s) => settled(s.runs));
  const years = [...new Set(runs.map((r) => r.payday.slice(0, 4)))].sort().reverse();
  const [year, setYear] = useState(years[0]);
  const [by, setBy] = useState<'payday' | 'person'>('payday');
  const list = runs.filter((r) => r.payday.startsWith(year ?? ''));
  const people = new Map<
    string,
    { name: string; id: string; gross: number; taxes: number; benefits: number }
  >();
  for (const run of list)
    for (const r of run.rows) {
      const p = people.get(r.employeeId) ?? {
        name: r.name,
        id: r.employeeId,
        gross: 0,
        taxes: 0,
        benefits: 0
      };
      p.gross += r.grossCents;
      p.taxes += sumLines(r.employerTaxes);
      p.benefits += sumLines(r.benefits);
      people.set(r.employeeId, p);
    }
  const cost = (r: PayrollRun): { gross: number; taxes: number; benefits: number } => ({
    gross: totalsOf(r.rows).grossCents,
    taxes: totalsOf(r.rows).employerTaxCents,
    benefits: r.rows.reduce((sum, x) => sum + sumLines(x.benefits), 0)
  });
  const table =
    by === 'payday'
      ? list.map((r) => ({
          key: r.id,
          to: `/payrolls/${r.id}`,
          name: dayOf(r.payday, { year: true }),
          ...cost(r)
        }))
      : [...people.values()].map((p) => ({ key: p.id, to: `/people/${p.id}/pay`, ...p }));
  if (!runs.length)
    return (
      <Page title='Reports'>
        <Nothing title='No numbers yet' text='After your first payroll you see here what your team costs.' />
      </Page>
    );
  return (
    <Page
      wide
      title='Payroll costs'
      action={
        <Btn
          look='line'
          onClick={() =>
            saveText(
              `payroll-costs-${year}.csv`,
              csv([
                [
                  by === 'payday' ? 'Payday' : 'Employee',
                  'Gross pay',
                  'Company taxes',
                  'Company benefits',
                  'Total'
                ],
                ...table.map((r) => [
                  r.name,
                  ...[r.gross, r.taxes, r.benefits, r.gross + r.taxes + r.benefits].map((c) =>
                    (c / 100).toFixed(2)
                  )
                ])
              ])
            )
          }
        >
          <Download size={18} /> CSV
        </Btn>
      }
    >
      <div className='mb-5 grid max-w-[420px] grid-cols-2 gap-3'>
        <Pick label='Year' value={year} onChange={({ target }) => setYear(target.value)}>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </Pick>
        <Pick label='Group by' value={by} onChange={({ target }) => setBy(target.value as typeof by)}>
          <option value='payday'>Payday</option>
          <option value='person'>Person</option>
        </Pick>
      </div>
      {by === 'payday' && list.length > 1 && (
        <Card className='mb-5 p-4'>
          <BarChart
            label='Cost of every payroll'
            height={220}
            color='#0a8080'
            data={list.map((r) => ({
              label: dayOf(r.payday),
              value: Object.values(cost(r)).reduce((a, b) => a + b) / 100
            }))}
            formatY={(v) => full(v * 100)}
          />
        </Card>
      )}
      <div className='overflow-x-auto'>
        <Table
          head={[
            by === 'payday' ? 'Payday' : 'Employees',
            'Gross pay',
            'Company taxes',
            'Company benefits',
            'Total'
          ]}
          rows={table.map((r) => [
            <To key='n' to={r.to}>
              {r.name}
            </To>,
            full(r.gross),
            full(r.taxes),
            full(r.benefits),
            full(r.gross + r.taxes + r.benefits)
          ])}
          foot={[
            'Total',
            ...(['gross', 'taxes', 'benefits'] as const).map((k) =>
              full(table.reduce((sum, r) => sum + r[k], 0))
            ),
            full(table.reduce((sum, r) => sum + r.gross + r.taxes + r.benefits, 0))
          ]}
        />
      </div>
    </Page>
  );
}

const DUE = ['Apr 30', 'Jul 31', 'Oct 31', 'Jan 31'];
/** Payroll taxes of a quarter, as they go on the federal and state forms. */
export function Taxes(): React.JSX.Element {
  const runs = payroll.use((s) => settled(s.runs));
  const today = dayAt(useNow(MINUTE));
  const quarterOf = (key: string): string => `${key.slice(0, 4)} Q${Math.ceil(Number(key.slice(5, 7)) / 3)}`;
  const current = `${today.year} Q${Math.ceil(today.month / 3)}`;
  const quarters = [...new Set([current, ...runs.map((r) => quarterOf(r.payday))])].sort().reverse();
  const [quarter, setQuarter] = useState(current);
  const rows = runs.filter((r) => quarterOf(r.payday) === quarter).flatMap((r) => r.rows);
  const lines = [
    ...taxLines(rows, 'taxes').map(([l, c]) => ({ l, c, who: 'Withheld from pay' })),
    ...taxLines(rows, 'employerTaxes').map(([l, c]) => ({ l, c, who: 'Company' }))
  ];
  const total = lines.reduce((sum, { c }) => sum + c, 0);
  const n = Number(quarter.at(-1)) - 1;
  const over = quarter < current;
  const states = [...new Set(rows.filter((r) => !r.contractor && r.state).map((r) => r.state))];
  return (
    <Page
      title='Taxes & compliance'
      text='Gusto takes payroll taxes with every payroll, pays them to the government and files the forms.'
    >
      <div className='mb-5 max-w-[240px]'>
        <Pick label='Quarter' value={quarter} onChange={({ target }) => setQuarter(target.value)}>
          {quarters.map((q) => (
            <option key={q}>{q}</option>
          ))}
        </Pick>
      </div>
      {lines.length ? (
        <>
          <div className='overflow-x-auto'>
            <Table
              head={['Tax', 'Paid by', 'Amount']}
              rows={lines.map(({ l, c, who }) => [l, who, full(c)])}
              foot={['Total', '', full(total)]}
            />
          </div>
          <Title>Forms</Title>
          <Table
            head={['Form', 'Due', 'Status']}
            rows={[
              ['Form 941, federal payroll taxes', DUE[n], <Status key='s' done={over} />],
              ...states.map((s) => [
                `${s}, withholding and unemployment`,
                DUE[n],
                <Status key='s' done={over} />
              ]),
              ...(n === 3
                ? [
                    ['Form 940, federal unemployment', DUE[3], <Status key='s' done={over} />],
                    ['Forms W-2 for everybody', DUE[3], <Status key='s' done={over} />]
                  ]
                : [])
            ]}
          />
        </>
      ) : (
        <Nothing
          title='No payroll taxes in this quarter'
          text='They are listed here after the first payroll.'
        />
      )}
    </Page>
  );
}
const Status = ({ done }: { done: boolean }): React.JSX.Element =>
  done ? <Pill tone='good'>Filed</Pill> : <Pill>After the quarter ends</Pill>;
