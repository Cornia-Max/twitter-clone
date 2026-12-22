import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useActor } from '@/world/actors';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Markdown } from '@/ui/markdown';
import { bounty, markRead } from '../engine/bounty';
import { Composer } from './composer';
import { price, SeverityPill, Stamp, STATE, StateDot, titled } from './kit';
import type { ReactNode } from 'react';
import type { Actor } from '@/contracts/actors';
import type { Activity, Program, Report } from '../engine/bounty';
import type { Go } from './shell';

const text =
  'text-[15px]/relaxed break-words [&_code]:rounded-[4px] [&_code]:border [&_code]:border-[#dcdee5] [&_code]:bg-[#f7f7f8] [&_code]:px-1';

function Entry({
  item,
  hacker,
  program
}: {
  item: Activity;
  hacker?: Actor;
  program: Program;
}): React.JSX.Element {
  const account = useAccount('hackerone');
  const mine = item.by === 'player';
  const name = mine
    ? (account?.username ?? account?.displayName ?? program.name)
    : (hacker?.name ?? 'hacker');
  const words = 'text' in item ? item.text : undefined;
  const line: ReactNode =
    item.kind === 'comment' ? (
      'posted a comment.'
    ) : item.kind === 'state' ? (
      <>
        {['new', 'triaged', 'needs-more-info'].includes(item.state)
          ? 'changed the status to'
          : 'closed the report and changed the status to'}{' '}
        <StateDot state={item.state} /> <b className='font-semibold'>{STATE[item.state].label}</b>.
      </>
    ) : item.kind === 'severity' ? (
      <>
        updated the severity to <b className='font-semibold'>{titled(item.severity)}</b>.
      </>
    ) : (
      <>
        rewarded <span className='text-[#33669e]'>{hacker?.name}</span> with a{' '}
        <b className='font-semibold'>{price(item.cents)}</b> bounty
        {item.bonusCents > 0 && ` and a ${price(item.bonusCents)} bonus`}.
      </>
    );
  return (
    <li className='relative flex gap-4 pb-8'>
      <i aria-hidden className='absolute top-0 bottom-0 left-[17px] w-px bg-[#c9ccd6]' />
      {words ? (
        <Avatar
          name={mine ? (account?.displayName ?? name) : name}
          src={mine ? account?.avatarUrl : hacker?.avatarUrl}
          size={36}
          className='relative ring-2 ring-white'
        />
      ) : (
        <span aria-hidden className='relative flex w-9 shrink-0 justify-center pt-1'>
          <i className='grid size-4 place-items-center rounded-full border border-[#9aa0b4] bg-white'>
            <i
              className='size-2 rounded-full'
              style={{ background: item.kind === 'bounty' ? '#609828' : '#3568c8' }}
            />
          </i>
        </span>
      )}
      <div className='min-w-0 flex-1'>
        <div className='flex flex-wrap justify-between gap-x-3 text-[15px] text-[#777a8c]'>
          <p>
            <span className='text-[#33669e]'>{name}</span> {line}
          </p>
          <Stamp at={item.at} />
        </div>
        {words && <Markdown text={words} codeTheme='light' className={text} />}
      </div>
    </li>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='grid grid-cols-[118px_1fr] gap-2 py-1.5'>
    <dt className='text-(--soft)'>{label}</dt>
    <dd className='min-w-0 break-words'>{children}</dd>
  </div>
);

export function ReportPage({
  report,
  program,
  go
}: {
  report: Report;
  program: Program;
  go: Go;
}): React.JSX.Element {
  const hacker = useActor(report.actorId);
  const others = Object.values(bounty.use((s) => s.reports)).filter((r) => r.actorId === report.actorId);
  useEffect(() => markRead(report.id), [report.id]);
  return (
    <div className='mx-auto max-w-[1180px] px-4 py-5 @3xl:px-7'>
      <button
        type='button'
        onClick={() => go('/bugs')}
        className='mb-2 inline-flex min-h-10 items-center gap-1.5 text-[14px] text-(--blue)'
      >
        <ArrowLeft size={16} /> Inbox
      </button>
      <h1 className='flex flex-wrap items-baseline gap-x-2 text-[23px]/snug font-semibold'>
        <span className='font-normal text-(--soft)'>#{report.number}</span> {report.title}
      </h1>
      <div className='mt-5 grid gap-7 @4xl:grid-cols-[1fr_300px]'>
        <div className='min-w-0 @4xl:order-none'>
          <ol>
            <li className='relative flex gap-4 pb-8'>
              <i aria-hidden className='absolute top-0 bottom-0 left-[17px] w-px bg-[#c9ccd6]' />
              <Avatar
                name={hacker?.name ?? '?'}
                src={hacker?.avatarUrl}
                size={36}
                className='relative ring-2 ring-white'
              />
              <div className='min-w-0 flex-1'>
                <div className='flex flex-wrap justify-between gap-x-3 text-[15px] text-[#777a8c]'>
                  <p>
                    <span className='text-[#33669e]'>{hacker?.name}</span> submitted a report to{' '}
                    <span className='text-[#33669e]'>{program.name}</span>.
                  </p>
                  <Stamp at={report.at} />
                </div>
                <Markdown text={report.body} codeTheme='light' className={text} />
              </div>
            </li>
            {report.activity.map((item) => (
              <Entry key={item.id} item={item} hacker={hacker} program={program} />
            ))}
          </ol>
          <Composer report={report} program={program} hacker={hacker?.name ?? 'the hacker'} />
        </div>
        <aside className='order-first text-[14px] @4xl:order-none'>
          <dl className='rounded-[4px] border border-(--line) p-4'>
            <Fact label='State'>
              <span className='inline-flex items-center gap-1.5'>
                <StateDot state={report.state} /> {STATE[report.state].label}
              </span>
            </Fact>
            <Fact label='Severity'>
              <SeverityPill severity={report.severity} />
            </Fact>
            <Fact label='Reporter'>{hacker?.name}</Fact>
            <Fact label='Reports here'>{others.length}</Fact>
            <Fact label='Reported to'>{program.name}</Fact>
            <Fact label='Asset'>{report.asset}</Fact>
            <Fact label='Weakness'>{report.weakness}</Fact>
            <Fact label='Bounty'>{report.bountyCents ? price(report.bountyCents) : 'None'}</Fact>
            <Fact label='Visibility'>Private</Fact>
          </dl>
        </aside>
      </div>
    </div>
  );
}
