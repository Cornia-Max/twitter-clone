import { useState } from 'react';
import cn from 'clsx';
import { ArrowUpRight, Phone, Undo2 } from 'lucide-react';
import { clock, DAY, SECOND, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { dayKey, keepMine, mayTakeBack, takeBack, teach, usePilot } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { AREA_ICON, Button, clockText, money, openPlace, Sheet } from './kit';
import { BAD, FIELD, FILL, FOCUS, QUIET } from './tone';
import type { CSSProperties } from 'react';
import type { LogLine } from '@/world/autopilot';

const HOW: Record<LogLine['status'], string> = {
  planned: 'Planned',
  done: 'Done',
  left: 'Left alone',
  called_off: 'Called off',
  taken_back: 'Taken back',
  failed: 'Did not work',
  blocked: 'Refused'
};

/** 'in 0:24', counted down. */
function Until({ at }: { at: number }): React.JSX.Element {
  const now = useNow(SECOND);
  const left = Math.max(0, Math.round((at - now) / SECOND));
  return (
    <>
      {left > 3600
        ? `at ${clockText(at)}`
        : left
          ? `in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
          : 'now'}
    </>
  );
}

export function Line({ line, onOpen }: { line: LogLine; onOpen: () => void }): React.JSX.Element {
  const Icon = line.app === 'phone' ? Phone : AREA_ICON[line.area];
  const gone = ['called_off', 'taken_back'].includes(line.status);
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        'flex w-full items-start gap-3.5 px-5 py-3 text-left active:bg-black/4 dark:active:bg-white/5',
        FOCUS,
        'focus-visible:ring-inset'
      )}
    >
      <span
        className={cn(
          'mt-0.5 grid size-9 shrink-0 place-items-center rounded-full',
          line.status === 'planned' ? 'bg-(--ap) text-(--ap-on)' : FILL
        )}
      >
        <Icon size={18} strokeWidth={2} aria-hidden />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='flex items-baseline gap-2'>
          <span
            className={cn(
              'min-w-0 flex-1 text-[16px] leading-[21px] font-medium',
              gone && 'line-through opacity-60'
            )}
          >
            {line.what}
          </span>
          {!!line.promised && !line.cents && !gone && (
            <span className={cn('shrink-0 text-[14px] tabular-nums', QUIET)}>
              {money(line.promised)} promised
            </span>
          )}
          {line.cents > 0 && !gone && (
            <span className='shrink-0 text-[15px] font-semibold tabular-nums'>{money(line.cents)}</span>
          )}
        </span>
        <span className={cn('block truncate text-[14px] leading-5', QUIET)}>{line.title}</span>
        <span className='block text-[14px] leading-5'>{line.why}</span>
        {line.unasked && !gone && (
          <span className={cn('block text-[14px] leading-5', QUIET)}>Decided without asking you.</span>
        )}
        {line.note && line.status !== 'done' && (
          <span className={cn('block text-[14px] leading-5', line.status === 'failed' ? BAD : QUIET)}>
            {line.note}
          </span>
        )}
        <span className={cn('block pt-0.5 text-[13px] leading-[18px]', QUIET)}>
          {line.status === 'planned' ? (
            <span className='font-medium text-(--ap)'>
              Happens <Until at={line.doneAt ?? line.at} />
            </span>
          ) : (
            `${HOW[line.status]}, ${clockText(line.doneAt ?? line.at)}`
          )}
        </span>
      </span>
    </button>
  );
}

const dayName = (at: number): string => {
  const key = dayKey(at);
  if (key === dayKey(clock.now())) return 'Today';
  if (key === dayKey(clock.now() - DAY)) return 'Yesterday';
  return inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric' });
};

export function byDay(lines: LogLine[]): { name: string; lines: LogLine[] }[] {
  const days: { name: string; lines: LogLine[] }[] = [];
  for (const line of lines) {
    const name = dayName(line.at);
    const last = days.at(-1);
    if (last?.name === name) last.lines.push(line);
    else days.push({ name, lines: [line] });
  }
  return days;
}

/** One decision, all of it: what went out, where it is, and what the player would have done. */
export function LineSheet({
  line,
  style,
  className,
  onClose
}: {
  line: LogLine;
  style?: CSSProperties;
  className?: string;
  onClose: () => void;
}): React.JSX.Element {
  useNow(SECOND);
  const pilot = usePilot(line.companyId);
  const [lesson, setLesson] = useState('');
  const [writing, setWriting] = useState(false);
  const person = line.actorId ?? line.matter;
  const mine = pilot?.mine.some(({ id }) => id === person) ?? false;
  const back = mayTakeBack(line);
  const own = line.matter.startsWith('own:');
  return (
    <Sheet title={line.what} onClose={onClose} style={style} className={className}>
      <p className={cn('text-[15px] leading-[21px] [overflow-wrap:anywhere]', QUIET)}>
        {line.title}
        {line.cents > 0 && `, ${money(line.cents)}`}
        {!!line.promised && !line.cents && `, ${money(line.promised)} promised`}
      </p>
      <p className='pt-3 text-[16px] leading-[23px]'>{line.why}</p>
      {line.input.text && (
        <blockquote
          className={cn(
            'thin-scrollbar mt-4 max-h-[38cqh] overflow-y-auto rounded-[18px] px-4 py-3 text-[15px] leading-[21px] whitespace-pre-line [overflow-wrap:anywhere]',
            FILL
          )}
        >
          {line.input.text}
        </blockquote>
      )}
      <p className={cn('pt-3 text-[14px] leading-5', line.status === 'failed' ? BAD : QUIET)}>
        {HOW[line.status]}{' '}
        {inHomeTime(line.doneAt ?? line.at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
        {line.note && `. ${line.note}`}
        {line.taught && `. You would have: ${line.taught}`}
      </p>
      <div className='grid gap-2.5 pt-5'>
        {back && (
          <Button
            tone='strong'
            onClick={() => {
              if (takeBack(line.id)) toast(line.status === 'planned' ? 'Called off' : 'Taken back');
              else toast('That is no longer possible');
            }}
          >
            <Undo2 size={19} aria-hidden />
            {line.status === 'planned' ? 'Call it off' : 'Take it back'}
          </Button>
        )}
        {!(own && line.status !== 'done') && (
          <Button onClick={() => (onClose(), openPlace(line))}>
            {line.app === 'phone' ? 'Read the call' : 'Open it'} <ArrowUpRight size={19} aria-hidden />
          </Button>
        )}
        {line.status === 'done' && !back && (
          <p className={cn('px-1 text-[13.5px] leading-[19px]', QUIET)}>
            This is out and cannot be taken back.
          </p>
        )}
        {!writing && !line.taught && (
          <Button onClick={() => setWriting(true)}>I would have done it differently</Button>
        )}
        {writing && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!lesson.trim()) return;
              toast(teach(line.id, lesson) === 'again' ? 'It decides again, your way' : 'Noted as a rule');
              onClose();
            }}
            className='grid gap-2.5'
          >
            <textarea
              autoFocus
              rows={2}
              value={lesson}
              maxLength={300}
              aria-label='What you would have done'
              placeholder='What would you have done?'
              onChange={(event) => setLesson(event.target.value)}
              className={cn(FIELD, 'field-sizing-content max-h-40 resize-none')}
            />
            <Button type='submit' tone='strong' disabled={!lesson.trim()}>
              From now on like that
            </Button>
          </form>
        )}
        {!own && (
          <Button
            aria-pressed={mine}
            onClick={() => {
              keepMine(line.companyId, person, line.title.split(': ')[0], !mine);
              toast(mine ? 'It may decide this again' : 'It asks you from now on');
            }}
          >
            {mine ? 'Let it decide here again' : `Always ask me about ${line.actorId ? 'them' : 'this'}`}
          </Button>
        )}
      </div>
    </Sheet>
  );
}
