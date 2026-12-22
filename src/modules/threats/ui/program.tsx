import { useState } from 'react';
import cn from 'clsx';
import { ArrowDown, CircleDollarSign, Clock, FileClock, ListChecks, Search, Trash2 } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { money } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Markdown } from '@/ui/markdown';
import { PayWith } from '@/ui/pay-with';
import { bounty, editProgram, FEE, makeAsset, SEVERITIES } from '../engine/bounty';
import css from './h1.module.css';
import {
  PAY_LOOK,
  Button,
  Card,
  Input,
  Labelled,
  longDate,
  price,
  Problem,
  Select,
  SeverityBar,
  SeverityPill,
  span,
  Stamp,
  STATE,
  StateDot,
  TextArea,
  titled
} from './kit';
import type { ReactNode } from 'react';
import type { Ms } from '@/contracts/common';
import type { Asset, Program, Report, Severity } from '../engine/bounty';
import type { Go } from './shell';

const useReports = (): Report[] => Object.values(bounty.use((s) => s.reports)).sort((a, b) => b.at - a.at);

const Page = ({ children, tinted }: { children: ReactNode; tinted?: boolean }): React.JSX.Element => (
  <div className={cn('min-h-full', tinted && 'bg-[#f6f7f9]')}>
    <div className='mx-auto max-w-[1060px] space-y-4 p-4 @3xl:p-6'>{children}</div>
  </div>
);

/* ---------------------------------------------------- guidelines -------------------------------------------------- */

const mean = (values: Ms[]): string =>
  values.length ? span(values.reduce((a, b) => a + b, 0) / values.length) : '-';

/** How fast the program has really been. */
function times(reports: Report[]): { label: string; value: string; icon: ReactNode }[] {
  const first = (r: Report, is: (a: Report['activity'][number]) => boolean): Ms[] => {
    const at = r.activity.find((a) => a.by === 'player' && is(a))?.at;
    return at === undefined ? [] : [at - r.at];
  };
  return [
    {
      label: 'Average time to first response',
      value: mean(reports.flatMap((r) => first(r, () => true))),
      icon: <Clock size={20} />
    },
    {
      label: 'Average time to triage',
      value: mean(reports.flatMap((r) => first(r, (a) => a.kind === 'state' && a.state === 'triaged'))),
      icon: <FileClock size={20} />
    },
    {
      label: 'Average time to bounty',
      value: mean(reports.flatMap((r) => first(r, (a) => a.kind === 'bounty'))),
      icon: <CircleDollarSign size={20} />
    },
    {
      label: 'Average time to resolution',
      value: mean(reports.flatMap((r) => first(r, (a) => a.kind === 'state' && a.state === 'resolved'))),
      icon: <ListChecks size={20} />
    }
  ];
}

const Tiles = ({
  tiles
}: {
  tiles: { label: string; value: string; icon?: ReactNode }[];
}): React.JSX.Element => (
  <div className='grid grid-cols-2 gap-3 @3xl:grid-cols-4'>
    {tiles.map(({ label, value, icon }) => (
      <div
        key={label}
        className='grid justify-items-center gap-1.5 rounded-[4px] border border-[#e8eaf0] bg-white px-2 py-5 text-center'
      >
        {icon}
        <b className='text-[17px] font-semibold'>{value}</b>
        <span className='text-[12px] text-(--soft)'>{label}</span>
      </div>
    ))}
  </div>
);

export function Guidelines({ program }: { program: Program }): React.JSX.Element {
  const reports = useReports();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Page tinted>
      <Card>
        <div className='flex items-center gap-4'>
          <Avatar name={program.name} size={60} />
          <div>
            <h1 className='text-[22px] font-semibold'>{program.name}</h1>
            <p className='text-[14px] text-(--soft)'>
              <b className='text-(--ink)'>Bug Bounty Program</b> launched in{' '}
              {new Date(program.launchedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
            </p>
            {!program.open && <p className='text-[14px] text-[#ce3f4b]'>Submissions are paused</p>}
          </div>
        </div>
      </Card>
      <Tiles tiles={times(reports)} />
      <Card>
        <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-[21px] font-semibold'>Program guidelines</h2>
          {draft === null && (
            <Button look='plain' onClick={() => setDraft(program.guidelines)}>
              Edit
            </Button>
          )}
        </div>
        {draft === null ? (
          <>
            <Markdown text={program.guidelines} codeTheme='light' className='text-[15px]/relaxed' />
            <p className='mt-4 text-[13px] text-(--soft)'>Last updated on {longDate(program.updatedAt)}.</p>
          </>
        ) : (
          <div className='space-y-3'>
            <TextArea
              aria-label='Program guidelines'
              rows={14}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className='flex justify-end gap-2'>
              <Button look='plain' onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button
                disabled={!draft.trim()}
                onClick={() => {
                  editProgram((p) => void (p.guidelines = draft.trim()));
                  setDraft(null);
                }}
              >
                Update guidelines
              </Button>
            </div>
          </div>
        )}
      </Card>
    </Page>
  );
}

/* ------------------------------------------------------ scope ----------------------------------------------------- */

function AssetForm({ asset, onClose }: { asset: Asset | null; onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState(asset?.name ?? '');
  const [type, setType] = useState<Asset['type']>(asset?.type ?? 'Domain');
  const [max, setMax] = useState<Severity>(asset?.maxSeverity ?? 'critical');
  const [inScope, setInScope] = useState(asset?.inScope ?? true);
  const [paid, setPaid] = useState(asset?.bounty ?? true);
  const save = (): void => {
    editProgram((p) => {
      const next: Asset = {
        ...(asset ?? makeAsset(name, clock.now())),
        name: name.trim(),
        type,
        maxSeverity: max,
        inScope,
        bounty: paid && inScope,
        updatedAt: clock.now()
      };
      const at = p.assets.findIndex(({ id }) => id === asset?.id);
      if (at < 0) p.assets.push(next);
      else p.assets[at] = next;
    });
    onClose();
  };
  return (
    <form
      className='space-y-4'
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) save();
      }}
    >
      <h2 className='text-[21px] font-semibold'>{asset ? 'Edit asset' : 'Add asset'}</h2>
      <Labelled label='Asset name'>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder='www.example.com'
          autoFocus
        />
      </Labelled>
      <div className='grid grid-cols-2 gap-3'>
        <Labelled label='Type'>
          <Select value={type} onChange={(e) => setType(e.target.value as Asset['type'])}>
            {['Domain', 'Wildcard', 'API', 'Source code', 'Other'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Labelled>
        <Labelled label='Max severity'>
          <Select value={max} onChange={(e) => setMax(e.target.value as Severity)}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {titled(s)}
              </option>
            ))}
          </Select>
        </Labelled>
      </div>
      <label className='flex min-h-9 items-center gap-2 text-[15px]'>
        <input
          type='checkbox'
          checked={inScope}
          onChange={(e) => setInScope(e.target.checked)}
          className='size-4 accent-(--act)'
        />{' '}
        In scope
      </label>
      <label className='flex min-h-9 items-center gap-2 text-[15px]'>
        <input
          type='checkbox'
          checked={paid && inScope}
          disabled={!inScope}
          onChange={(e) => setPaid(e.target.checked)}
          className='size-4 accent-(--act)'
        />{' '}
        Eligible for bounty
      </label>
      <div className='flex items-center gap-2'>
        {asset && (
          <button
            type='button'
            aria-label='Remove asset'
            onClick={() => {
              editProgram((p) => void (p.assets = p.assets.filter(({ id }) => id !== asset.id)));
              onClose();
            }}
            className='grid size-10 place-items-center text-[#ce3f4b]'
          >
            <Trash2 size={18} />
          </button>
        )}
        <Button look='plain' onClick={onClose} className='ml-auto'>
          Cancel
        </Button>
        <Button type='submit' disabled={!name.trim()}>
          Save
        </Button>
      </div>
    </form>
  );
}

function Assets({
  assets,
  reports,
  onEdit
}: {
  assets: Asset[];
  reports: Report[];
  onEdit: (asset: Asset) => void;
}): React.JSX.Element {
  const [order, setOrder] = useState<{ by: keyof Asset; down: boolean }>({ by: 'name', down: false });
  const rows = [...assets].sort((a, b) => {
    const [x, y] = [a[order.by], b[order.by]];
    return (
      (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) *
      (order.down ? -1 : 1)
    );
  });
  const resolved = (name: string): number =>
    reports.filter((r) => r.asset === name && r.state === 'resolved').length;
  const eligible = (yes: boolean): React.JSX.Element =>
    yes ? (
      <span className='inline-flex items-center gap-1 font-semibold text-[#2fb488]'>
        <span className='grid size-6 place-items-center rounded-full bg-[#3fc096] text-[14px] text-white'>
          $
        </span>{' '}
        Eligible
      </span>
    ) : (
      <span className='text-(--soft)'>Ineligible</span>
    );
  const heads: [string, keyof Asset][] = [
    ['Asset name', 'name'],
    ['Type', 'type'],
    ['Max severity', 'maxSeverity'],
    ['Bounty', 'bounty'],
    ['Last update', 'updatedAt']
  ];
  return (
    <>
      <div className='hidden overflow-hidden rounded-[4px] border border-[#c9ccd6] @2xl:block'>
        <table className='w-full border-collapse text-left text-[14px]'>
          <thead className='bg-[#e5e9f1]'>
            <tr>
              {heads.map(([label, key]) => (
                <th
                  key={key}
                  aria-sort={order.by === key ? (order.down ? 'descending' : 'ascending') : undefined}
                  className='border-r border-[#c9ccd6] p-0 font-semibold'
                >
                  <button
                    type='button'
                    onClick={() => setOrder({ by: key, down: order.by === key && !order.down })}
                    className='flex h-16 w-full items-center gap-1.5 px-3 text-left'
                  >
                    {label}{' '}
                    <ArrowDown
                      size={14}
                      className={cn('text-(--soft)', order.by === key && !order.down && 'rotate-180')}
                    />
                  </button>
                </th>
              ))}
              <th className='px-3 font-semibold'>Resolved Reports</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((asset) => (
              <tr key={asset.id} className='border-t border-[#c9ccd6]'>
                <td className='h-[72px] px-3'>
                  <button
                    type='button'
                    onClick={() => onEdit(asset)}
                    className='text-left font-semibold break-all hover:underline'
                  >
                    {asset.name}
                  </button>
                </td>
                <td className='px-3'>{asset.type}</td>
                <td className='px-3'>
                  <SeverityBar severity={asset.maxSeverity} />
                </td>
                <td className='px-3'>{eligible(asset.bounty)}</td>
                <td className='px-3'>{longDate(asset.updatedAt)}</td>
                <td className='px-3'>{resolved(asset.name)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className='divide-y divide-[#c9ccd6] rounded-[4px] border border-[#c9ccd6] @2xl:hidden'>
        {rows.map((asset) => (
          <li key={asset.id}>
            <button
              type='button'
              onClick={() => onEdit(asset)}
              className='grid w-full gap-1.5 px-3 py-3 text-left text-[14px]'
            >
              <span className='flex justify-between gap-3'>
                <b className='font-semibold break-all'>{asset.name}</b>
                <span className='shrink-0 text-(--soft)'>{asset.type}</span>
              </span>
              <span className='flex items-center justify-between'>
                <SeverityBar severity={asset.maxSeverity} />
                {eligible(asset.bounty)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Group({
  title,
  inScope,
  updatedAt,
  children
}: {
  title: string;
  inScope: boolean;
  updatedAt: Ms;
  children: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className='flex min-h-13 w-full items-center gap-3 border-b border-[#a9adbb] px-2 text-left'
      >
        <i
          aria-hidden
          className={cn(
            'size-0 border-y-[5px] border-l-[6px] border-y-transparent border-l-current',
            open && 'rotate-90'
          )}
        />
        <b className='text-[16px] font-semibold'>{title}</b>
        <span
          className={cn(
            'rounded-[3px] px-2 text-[14px]/6',
            inScope ? 'bg-[#cdfaea] text-[#045a3f]' : 'bg-[#ffb9bf] text-[#66101c]'
          )}
        >
          {inScope ? 'In scope' : 'Out of scope'}
        </span>
        <span className='ml-auto hidden text-[13px] text-(--soft) @xl:block'>
          Last updated on {longDate(updatedAt)}.
        </span>
      </button>
      {open && <div className='pt-5'>{children}</div>}
    </section>
  );
}

export function Scope({ program }: { program: Program }): React.JSX.Element {
  const reports = useReports();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [max, setMax] = useState('any');
  const [paid, setPaid] = useState('all');
  const [editing, setEditing] = useState<Asset | 'new' | null>(null);
  const shown = program.assets.filter(
    (a) =>
      a.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (max === 'any' || a.maxSeverity === max) &&
      (paid === 'all' || a.bounty === (paid === 'yes'))
  );
  const inside = shown.filter((a) => a.inScope);
  const outside = shown.filter((a) => !a.inScope);
  const paidFor = (severity: Severity): { cents: number; share: number } => {
    const same = reports.filter((r) => r.severity === severity);
    const with_ = same.filter((r) => r.bountyCents);
    return {
      cents: with_.length ? with_.reduce((sum, r) => sum + r.bountyCents, 0) / with_.length : 0,
      share: reports.length ? (same.length / reports.length) * 100 : 0
    };
  };
  return (
    <div className='space-y-6 p-4 @3xl:px-5 @3xl:py-7'>
      <div className='grid grid-cols-2 items-end gap-3 @4xl:grid-cols-[1fr_1fr_1fr_1fr_auto]'>
        <Labelled label='Search'>
          <span className='relative block'>
            <Search size={19} className='absolute top-3 left-3' />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search'
              className='pl-10'
            />
          </span>
        </Labelled>
        <Labelled label='Scope'>
          <Select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value='all'>All scopes</option>
            <option value='in'>In scope</option>
            <option value='out'>Out of scope</option>
          </Select>
        </Labelled>
        <Labelled label='Maximum severity'>
          <Select value={max} onChange={(e) => setMax(e.target.value)}>
            <option value='any'>Any</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {titled(s)}
              </option>
            ))}
          </Select>
        </Labelled>
        <Labelled label='Bounty eligibility'>
          <Select value={paid} onChange={(e) => setPaid(e.target.value)}>
            <option value='all'>All</option>
            <option value='yes'>Eligible</option>
            <option value='no'>Ineligible</option>
          </Select>
        </Labelled>
        <Button onClick={() => setEditing('new')} className='col-span-2 h-11 @4xl:col-span-1'>
          Add asset
        </Button>
      </div>
      {scope !== 'out' && (
        <Group title='Assets' inScope updatedAt={program.updatedAt}>
          <div className='mb-6 grid grid-cols-2 gap-4 px-2 @2xl:grid-cols-4'>
            {[...SEVERITIES].reverse().map((severity) => {
              const { cents, share } = paidFor(severity);
              return (
                <div key={severity} className='text-[13px] text-(--soft)'>
                  <SeverityPill severity={severity} />
                  <p className='mt-1 text-[15px] text-(--ink)'>
                    {program.table[severity] ? `Up to ${price(program.table[severity])}` : 'No bounty'}
                  </p>
                  <p>Avg. bounty {cents ? price(cents) : '-'}</p>
                  <p>{share.toFixed(share % 1 ? 2 : 0)}% submissions</p>
                </div>
              );
            })}
          </div>
          {inside.length ? (
            <Assets assets={inside} reports={reports} onEdit={setEditing} />
          ) : (
            <p className='py-8 text-center text-[15px] text-(--soft)'>No assets here.</p>
          )}
        </Group>
      )}
      {scope !== 'in' && (
        <Group title='Excluded assets' inScope={false} updatedAt={program.updatedAt}>
          {outside.length > 0 && <Assets assets={outside} reports={reports} onEdit={setEditing} />}
          <p className='px-2 pt-3 text-[15px]/relaxed'>
            Any domain, property or service not explicitly listed in the In-Scope section is out of scope;
            submissions are welcome but not guaranteed for the bounty.
          </p>
        </Group>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        label='Asset'
        className={cn(css.root, 'w-[440px] rounded-[6px] p-6')}
      >
        <AssetForm asset={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------ what hackers did ------------------------------------------------ */

export function Hacktivity({ go }: { go: Go }): React.JSX.Element {
  const reports = useReports();
  return (
    <Page>
      <h1 className='text-[21px] font-semibold'>Hacktivity</h1>
      <ul className='divide-y divide-(--line) border-y border-(--line)'>
        {reports.map((r) => (
          <li key={r.id}>
            <button
              type='button'
              onClick={() => go(`/reports/${r.number}`)}
              className='flex w-full items-start gap-3 py-3.5 text-left'
            >
              <Avatar
                name={getActor(r.actorId)?.name ?? '?'}
                src={getActor(r.actorId)?.avatarUrl}
                size={36}
              />
              <span className='min-w-0 flex-1'>
                <span className='block text-[15px] font-semibold'>{r.title}</span>
                <span className='flex flex-wrap items-center gap-x-2 text-[13px] text-(--soft)'>
                  By {getActor(r.actorId)?.name} <StateDot state={r.state} /> {STATE[r.state].label}{' '}
                  <Stamp at={r.at} />
                </span>
              </span>
              {r.bountyCents > 0 && (
                <b className='text-[15px] font-semibold text-[#2f855a]'>{price(r.bountyCents)}</b>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!reports.length && (
        <p className='py-10 text-center text-[15px] text-(--soft)'>There is no activity yet.</p>
      )}
    </Page>
  );
}

const REPUTATION: Partial<Record<Report['state'], number>> = {
  resolved: 7,
  'not-applicable': -5,
  spam: -10,
  duplicate: 2
};

export function Thanks({ program }: { program: Program }): React.JSX.Element {
  const reports = useReports();
  const rows = [...new Set(reports.filter((r) => r.state === 'resolved').map((r) => r.actorId))]
    .map((id) => ({
      actor: getActor(id),
      reputation: reports
        .filter((r) => r.actorId === id)
        .reduce((sum, r) => sum + (REPUTATION[r.state] ?? 0), 0)
    }))
    .sort((a, b) => b.reputation - a.reputation);
  return (
    <Page>
      <h1 className='text-[21px] font-semibold'>Thanks</h1>
      <p className='text-[15px]'>
        {program.name} would like to thank the following hackers for making a responsible disclosure.
      </p>
      <ol className='divide-y divide-(--line) border-y border-(--line)'>
        {rows.map(({ actor, reputation }, index) => (
          <li key={actor?.id ?? index} className='flex items-center gap-3 py-3 text-[15px]'>
            <span className='w-6 text-(--soft)'>{index + 1}.</span>
            <Avatar name={actor?.name ?? '?'} src={actor?.avatarUrl} size={34} />
            <b className='font-semibold'>{actor?.name}</b>
            <span className='ml-auto'>
              {reputation} <span className='text-[13px] text-(--soft)'>reputation</span>
            </span>
          </li>
        ))}
      </ol>
      {!rows.length && (
        <p className='py-8 text-center text-[15px] text-(--soft)'>
          Hackers appear here after their first resolved report.
        </p>
      )}
    </Page>
  );
}

export function Metrics(): React.JSX.Element {
  const reports = useReports();
  const paid = reports.reduce((sum, r) => sum + r.bountyCents, 0);
  const recent = reports.filter(({ at }) => clock.now() - at < 90 * DAY);
  return (
    <Page tinted>
      <h1 className='text-[21px] font-semibold'>Program metrics</h1>
      <Tiles tiles={times(reports)} />
      <Tiles
        tiles={[
          { label: 'Reports received, last 90 days', value: String(recent.length) },
          {
            label: 'Reports resolved',
            value: String(reports.filter(({ state }) => state === 'resolved').length)
          },
          { label: 'Hackers', value: String(new Set(reports.map(({ actorId }) => actorId)).size) },
          { label: 'Total bounties paid', value: price(paid) }
        ]}
      />
      <Card title='Submissions by state'>
        {reports.length ? (
          <ul className='space-y-2.5'>
            {(Object.keys(STATE) as Report['state'][])
              .map((state) => ({ state, count: reports.filter((r) => r.state === state).length }))
              .filter(({ count }) => count)
              .map(({ state, count }) => (
                <li key={state} className='grid grid-cols-[130px_1fr_30px] items-center gap-3 text-[14px]'>
                  {STATE[state].label}
                  <i
                    className='block h-3.5 rounded-[3px]'
                    style={{ width: `${(count / reports.length) * 100}%`, background: STATE[state].color }}
                  />
                  <span className='text-right tabular-nums'>{count}</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className='text-[15px] text-(--soft)'>No reports yet.</p>
        )}
      </Card>
    </Page>
  );
}

/* ----------------------------------------------------- settings --------------------------------------------------- */

export function Submissions({ program }: { program: Program }): React.JSX.Element {
  return (
    <Page tinted>
      <Card title='Submissions'>
        <p className='mb-4 text-[15px]'>
          {program.open
            ? 'Your program is open. Hackers can submit new reports.'
            : 'Submissions are paused. Hackers can see your page, but cannot submit new reports.'}
        </p>
        <Button
          look={program.open ? 'plain' : 'main'}
          onClick={() => editProgram((p) => void (p.open = !p.open))}
        >
          {program.open ? 'Pause submissions' : 'Resume submissions'}
        </Button>
      </Card>
    </Page>
  );
}

export function Billing({ program }: { program: Program }): React.JSX.Element {
  const paid = money.use((s) => s.txns).filter((t) => t.ref?.startsWith('hackerone:'));
  return (
    <Page tinted>
      <Card title='Payment method'>
        <p className='mb-4 text-[15px]'>
          Bounties are charged to this method when you award them, plus a {FEE * 100}% platform fee.
        </p>
        <PayWith
          appearance={PAY_LOOK}
          value={program.method}
          onChange={(method) => method && editProgram((p) => void (p.method = method))}
        />
      </Card>
      <Card title='Transactions'>
        {paid.length ? (
          <ul className='divide-y divide-(--line)'>
            {paid.map((t) => (
              <li key={t.id} className='flex justify-between gap-3 py-2.5 text-[15px]'>
                <span>
                  {t.memo}
                  <span className='block text-[13px] text-(--soft)'>{longDate(t.at)}</span>
                </span>
                <b className='font-semibold'>{price(Math.abs(t.amountCents))}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-[15px] text-(--soft)'>Nothing has been paid yet.</p>
        )}
      </Card>
    </Page>
  );
}

export type Amounts = Record<Severity, string>;
export const toTable = (amounts: Amounts): Program['table'] =>
  Object.fromEntries(
    SEVERITIES.map((s) => [s, Math.round((Number(amounts[s].replace(/[$,\s]/g, '')) || 0) * 100)])
  ) as Program['table'];

export const BountyFields = ({
  value,
  onChange
}: {
  value: Amounts;
  onChange: (next: Amounts) => void;
}): React.JSX.Element => (
  <div className='divide-y divide-(--line) border-y border-(--line)'>
    {SEVERITIES.map((severity) => (
      <label key={severity} className='flex items-center justify-between gap-3 py-2.5'>
        <SeverityPill severity={severity} />
        <span className='relative w-36'>
          <span className='absolute top-2.5 left-3'>$</span>
          <Input
            aria-label={`Reward for ${severity}`}
            inputMode='numeric'
            value={value[severity]}
            onChange={(e) => onChange({ ...value, [severity]: e.target.value })}
            className='pl-7'
          />
        </span>
      </label>
    ))}
  </div>
);

export function BountyTable({ program }: { program: Program }): React.JSX.Element {
  const [amounts, setAmounts] = useState<Amounts>(
    () => Object.fromEntries(SEVERITIES.map((s) => [s, String(program.table[s] / 100)])) as Amounts
  );
  const [note, setNote] = useState('');
  const table = toTable(amounts);
  const odd = SEVERITIES.some((s, i) => i > 0 && table[s] > table[SEVERITIES[i - 1]]);
  return (
    <Page tinted>
      <Card title='Bounty table'>
        <p className='mb-4 text-[15px]'>
          The most you pay per severity. Hackers see it on your security page.
        </p>
        <BountyFields
          value={amounts}
          onChange={(next) => {
            setAmounts(next);
            setNote('');
          }}
        />
        <div className='mt-4 space-y-3'>
          <Problem>{odd && 'A lower severity cannot pay more than a higher one.'}</Problem>
          <Button
            disabled={odd}
            onClick={() => {
              editProgram((p) => void (p.table = table));
              setNote('Bounty table updated.');
            }}
          >
            Save bounty table
          </Button>
          {note && (
            <p role='status' className='text-[14px] text-[#2f855a]'>
              {note}
            </p>
          )}
        </div>
      </Card>
    </Page>
  );
}
