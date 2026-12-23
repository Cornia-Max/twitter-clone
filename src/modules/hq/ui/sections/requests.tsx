import { useState } from 'react';
import cn from 'clsx';
import { useCompany } from '@/world/company';
import { usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { useActor } from '@/world/actors';
import { fullDate, shortDate, timeAgo, timeOfDay } from '@/ui/format';
import { cashOf } from '../../engine/books';
import { approve, askAgain, daysOf, drop, giveOrder } from '../../engine/talk';
import { answered } from '../../engine/desk';
import { nameOf, talks, unread, usePeople, useThread } from '../../engine/state';
import { Chat } from '../chat';
import { Counsel } from '../counsel';
import { Area, Badge, Block, Button, Choice, Empty, LINE, Page, QUIET, Row, Tabs, useConsole } from '../kit';
import { Linked } from '../linked';
import type { Thread } from '../../engine/state';
import type { Tone } from '../kit';

const STAGE: Record<NonNullable<Thread['order']>['stage'], { label: string; tone: Tone }> = {
  talking: { label: 'Being discussed', tone: 'plain' },
  proposed: { label: 'Needs your approval', tone: 'warn' },
  running: { label: 'In progress', tone: 'accent' },
  done: { label: 'Done', tone: 'good' },
  failed: { label: 'Not done', tone: 'bad' },
  refused: { label: 'Refused', tone: 'bad' },
  dropped: { label: 'Stopped', tone: 'plain' }
};
export const StageBadge = ({ thread }: { thread: Thread }): React.JSX.Element =>
  thread.order!.asked && thread.order!.stage === 'talking' && !answered(thread.id) ? (
    <Badge tone='warn'>Your answer</Badge>
  ) : thread.order!.asked && thread.order!.stage === 'dropped' ? (
    // Nobody stopped it: the day came, and the company went on without an answer.
    <Badge tone='plain'>Decided without you</Badge>
  ) : (
    <Badge tone={STAGE[thread.order!.stage].tone}>{STAGE[thread.order!.stage].label}</Badge>
  );

/** Where the owner says what they want, in their own words. */
export function AskFor({ autoFocus }: { autoFocus?: boolean }): React.JSX.Element {
  const { firm, go } = useConsole();
  const own = useCompany();
  const people = usePeople(firm).filter(({ status }) => status === 'active');
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [forOwn, setForOwn] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const thread = giveOrder(firm.id, text, {
          to: to || undefined,
          forCompanyId: forOwn ? own?.id : undefined
        });
        if (thread) go(`/requests/${thread.id}`);
      }}
    >
      <Area
        label='What do you want done?'
        value={text}
        autoFocus={autoFocus}
        rows={3}
        onChange={(e) => setText(e.target.value)}
        placeholder='In your own words. Whoever is responsible answers with questions, a price and a date.'
      />
      <div className='mt-2.5 flex flex-wrap items-center gap-2.5'>
        <Choice
          label='Who should answer'
          hidden
          value={to}
          onChange={setTo}
          className='w-56 max-w-full @max-[40rem]/console:w-full'
          options={[
            { value: '', label: 'Whoever is responsible' },
            ...people.map((p) => ({ value: p.id, label: `${nameOf(p.id)}, ${p.title}` }))
          ]}
        />
        {firm.kind === 'held' && own && (
          <label className='flex items-center gap-1.5'>
            <input
              type='checkbox'
              checked={forOwn}
              onChange={(e) => setForOwn(e.target.checked)}
              className='size-4 accent-[var(--ac)]'
            />
            For {own.name}
          </label>
        )}
        <Button
          type='submit'
          look='main'
          className='ml-auto'
          disabled={text.trim().length < 4 || !people.length}
        >
          Send request
        </Button>
      </div>
      {!people.length && (
        <p className={cn('mt-2', QUIET)}>Nobody works here yet. Hire somebody under People.</p>
      )}
    </form>
  );
}

function Detail({ thread }: { thread: Thread }): React.JSX.Element {
  const { firm } = useConsole();
  const actor = useActor(thread.withId || undefined);
  const [error, setError] = useState('');
  const order = thread.order!;
  const { plan, stage } = order;
  const left = usePeople(firm).some((p) => p.id === thread.withId && p.status === 'left');
  return (
    <Page
      title={thread.title}
      parent={{ label: 'Requests', path: '/requests' }}
      sub={<StageBadge thread={thread} />}
    >
      <div className='grid gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_280px]'>
        <Block
          flush
          className='flex h-[min(620px,64cqh)] min-h-[360px] flex-col [&>div]:min-h-0 [&>div]:flex-1'
        >
          <Chat
            className='h-full'
            thread={thread}
            placeholder={actor ? `Message ${actor.name.split(' ')[0]}` : 'Waiting for an answer'}
            locked={left ? `${actor?.name} no longer works here.` : !actor ? `${search(thread)}.` : undefined}
            after={
              stage === 'proposed' &&
              plan && (
                <div className={cn('ml-[38px] rounded-[6px] border p-3', LINE)}>
                  <div className='mb-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px]'>
                    <span>
                      <span className={QUIET}>Costs </span>
                      <b className='font-semibold'>{plan.cents ? usd(plan.cents) : 'only their time'}</b>
                    </span>
                    <span>
                      <span className={QUIET}>Takes </span>
                      <b className='font-semibold'>{daysOf(plan.days)}</b>
                    </span>
                    <span>
                      <span className={QUIET}>In the bank </span>
                      <b className='font-semibold'>
                        {cashOf(firm) === null ? 'unknown' : usd(cashOf(firm)!, { compact: true })}
                      </b>
                    </span>
                  </div>
                  <p className='leading-[1.45] whitespace-pre-wrap'>{plan.text}</p>
                  {error && <p className='mt-2 text-[#b3261e] dark:text-[#ff9b93]'>{error}</p>}
                  <div className='mt-3 flex gap-2'>
                    <Button
                      look='main'
                      onClick={() => {
                        const result = approve(thread.id);
                        setError(result.ok ? '' : result.message);
                      }}
                    >
                      Approve
                    </Button>
                    <Button onClick={() => drop(thread.id)}>Do not do it</Button>
                  </div>
                  <Counsel threadId={thread.id} className='mt-3' />
                </div>
              )
            }
          />
        </Block>
        <div className='space-y-4'>
          <Block title={order.asked ? 'Decision' : 'Request'}>
            <p className='mb-3 leading-[1.45] whitespace-pre-wrap'>{order.text}</p>
            <dl className='space-y-1.5'>
              {[
                !!order.asked &&
                  stage === 'talking' && [
                    'Until',
                    `${shortDate(order.asked.dueAt)}, ${timeOfDay(order.asked.dueAt)}`
                  ],
                ['Asked', timeAgo(thread.at, { style: 'long' })],
                [order.asked ? 'Asked by' : 'Responsible', actor?.name ?? 'Nobody yet'],
                !!order.startedAt && ['Approved', fullDate(order.startedAt)],
                !!order.paidCents && ['Set aside', usd(order.paidCents)],
                stage === 'running' && !!order.dueAt && ['Expected', fullDate(order.dueAt)]
              ].map(
                (row) =>
                  row && (
                    <div key={row[0]} className='flex justify-between gap-3'>
                      <dt className={QUIET}>{row[0]}</dt>
                      <dd className='text-right'>{row[1]}</dd>
                    </div>
                  )
              )}
            </dl>
            {order.asked && stage === 'talking' && (
              <p className={cn('mt-3 leading-[1.45]', QUIET)}>Without an answer: {order.asked.otherwise}</p>
            )}
            {order.asked && stage === 'talking' && <Counsel threadId={thread.id} className='mt-3' />}
            <div className='mt-3 flex flex-wrap gap-2 empty:hidden'>
              {stage === 'talking' && !actor && thread.waiting && (
                <Button onClick={() => askAgain(thread.id)}>Ask again</Button>
              )}
              {(stage === 'talking' || stage === 'running') && (
                <Button look='danger' onClick={() => drop(thread.id)}>
                  {stage === 'running' ? 'Stop the work' : 'Withdraw'}
                </Button>
              )}
            </div>
          </Block>
          {order.result && (
            <Block title={stage === 'refused' ? 'Refused' : stage === 'running' ? 'So far' : 'Result'}>
              <p className='leading-[1.45] wrap-anywhere'>
                <Linked text={order.result} />
              </p>
            </Block>
          )}
        </div>
      </div>
    </Page>
  );
}

const search = ({ waiting }: Thread): string =>
  waiting ? 'Nobody has it yet' : 'Looking for whoever is responsible';

export function RequestRow({ thread }: { thread: Thread }): React.JSX.Element {
  const { go } = useConsole();
  const actor = useActor(thread.withId || undefined);
  return (
    <Row onClick={() => go(`/requests/${thread.id}`)}>
      <Avatar src={actor?.avatarUrl} name={actor?.name ?? '?'} size={24} />
      <span className='min-w-0 flex-1'>
        <span className={cn('block truncate', unread(thread) ? 'font-semibold' : 'font-medium')}>
          {thread.title}
        </span>
        <span className={cn('block truncate text-[12px]', QUIET)}>
          {actor?.name ?? search(thread)} · {timeAgo(thread.movedAt, { style: 'long' })}
        </span>
      </span>
      {!!thread.order?.plan?.cents && (
        <span className='shrink-0 tabular-nums @max-md/console:hidden'>
          {usd(thread.order.plan.cents, { compact: true })}
        </span>
      )}
      <StageBadge thread={thread} />
    </Row>
  );
}

export function Requests(): React.JSX.Element {
  const { firm, rest } = useConsole();
  const [tab, setTab] = useState('open');
  const threads = talks.use((s) => s.byId);
  const thread = useThread(rest[0]);
  if (thread?.order && thread.firmId === firm.id) return <Detail key={thread.id} thread={thread} />;
  const all = Object.values(threads)
    .filter((t) => t.firmId === firm.id && t.order)
    .sort((a, b) => b.movedAt - a.movedAt);
  const isOver = (t: Thread): boolean => ['done', 'failed', 'refused', 'dropped'].includes(t.order!.stage);
  const shown = all.filter((t) => (tab === 'open' ? !isOver(t) : isOver(t)));
  return (
    <Page title='Requests' sub='Everything you asked for, who has it and what became of it.'>
      <Block className='mb-5'>
        <AskFor />
      </Block>
      <Tabs
        label='Requests'
        value={tab}
        onChange={setTab}
        items={[
          { id: 'open', label: 'Open', count: all.filter((t) => !isOver(t)).length },
          { id: 'closed', label: 'Closed', count: all.filter(isOver).length }
        ]}
      />
      <Block flush>
        {shown.map((t) => (
          <RequestRow key={t.id} thread={t} />
        ))}
        {!shown.length && (
          <Empty>
            {tab === 'open'
              ? all.length
                ? 'Nothing is open. What is finished, or was decided without you, stands under Closed.'
                : 'Nothing is open. Say above what you want done.'
              : 'Nothing has been finished, refused or stopped yet.'}
          </Empty>
        )}
      </Block>
    </Page>
  );
}
