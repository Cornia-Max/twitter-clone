import { useState } from 'react';
import cn from 'clsx';
import { Briefcase, CalendarDays, Sun, Sofa } from 'lucide-react';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { Dialog } from '@/ui/dialog';
import { addLabel, labelProblem, setLabel } from '../engine/actions';
import { usePrefs } from '../engine/state';
import { futureDate, HOVER, INK, LABEL_COLOURS, Pill, QUIET, undoable } from './shared';
import type { ReactNode } from 'react';
import type { Id, Ms } from '@/contracts/common';
import type { Thread } from '../engine/threads';

export const PANEL =
  'rounded-[28px] bg-[#f0f4f9] font-google text-[#1f1f1f] shadow-xl dark:bg-[#282a2c] dark:text-[#e3e3e3]';

const at = (days: number, hour: number): Ms => {
  const date = new Date(clock.now());
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
};
const untilWeekday = (day: number): number => (day - new Date(clock.now()).getDay() + 7) % 7 || 7;

type Choice = [label: string, at: Ms, icon: typeof Sun];
const snoozeChoices = (): Choice[] => {
  const hour = new Date(clock.now()).getHours();
  const weekend = new Date(clock.now()).getDay();
  return [
    ...(hour < 17 ? [['Later today', at(0, 18), Sun] as Choice] : []),
    ['Tomorrow', at(1, 8), Sun],
    ...(weekend >= 1 && weekend <= 4 ? [['This weekend', at(untilWeekday(6), 8), Sofa] as Choice] : []),
    ['Next week', at(untilWeekday(1), 8), Briefcase]
  ];
};
const sendChoices = (): Choice[] => {
  const hour = new Date(clock.now()).getHours();
  return [
    ...(hour < 8
      ? [['This morning', at(0, 8), Sun] as Choice]
      : hour < 13
        ? [['This afternoon', at(0, 13), Sun] as Choice]
        : []),
    ['Tomorrow morning', at(1, 8), Sun],
    ['Tomorrow afternoon', at(1, 13), Sun],
    ...(untilWeekday(1) > 1 ? [['Monday morning', at(untilWeekday(1), 8), Briefcase] as Choice] : [])
  ];
};

const forInput = (ms: Ms): string =>
  new Date(ms - new Date(ms).getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);

/** "Snooze until..." and "Schedule send": the usual times, or a date and time of your own. */
export function TimeDialog({
  kind,
  onClose,
  onPick
}: {
  kind: 'snooze' | 'send';
  onClose: () => void;
  onPick: (at: Ms) => void;
}): React.JSX.Element {
  const [custom, setCustom] = useState<string | null>(null);
  const [error, setError] = useState('');
  const now = clock.now();
  const title = kind === 'snooze' ? 'Snooze until...' : 'Schedule send';
  const row = cn('flex h-14 w-full items-center gap-4 px-6 text-left text-[15px]', HOVER);
  return (
    <Dialog open label={title} onClose={onClose} className={cn(PANEL, 'w-[340px] py-5')}>
      <h2 className='px-6 text-[22px]'>{title}</h2>
      {custom === null ? (
        <div className='mt-3'>
          {(kind === 'snooze' ? snoozeChoices() : sendChoices()).map(([label, time, Icon]) => (
            <button key={label} type='button' className={row} onClick={() => (onClose(), onPick(time))}>
              <Icon size={20} className={QUIET} aria-hidden />
              <span className='flex-1'>{label}</span>
              <span className={cn('text-[13px]', QUIET)}>
                {futureDate(time, now).replace(/^Today, /, '')}
              </span>
            </button>
          ))}
          <button type='button' className={row} onClick={() => setCustom(forInput(at(1, 9)))}>
            <CalendarDays size={20} className={QUIET} aria-hidden />
            Pick date & time
          </button>
        </div>
      ) : (
        <form
          className='mt-5 px-6'
          onSubmit={(event) => {
            event.preventDefault();
            const time = new Date(custom).getTime();
            if (!(time > clock.now() + MINUTE)) return setError('Choose a time in the future');
            if (time > clock.now() + 365 * DAY) return setError('Choose a time within the next year');
            onClose();
            onPick(time);
          }}
        >
          <input
            type='datetime-local'
            autoFocus
            value={custom}
            min={forInput(now + 5 * MINUTE)}
            onChange={(event) => (setCustom(event.target.value), setError(''))}
            aria-label='Date and time'
            className='h-14 w-full rounded-[4px] border border-[#747775] bg-transparent px-3 text-[16px] outline-none focus:border-2 focus:border-[#0b57d0] dark:border-[#8e918f] dark:scheme-dark dark:focus:border-[#a8c7fa]'
          />
          {error && (
            <p role='alert' className='mt-2 text-[12px] text-[#b3261e] dark:text-[#f2b8b5]'>
              {error}
            </p>
          )}
          <div className='mt-5 flex justify-end'>
            <Pill onClick={() => setCustom(null)}>Back</Pill>
            <Pill primary type='submit' className='ml-1'>
              {kind === 'snooze' ? 'Save' : 'Schedule send'}
            </Pill>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** New label, also used to rename one. */
export function LabelForm({
  accountId,
  name = '',
  colour,
  onClose,
  onSave
}: {
  accountId: Id;
  name?: string;
  colour?: string;
  onClose: () => void;
  onSave: (name: string, colour?: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState(name);
  const [picked, setPicked] = useState(colour);
  const [error, setError] = useState('');
  return (
    <Dialog
      open
      label={name ? 'Edit label' : 'New label'}
      onClose={onClose}
      className={cn(PANEL, 'w-[360px] p-6')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const problem = text.trim() === name ? null : labelProblem(accountId, text);
          if (problem) return setError(problem);
          onSave(text.trim(), picked);
          onClose();
        }}
      >
        <h2 className='text-[22px]'>{name ? 'Edit label' : 'New label'}</h2>
        <input
          autoFocus
          value={text}
          onChange={(event) => (setText(event.target.value), setError(''))}
          aria-label='Label name'
          placeholder='Label name'
          className='mt-4 h-12 w-full border-b-2 border-[#0b57d0] bg-transparent text-[16px] outline-none dark:border-[#a8c7fa]'
        />
        {error && (
          <p role='alert' className='mt-2 text-[12px] text-[#b3261e] dark:text-[#f2b8b5]'>
            {error}
          </p>
        )}
        <div role='radiogroup' aria-label='Colour' className='mt-5 flex flex-wrap gap-2.5'>
          {[undefined, ...LABEL_COLOURS.slice(1)].map((c) => (
            <button
              key={c ?? 'none'}
              type='button'
              role='radio'
              aria-checked={picked === c}
              aria-label={c ?? 'No color'}
              onClick={() => setPicked(c)}
              className={cn(
                'h-7 w-7 rounded-full outline-offset-2',
                picked === c && 'outline-2',
                !c && 'bg-[#c4c7c5] dark:bg-[#747775]'
              )}
              style={{ background: c }}
            />
          ))}
        </div>
        <div className='mt-6 flex justify-end'>
          <Pill onClick={onClose}>Cancel</Pill>
          <Pill primary type='submit' className='ml-1'>
            {name ? 'Save' : 'Create'}
          </Pill>
        </div>
      </form>
    </Dialog>
  );
}

/** "Label as": tick labels for one or more conversations. */
export function LabelDialog({
  accountId,
  threads,
  onClose
}: {
  accountId: Id;
  threads: Thread[];
  onClose: () => void;
}): React.JSX.Element {
  const { labels } = usePrefs(accountId);
  const [on, setOn] = useState(
    () =>
      new Set(labels.map(({ name }) => name).filter((name) => threads.every((t) => t.labels.includes(name))))
  );
  const [adding, setAdding] = useState(false);
  if (adding)
    return (
      <LabelForm
        accountId={accountId}
        onClose={() => setAdding(false)}
        onSave={(name, color) => {
          addLabel(accountId, { name, color });
          setOn(new Set([...on, name]));
        }}
      />
    );
  return (
    <Dialog
      open
      label='Label as'
      onClose={onClose}
      className={cn(PANEL, 'flex max-h-[80%] w-[340px] flex-col py-5')}
    >
      <h2 className='px-6 text-[22px]'>Label as</h2>
      <div className='mt-3 min-h-0 flex-1 overflow-y-auto'>
        {labels.map(({ name }) => (
          <label
            key={name}
            className={cn('flex h-12 cursor-pointer items-center gap-4 px-6 text-[15px]', HOVER)}
          >
            <input
              type='checkbox'
              checked={on.has(name)}
              onChange={() =>
                setOn((s) => new Set(s.has(name) ? [...s].filter((n) => n !== name) : [...s, name]))
              }
              className='h-[18px] w-[18px] accent-[#0b57d0] dark:accent-[#a8c7fa] dark:scheme-dark dark:accent-[#a8c7fa]'
            />
            <span className='truncate'>{name}</span>
          </label>
        ))}
        {!labels.length && <p className={cn('px-6 py-2 text-[14px]', QUIET)}>No labels yet.</p>}
      </div>
      <div className='mt-4 flex px-4'>
        <Pill onClick={() => setAdding(true)}>New label</Pill>
        <Pill onClick={onClose} className='ml-auto'>
          Cancel
        </Pill>
        <Pill
          primary
          className='ml-1'
          onClick={() => {
            const ids = threads.map(({ id }) => id);
            const undos = labels
              .filter(({ name }) => threads.some((t) => t.labels.includes(name) !== on.has(name)))
              .filter(({ name }) => on.has(name) || threads.every((t) => t.labels.includes(name)))
              .map(({ name }) => setLabel(ids, name, on.has(name)));
            onClose();
            if (undos.length) undoable('Labels updated', () => undos.reverse().forEach((undo) => undo()));
          }}
        >
          OK
        </Pill>
      </div>
    </Dialog>
  );
}

export function Ask({
  title,
  children,
  action,
  danger,
  onYes,
  onClose
}: {
  title: string;
  children: ReactNode;
  action?: string;
  danger?: boolean;
  onYes?: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open
      role='alertdialog'
      label={title}
      onClose={onClose}
      className={cn(PANEL, INK, 'w-[360px] p-6')}
    >
      <h2 className='text-[22px] leading-7'>{title}</h2>
      <div className={cn('mt-3 text-[14px] leading-5', QUIET)}>{children}</div>
      <div className='mt-6 flex justify-end'>
        {onYes && <Pill onClick={onClose}>Cancel</Pill>}
        <Pill
          primary
          className={cn(
            'ml-1',
            danger && 'bg-[#b3261e]! text-white! dark:bg-[#f2b8b5]! dark:text-[#601410]!'
          )}
          onClick={() => (onClose(), onYes?.())}
        >
          {action ?? 'OK'}
        </Pill>
      </div>
    </Dialog>
  );
}
