import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { award, comment, FEE, isClosed, setSeverity, setState, SEVERITIES } from '../engine/bounty';
import { Button, Input, price, Problem, Select, STATE, TextArea, titled } from './kit';
import type { Program, Report, ReportState, Severity } from '../engine/bounty';

type Action = 'comment' | 'state' | 'close' | 'award' | 'severity';

const ACTION: Record<Action, string> = {
  comment: 'Add comment',
  state: 'Change state',
  close: 'Close report',
  award: 'Set award',
  severity: 'Set severity'
};
const OPEN: ReportState[] = ['new', 'triaged', 'needs-more-info'];
const CLOSED: ReportState[] = ['resolved', 'informative', 'not-applicable', 'duplicate', 'spam'];

const dollars = (text: string): number => Math.round((Number(text.replace(/[$,\s]/g, '')) || 0) * 100);

export function Composer({
  report,
  program,
  hacker
}: {
  report: Report;
  program: Program;
  hacker: string;
}): React.JSX.Element {
  const account = useAccount('hackerone');
  const [action, setAction] = useState<Action>('comment');
  const [text, setText] = useState('');
  const [state, pickState] = useState<ReportState | ''>('');
  const [severity, pickSeverity] = useState<Severity | ''>('');
  const [amount, setAmount] = useState('');
  const [bonus, setBonus] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const cents = dollars(amount);
  const extra = dollars(bonus ?? '');
  const states = action === 'close' ? CLOSED : OPEN;
  const closed = isClosed(report.state);

  const choose = (next: Action): void => {
    setAction(next);
    pickState('');
    setProblem('');
  };
  const send = (): void => {
    if (action === 'comment') {
      if (!text.trim()) return setProblem('Write a comment first.');
      comment(report.id, text);
    } else if (action === 'severity') {
      if (!severity) return setProblem('Select a severity.');
      setSeverity(report.id, severity);
      if (text.trim()) comment(report.id, text);
    } else if (action === 'award') {
      const result = award(report.id, cents, extra, text);
      if (!result.ok) return setProblem(result.message ?? 'The award could not be paid.');
    } else {
      if (!state) return setProblem('Select a state.');
      setState(report.id, state, text);
    }
    setText('');
    setAmount('');
    setBonus(null);
    choose('comment');
  };

  const target = 'w-full @md:w-52';
  return (
    <div className='flex gap-3 border-t border-(--line) pt-5'>
      <span className='hidden shrink-0 @lg:block'>
        <Avatar name={account?.displayName ?? ''} src={account?.avatarUrl} size={36} />
      </span>
      <div className='min-w-0 flex-1 space-y-3'>
        <div className='flex flex-wrap items-center gap-2'>
          <Select
            aria-label='Action'
            value={action}
            onChange={(e) => choose(e.target.value as Action)}
            className={target}
          >
            {(Object.keys(ACTION) as Action[])
              .filter((key) => key !== 'close' || !closed)
              .map((key) => (
                <option key={key} value={key}>
                  {key === 'state' && closed ? 'Reopen report' : ACTION[key]}
                </option>
              ))}
          </Select>
          {action !== 'comment' && <ChevronRight size={18} className='hidden @md:block' />}
          {(action === 'state' || action === 'close') && (
            <Select
              aria-label='State'
              value={state}
              onChange={(e) => pickState(e.target.value as ReportState)}
              className={target}
            >
              <option value=''>Select…</option>
              {states
                .filter((s) => s !== report.state)
                .map((s) => (
                  <option key={s} value={s}>
                    {STATE[s].label}
                  </option>
                ))}
            </Select>
          )}
          {action === 'severity' && (
            <Select
              aria-label='Severity'
              value={severity}
              onChange={(e) => pickSeverity(e.target.value as Severity)}
              className={target}
            >
              <option value=''>Select…</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {titled(s)}
                </option>
              ))}
            </Select>
          )}
          {action === 'award' && (
            <>
              <span className='relative w-28'>
                <span className='absolute top-2.5 left-3'>$</span>
                <Input
                  aria-label='Amount'
                  inputMode='decimal'
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setProblem('');
                  }}
                  className='pl-7'
                />
              </span>
              {bonus === null ? (
                <button
                  type='button'
                  onClick={() => setBonus('')}
                  className='min-h-11 text-[15px] text-(--blue)'
                >
                  Add bonus
                </button>
              ) : (
                <span className='relative w-32'>
                  <span className='absolute top-2.5 left-3'>+ $</span>
                  <Input
                    aria-label='Bonus'
                    inputMode='decimal'
                    value={bonus}
                    onChange={(e) => setBonus(e.target.value)}
                    className='pl-10'
                  />
                </span>
              )}
            </>
          )}
        </div>
        <div className='overflow-hidden rounded-[4px] border border-[#c4c8d3]'>
          <TextArea
            aria-label='Comment'
            rows={4}
            placeholder='Leave a comment to all participants'
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setProblem('');
            }}
            className='block resize-y rounded-none border-0 focus:ring-0'
          />
          <div className='flex items-center justify-between border-t border-(--line) bg-[#f4f4f5] text-[14px] text-(--soft)'>
            <span className='border-r border-(--line) bg-white px-3.5 py-2.5'>Write</span>
            <span className='px-3.5'>
              Parsed with{' '}
              <button
                type='button'
                className='text-(--blue)'
                onClick={() => openUrl('https://docs.hackerone.com/en/articles/8410365-using-markdown')}
              >
                Markdown
              </button>
            </span>
          </div>
        </div>
        {action === 'award' && cents + extra > 0 && (
          <p className='relative rounded-[4px] border border-[#c4c8d3] px-4 py-3 text-[14px]'>
            <span className='absolute -top-2 right-3 bg-white px-1.5 text-[10px] tracking-wide'>PREVIEW</span>
            {program.name} rewarded {hacker} with a <b>{price(cents)}</b> bounty
            {extra > 0 && ` and a ${price(extra)} bonus`}.
            <span className='block text-[13px] text-(--soft)'>
              You pay {price(Math.round((cents + extra) * (1 + FEE)))} including the {FEE * 100}% platform
              fee.
            </span>
          </p>
        )}
        <Problem>{problem}</Problem>
        <div className='flex justify-end'>
          <Button onClick={send}>{action === 'state' && closed ? 'Reopen report' : ACTION[action]}</Button>
        </div>
      </div>
    </div>
  );
}
