import cn from 'clsx';
import { ExternalLink } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { usd } from '@/world/money';
import { useSeats } from '@/world/seats';
import { Avatar } from '@/ui/avatar';
import { LineChart } from '@/ui/charts';
import { compact, count, shortDate, timeAgo } from '@/ui/format';
import { getActor } from '@/world/actors';
import { cashCurve, cashOf, levelsNow, runwayOf, useBooks } from '../../engine/books';
import { nameOf, talks, unread } from '../../engine/state';
import { freshDesk } from '../../engine/desk';
import { AutopilotBar } from './autopilot';
import { Desk, Diary, Teams } from './desk';
import { Group } from './group';
import { AskFor, RequestRow } from './requests';
import { Ways } from './ways';
import { Badge, Block, Button, Empty, INK, LINE, MARKS, Page, QUIET, Row, useConsole } from '../kit';
import type { Figure } from '@/contracts/hq';

const KIND: Record<Figure['kind'], { label: string; title: string }> = {
  public: { label: 'published', title: 'Somebody published this number.' },
  estimate: { label: 'estimate', title: 'Worked out from public hints. Nobody confirmed it.' },
  books: { label: 'books', title: 'From the books.' }
};

export function Numbers(): React.JSX.Element | null {
  const { firm } = useConsole();
  useBooks(firm);
  const levels = levelsNow(firm);
  const cash = cashOf(firm);
  if (!levels) return null;
  const runway = runwayOf(firm);
  const cells = [
    {
      label: 'Revenue, a month',
      value: usd(levels.revenue, { compact: true }),
      sub: firm.business?.flat ? 'last known' : undefined
    },
    {
      label: 'Result, a month',
      value: usd(levels.profit, { compact: true }),
      bad: levels.profit < 0
    },
    {
      label: 'Cash',
      value: cash === null ? 'No account' : usd(cash, { compact: true }),
      sub: runway < 60 ? `${runway.toFixed(runway < 3 ? 1 : 0)} months left` : undefined,
      bad: runway < 4
    },
    firm.business?.flat && { label: firm.about.unit, value: 'Not available' },
    levels.customers >= 1 && {
      label: firm.about.unit,
      value: levels.customers >= 100_000 ? compact(levels.customers) : count(levels.customers)
    },
    { label: 'Staff', value: count(levels.headcount) },
    firm.kind === 'held' && {
      label: 'Reputation',
      value: `${Math.round(levels.reputation * 100)}`,
      sub: 'of 100'
    },
    (firm.kind === 'held' || levels.headcount > 0) && {
      label: 'Mood of the staff',
      value: `${Math.round(levels.mood * 100)}`,
      sub: 'of 100',
      bad: levels.mood < 0.35
    }
  ].filter((c) => !!c);
  return (
    <dl
      className={cn(
        'mb-4 flex flex-wrap gap-px overflow-hidden rounded-[7px] border bg-[#e3e5e9] dark:bg-[#2c2f35]',
        LINE
      )}
    >
      {cells.map((c) => (
        <div
          key={c.label}
          className='min-w-0 grow basis-[44%] bg-white px-3.5 py-2.5 @xl/console:basis-[128px] dark:bg-[#1a1c20]'
        >
          <dt className={cn('truncate text-[12px] first-letter:uppercase', QUIET)}>{c.label}</dt>
          <dd className='mt-0.5 flex flex-wrap items-baseline gap-x-1.5'>
            <span
              className={cn(
                'text-[18px] leading-6 font-semibold tracking-[-0.01em] tabular-nums',
                c.bad && 'text-[#b3261e] dark:text-[#ff9b93]'
              )}
            >
              {c.value}
            </span>
            {c.sub && <span className={cn('text-[12px]', QUIET)}>{c.sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function CashChart({ days = 90 }: { days?: number }): React.JSX.Element {
  const { firm } = useConsole();
  const now = clock.now();
  const end = Math.floor(now / DAY) * DAY;
  const points = useMemo(() => {
    const start = Math.max(
      firm.kind === 'held' ? (firm.business?.at ?? firm.since) : firm.since,
      end - days * DAY
    );
    const steps = 48;
    const times = Array.from(
      { length: steps + 1 },
      (_, i) => start + ((Math.max(end, start + DAY / 4) - start) * i) / steps
    );
    return cashCurve(firm, times).map((cents, i) => ({ x: times[i], y: cents / 100 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a day, or when the books change
  }, [firm.business, firm.effects, firm.ledger, end, days]);
  if (now - (firm.business?.at ?? firm.since) < 2 * DAY || points.length < 2)
    return <Empty>The curve starts once there are a few days of business to show.</Empty>;
  return (
    <div className={MARKS}>
      <LineChart
        label='Cash in the company'
        height={190}
        area
        xType='time'
        series={[{ name: 'Cash', color: 'var(--mark)', points }]}
        formatY={(y) => usd(y * 100, { compact: true })}
        legend={false}
      />
    </div>
  );
}

export function Home(): React.JSX.Element {
  const { firm, go } = useConsole();
  const threads = Object.values(talks.use((s) => s.byId)).filter((t) => t.firmId === firm.id);
  const waiting = threads
    .filter((t) => t.order?.stage === 'proposed')
    .sort((a, b) => b.movedAt - a.movedAt)
    .slice(0, 5);
  const inbox = threads
    .filter((t) => t.kind !== 'order' && t.messages.length > 0)
    .sort((a, b) => Number(unread(b)) - Number(unread(a)) || b.movedAt - a.movedAt)
    .slice(0, 6);
  const { about } = firm;
  const seat = useSeats().find(({ companyId, status }) => companyId === firm.id && status === 'active');
  // New matters come up while somebody looks, never for an empty office.
  useEffect(() => {
    if (seat) void freshDesk(firm.id).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each visit
  }, [firm.id]);
  const path = (t: (typeof inbox)[number]): string =>
    t.kind === 'person'
      ? `/people/${t.withId}`
      : t.kind === 'board'
        ? `/board/${t.withId}`
        : t.kind === 'contact'
          ? `/social/messages/${t.id}`
          : `/accounts/${t.accountId}`;
  return (
    <Page
      title={firm.name}
      sub={firm.tagline || about.sector}
      actions={
        firm.domain && (
          <Button icon={<ExternalLink size={14} />} onClick={() => openUrl(`https://${firm.domain}`)}>
            {firm.domain}
          </Button>
        )
      }
    >
      {firm.windDownAt && (
        <p className='mb-4 rounded-[6px] bg-[#fbe1df] px-3.5 py-2.5 text-[#8c1c15] dark:bg-[#3d1d1b] dark:text-[#ffb3ac]'>
          {firm.name} closes on {shortDate(firm.windDownAt)}. You can still call it off under Ownership.
        </p>
      )}
      {firm.brokeSince && (
        <p className='mb-4 rounded-[6px] bg-[#fbe1df] px-3.5 py-2.5 text-[#8c1c15] dark:bg-[#3d1d1b] dark:text-[#ffb3ac]'>
          Out of money since {shortDate(firm.brokeSince)}. Pay and bills are not covered. Without fresh money
          creditors take over.
        </p>
      )}
      {(seat || firm.kind === 'held') && <AutopilotBar />}
      {/* What waits for an answer comes before everything one could begin. */}
      {(seat || waiting.length > 0) && (
        <div className='mb-4 space-y-4 empty:hidden'>
          {seat && <Desk seat={seat} />}
          {waiting.length > 0 && (
            <Block title='Needs your approval' flush>
              {waiting.map((t) => (
                <RequestRow key={t.id} thread={t} />
              ))}
            </Block>
          )}
        </div>
      )}
      <Ways />
      <Numbers />
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='min-w-0 space-y-4'>
          <Block>
            <AskFor />
          </Block>
          <Teams />
          <Group />
          <Block
            title='Cash'
            aside={
              <Button look='ghost' onClick={() => go('/finance')}>
                Finance
              </Button>
            }
          >
            <CashChart />
          </Block>
          <Block title='What is known about the company' flush>
            {about.description && <p className='px-3.5 pt-3 pb-1 leading-[1.5]'>{about.description}</p>}
            <dl
              className={cn(
                'grid gap-x-6 px-3.5 py-2 @xl/console:grid-cols-2',
                !firm.figures.length && 'hidden'
              )}
            >
              {firm.figures.map((f) => (
                <div key={f.label} className={cn('border-b py-2 last:border-b-0', LINE)}>
                  <dt className='flex items-baseline justify-between gap-2'>
                    <span className={QUIET}>{f.label}</span>
                    <span className='text-right font-medium tabular-nums'>{f.value}</span>
                  </dt>
                  <dd className='mt-0.5 flex items-start gap-1.5 text-[12px] leading-[1.4]'>
                    <span title={KIND[f.kind].title}>
                      <Badge tone={f.kind === 'estimate' ? 'warn' : 'plain'}>{KIND[f.kind].label}</Badge>
                    </span>
                    <span className={cn('pt-0.5', QUIET)}>
                      {f.basis}{' '}
                      {f.url && (
                        <button
                          type='button'
                          className={cn('underline', INK)}
                          onClick={() => openUrl(f.url!)}
                        >
                          {new URL(f.url).hostname.replace(/^www\./, '')}
                        </button>
                      )}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            <dl className='space-y-2 px-3.5 pt-1 pb-3.5'>
              {[
                ['Sector', about.sector],
                ['Founded', about.founded],
                ['Offices', about.offices.join(', ')],
                ['Investors', about.investors.join(', ')],
                ['Products', about.products.map((p) => p.name).join(', ')]
              ].map(
                ([label, value]) =>
                  value && (
                    <div key={label} className='flex gap-3'>
                      <dt className={cn('w-20 shrink-0', QUIET)}>{label}</dt>
                      <dd className='min-w-0'>{value}</dd>
                    </div>
                  )
              )}
            </dl>
          </Block>
        </div>
        <div className='min-w-0 space-y-4'>
          {seat && <Diary seat={seat} />}
          <Block title='Messages' flush>
            {inbox.map((t) => {
              const last = t.messages.at(-1)!;
              return (
                <Row key={t.id} onClick={() => go(path(t))} className='items-start'>
                  <Avatar src={getActor(t.withId)?.avatarUrl} name={nameOf(t.withId)} size={26} />
                  <span className='min-w-0 flex-1'>
                    <span className='flex items-baseline gap-2'>
                      <span className={cn('min-w-0 flex-1 truncate', unread(t) && 'font-semibold')}>
                        {nameOf(t.withId)}
                      </span>
                      <span className={cn('text-[11.5px]', QUIET)}>{timeAgo(t.movedAt)}</span>
                    </span>
                    <span className={cn('line-clamp-2 text-[12.5px]', !unread(t) && QUIET)}>
                      {last.from === 'player' ? 'You: ' : ''}
                      {last.text}
                    </span>
                  </span>
                </Row>
              );
            })}
            {!inbox.length && <Empty>Nobody has written to you yet.</Empty>}
          </Block>
          <Block
            title='Activity'
            aside={
              <Button look='ghost' onClick={() => go('/security')}>
                Log
              </Button>
            }
            flush
          >
            {firm.log.slice(0, 7).map((l) => (
              <Row key={l.id} className='py-1.5'>
                <span className='min-w-0 flex-1'>
                  {l.what} <span className={QUIET}>· {l.by}</span>
                </span>
                <span className={cn('shrink-0 text-[11.5px]', QUIET)}>{timeAgo(l.at)}</span>
              </Row>
            ))}
            {!firm.log.length && <Empty>Nothing has happened here yet.</Empty>}
          </Block>
        </div>
      </div>
    </Page>
  );
}
