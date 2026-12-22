import { useState } from 'react';
import { CalendarClock, FastForward, History, Sunrise } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, useNow, useRealNow } from '@/kernel/clock';
import { LONGEST_SKIP, skipTo } from '@/kernel/skip';
import { chooseSpeed, heldBy, runningPrograms, SPEEDS, useSpeed } from '@/kernel/time';
import { comingUp, dueInWords } from '@/world/meanwhile';
import { duration } from '@/ui/format';
import { Button, MaterialDialog, TextField } from '../../shared/controls';
import { Group, Line, RadioRow, Row } from '../kit';

/** 'Thu, Dec 24, 9:00 AM', without the day while it is still today. */
function momentText(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (new Date(at).toDateString() === new Date(now).toDateString()) return `Today, ${time}`;
  const year = new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : ('numeric' as const);
  return `${new Date(at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year })}, ${time}`;
}

const MORNING = 7;
function nextMorning(now: number): number {
  const at = new Date(now);
  // Who is still up at two means the morning that is about to come.
  if (at.getHours() >= 5) at.setDate(at.getDate() + 1);
  return at.setHours(MORNING, 0, 0, 0);
}
/** The same day next month, or its last one. */
function inAMonth(now: number): number {
  const at = new Date(now);
  const day = at.getDate();
  at.setMonth(at.getMonth() + 1);
  if (at.getDate() !== day) at.setDate(0);
  return at.getTime();
}

interface Jump {
  title: string;
  to: (now: number) => number;
}
const JUMPS: Jump[] = [
  { title: '1 hour', to: (now) => now + HOUR },
  { title: 'Until the morning', to: nextMorning },
  { title: '1 day', to: (now) => now + DAY },
  { title: '1 week', to: (now) => now + 7 * DAY },
  { title: '1 month', to: inAMonth }
];

export function SkipSection(): React.JSX.Element {
  const now = useNow(MINUTE);
  const [asked, setAsked] = useState<Jump | null>(null);
  const [picking, setPicking] = useState(false);
  const hold = heldBy();

  const start = (jump: Jump): void => {
    const from = clock.now();
    const to = jump.to(from);
    const span = to - from;
    // An hour in which nothing waits needs no question.
    if (span < DAY / 2 && !comingUp(from, to).length && !runningPrograms().length) void skipTo(to);
    else setAsked(jump);
  };

  return (
    <>
      <Group
        title='Skip ahead'
        note={
          hold
            ? `${hold.why}. You can skip ahead when that is over.`
            : 'The world lives through that time: people answer, bills are paid, parcels arrive. You can stop on the way, but there is no way back.'
        }
      >
        {hold?.until && hold.offer && (
          <Row
            icon={<Line>{<FastForward />}</Line>}
            title={hold.offer}
            detail={momentText(hold.until, now)}
            onClick={() => void skipTo(hold.until ?? 0, { evenIfHeld: true })}
          />
        )}
        {JUMPS.map((jump) => (
          <Row
            key={jump.title}
            disabled={!!hold}
            icon={<Line>{jump.to === nextMorning ? <Sunrise /> : <FastForward />}</Line>}
            title={jump.title}
            detail={momentText(jump.to(now), now)}
            onClick={() => start(jump)}
          />
        ))}
        <Row
          disabled={!!hold}
          icon={<Line>{<CalendarClock />}</Line>}
          title='Choose a day and time'
          detail='Up to a year ahead'
          onClick={() => setPicking(true)}
        />
      </Group>
      {picking && (
        <PickDialog
          onClose={() => setPicking(false)}
          onPick={(at) => {
            setPicking(false);
            start({ title: '', to: () => at });
          }}
        />
      )}
      {asked && <AskDialog jump={asked} onClose={() => setAsked(null)} />}
    </>
  );
}

/** What the player should know before it is too late to turn back. */
function AskDialog({ jump, onClose }: { jump: Jump; onClose: () => void }): React.JSX.Element {
  const [{ from, to, due, programs }] = useState(() => {
    const now = clock.now();
    const until = jump.to(now);
    return { from: now, to: until, due: comingUp(now, until), programs: runningPrograms() };
  });
  const hold = heldBy();
  const [program] = programs;
  return (
    <MaterialDialog
      open
      onClose={onClose}
      title={`Skip to ${momentText(to, from)}?`}
      actions={
        <>
          <Button look='text' size='s' onClick={onClose}>
            Cancel
          </Button>
          <Button
            size='s'
            disabled={!!hold}
            onClick={() => {
              for (const { stop } of programs) stop();
              onClose();
              void skipTo(to);
            }}
          >
            {program ? 'Stop it and skip' : 'Skip'}
          </Button>
        </>
      }
    >
      <div className='flex flex-col gap-3'>
        {program && (
          <p>
            {programs.length > 1
              ? `${programs.length} programs are running, among them ${program.name} on ${program.where}.`
              : `${program.name} is running on ${program.where}.`}{' '}
            It really computes on your device, so it cannot be skipped: it will be cut off, as if you had
            closed the page. Rented machines go on costing money.
          </p>
        )}
        <p>
          {due.length
            ? `Comes due until then: ${dueInWords(due)}.`
            : `${duration(Math.round((to - from) / MINUTE) * MINUTE, 'long')} will pass. Nothing you know of comes due.`}
        </p>
        {hold && <p>{hold.why}. You can skip ahead when that is over.</p>}
      </div>
    </MaterialDialog>
  );
}

const two = (n: number): string => String(n).padStart(2, '0');
const dateValue = (at: Date): string => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

function PickDialog({
  onClose,
  onPick
}: {
  onClose: () => void;
  onPick: (at: number) => void;
}): React.JSX.Element {
  const [first] = useState(() => new Date(clock.now() + DAY));
  const [day, setDay] = useState(dateValue(first));
  const [time, setTime] = useState(`${two(first.getHours())}:${two(first.getMinutes())}`);
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const at = new Date(`${day}T${time}`).getTime();
    if (!Number.isFinite(at)) return setError('Enter a day and a time.');
    if (at <= clock.now()) return setError('That is already over.');
    if (at - clock.now() > LONGEST_SKIP) return setError('A year at most.');
    onPick(at);
  };
  const change = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    set(event.target.value);
    setError(null);
  };
  return (
    <MaterialDialog
      open
      onClose={onClose}
      title='Skip to'
      actions={
        <>
          <Button look='text' size='s' onClick={onClose}>
            Cancel
          </Button>
          <Button size='s' onClick={save}>
            Next
          </Button>
        </>
      }
    >
      <form
        noValidate
        className='flex flex-col gap-4 pt-2'
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField
          label='Day'
          type='date'
          min={dateValue(new Date(clock.now()))}
          value={day}
          onChange={change(setDay)}
        />
        <TextField label='Time' type='time' value={time} error={error} onChange={change(setTime)} />
      </form>
    </MaterialDialog>
  );
}

const SPEED_WORDS: Record<(typeof SPEEDS)[number], [title: string, detail: string]> = {
  1: ['Real time', 'A minute is a minute'],
  10: ['10 times as fast', 'An hour passes in 6 minutes'],
  60: ['60 times as fast', 'A minute passes every second, a day in 24 minutes'],
  600: ['600 times as fast', 'An hour passes in 6 seconds, a day in two and a half minutes']
};

export function SpeedSection(): React.JSX.Element {
  const { chosen, hold } = useSpeed();
  const now = useNow(MINUTE);
  const real = useRealNow(MINUTE);
  const ahead = Math.round(clock.ahead() / MINUTE) * MINUTE;
  return (
    <>
      <Group
        title='How fast does time run?'
        role='radiogroup'
        label='How fast time runs'
        note='It runs fast only while you are here and looking. Calls, conversations and your own programs always take as long as they really take.'
      >
        {SPEEDS.map((speed) => (
          <RadioRow
            key={speed}
            title={SPEED_WORDS[speed][0]}
            detail={chosen === speed && hold ? `Real time for now: ${hold.why}` : SPEED_WORDS[speed][1]}
            on={chosen === speed}
            onSelect={() => chooseSpeed(speed)}
          />
        ))}
      </Group>
      {ahead >= MINUTE && (
        <Group note='Posts and news from the real world keep coming in as they appear. Your Claude budget goes by real days.'>
          <Row
            icon={<Line>{<History />}</Line>}
            title={`${duration(ahead, 'long')} ahead of the real date`}
            detail={`Here it is ${momentText(now, 0)}, really ${momentText(real, 0)}`}
          />
        </Group>
      )}
    </>
  );
}
