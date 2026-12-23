import { useState } from 'react';
import { CalendarClock, DoorOpen, FastForward, History, Sunrise } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, SECOND, useNow, useRealNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { LONGEST_SKIP, skipTo } from '@/kernel/skip';
import { chooseSpeed, heldBy, runningPrograms, SPEEDS, useRealTime, useSpeed } from '@/kernel/time';
import { openApp } from '@/os/api';
import { invoicesDue, invoicesInWords, setAutopay } from '@/world/account-desk/bills';
import { comingUp, dueInWords, helpUnderWay, homeBills } from '@/world/meanwhile';
import { usd } from '@/world/money';
import { duration } from '@/ui/format';
import { listPaymentSources } from '@/ui/payment-sources';
import { Button, FOCUS, MaterialDialog, TextField, Toggle } from '../../shared/controls';
import { Group, Line, RadioRow, Row } from '../kit';
import type { PaymentSource } from '@/ui/payment-sources';

const clockText = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** 'Thu, Dec 24, 9:00 AM', without the day while it is still today. */
function momentText(at: number, now: number): string {
  const time = clockText(at);
  if (new Date(at).toDateString() === new Date(now).toDateString()) return `Today, ${time}`;
  const year = new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : ('numeric' as const);
  return `${new Date(at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year })}, ${time}`;
}

const MORNING = 7;
export function nextMorning(now: number): number {
  const at = new Date(now);
  // Who is still up at two, or awake at half past five, means the morning that is about to come.
  if (at.getHours() >= MORNING) at.setDate(at.getDate() + 1);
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

/** Whether the player should hear something before that much time is gone. */
const isWorthAsking = (from: number, to: number): boolean =>
  to - from >= DAY / 2 ||
  comingUp(from, to).length > 0 ||
  helpUnderWay(from, to).length > 0 ||
  runningPrograms().length > 0 ||
  invoicesDue(to).length > 0 ||
  homeBills(to)?.autopay === false;

export function SkipSection(): React.JSX.Element {
  // What holds time up changes without a sign: a car stops, then there is a door to open.
  const now = useNow(2 * SECOND);
  const [asked, setAsked] = useState<Jump | null>(null);
  const [picking, setPicking] = useState(false);
  const hold = heldBy();

  const start = (jump: Jump): void => {
    const from = clock.now();
    const to = jump.to(from);
    // An hour in which nothing waits needs no question.
    if (isWorthAsking(from, to)) setAsked(jump);
    else void skipTo(to);
  };

  return (
    <>
      <Group
        title='Skip ahead'
        note={
          hold
            ? `${hold.why}. You can skip ahead when that is over.`
            : 'The world lives through that time: people answer, parcels arrive, bills come due. You can stop on the way, but there is no way back.'
        }
      >
        {hold?.open && (
          <Row
            icon={<Line>{<DoorOpen />}</Line>}
            title='Go there'
            detail={hold.why}
            onClick={() => hold.open && openApp(hold.open.appId, hold.open.path)}
          />
        )}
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

/** The account the household is paid from: the first with enough money in it, else the fullest. Never on credit. */
function householdAccount(cents: number): PaymentSource | undefined {
  const accounts = listPaymentSources().filter(({ card, disabled }) => !card && !disabled);
  return (
    accounts.find(({ availableCents }) => availableCents >= cents) ??
    accounts.sort((a, b) => b.availableCents - a.availableCents)[0]
  );
}
/** A name can end in a full stop of its own: 'rent to Ruth W.' */
const stop = (text: string): string => (text.endsWith('.') ? text : `${text}.`);

function PayOnTime({
  title,
  without,
  source,
  on,
  onChange
}: {
  title: string;
  /** What happens when it stays off. */
  without: string;
  source: PaymentSource;
  on: boolean;
  onChange: (on: boolean) => void;
}): React.JSX.Element {
  return (
    <button
      role='switch'
      aria-checked={on}
      className={`flex min-h-14 w-full items-center gap-4 rounded-2xl bg-(--m-text)/6 px-4 py-3 text-left ${FOCUS}`}
      onClick={() => onChange(!on)}
    >
      <span className='min-w-0 flex-1'>
        <span className='block font-medium text-(--m-text)'>{title}</span>
        <span className='block text-[13px] leading-[18px]'>
          {on ? `From ${source.title}. This turns AutoPay on, and it stays on.` : without}
        </span>
      </span>
      <Toggle on={on} />
    </button>
  );
}

/** What the player should know before it is too late to turn back. */
function AskDialog({ jump, onClose }: { jump: Jump; onClose: () => void }): React.JSX.Element {
  const [{ from, to, due, programs, help, home, account, invoices, owed, payer }] = useState(() => {
    const now = clock.now();
    const until = jump.to(now);
    const bills = homeBills(until);
    const open = invoicesDue(until);
    const sum = open.reduce((all, { cents }) => all + cents, 0);
    return {
      from: now,
      to: until,
      due: comingUp(now, until),
      programs: runningPrograms(),
      help: helpUnderWay(now, until),
      home: bills,
      account: bills?.autopay === false ? householdAccount(bills.cents) : undefined,
      invoices: open,
      owed: sum,
      payer: open.length ? householdAccount(sum) : undefined
    };
  });
  const [settling, setSettling] = useState(!!payer && payer.availableCents >= owed);
  const [paying, setPaying] = useState(!!home && !!account && account.availableCents >= home.cents);
  const [late, setLate] = useState(false);
  useRealTime('You are choosing how far to skip');
  useNow(5000);
  const hold = heldBy();
  const [program] = programs;
  const start = (): void => {
    // Nothing is stopped and nothing is paid for a skip that cannot begin.
    if (to <= clock.now()) return setLate(true);
    for (const { stop: end } of programs) end();
    if (paying && account) tryService('local')?.payByItself(account.source);
    if (settling && payer)
      for (const actorId of new Set(invoices.map((one) => one.actorId))) setAutopay(actorId, payer.source);
    onClose();
    void skipTo(to);
  };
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
          <Button size='s' disabled={!!hold || late} onClick={start}>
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
        {help.length > 0 && (
          <p>
            {help.map(({ name, at }) => `${name} on the way, there about ${clockText(at)}.`).join(' ')} The
            skip stops when they are where you are.
          </p>
        )}
        {due.length > 0 && <p>{stop(`Comes due until then: ${dueInWords(due)}`)}</p>}
        {home && (
          <p>
            {stop(`${home.count === 1 ? 'A bill' : `${home.count} bills`} for your home: ${home.words}`)}{' '}
            {home.cents > 0 && `About ${usd(home.cents)} altogether.`}{' '}
            {home.autopay
              ? 'AutoPay takes care of it.'
              : !account && 'You have no bank account they could be paid from.'}
          </p>
        )}
        {account && (
          <PayOnTime
            title='Pay them on time'
            without='Off: first come reminders, then they cut you off, and in the end you lose your home.'
            source={account}
            on={paying}
            onChange={setPaying}
          />
        )}
        {account && home && account.availableCents < home.cents && (
          <p>{`There is only ${usd(Math.max(0, account.availableCents))} in ${account.title}.`}</p>
        )}
        {invoices.length > 0 && (
          <p>
            {`${invoices.length === 1 ? 'An invoice' : `${invoices.length} invoices`} from companies: ${invoicesInWords(invoices, usd)}. ${usd(owed)} altogether.`}
          </p>
        )}
        {payer && (
          <PayOnTime
            title={invoices.length === 1 ? 'Pay this invoice on time' : 'Pay the invoices on time'}
            without='Off: whoever is not paid sends reminders, then switches off what you have from them. The skip stops the day before.'
            source={payer}
            on={settling}
            onChange={setSettling}
          />
        )}
        {payer && payer.availableCents < owed && (
          <p>{`There is only ${usd(Math.max(0, payer.availableCents))} in ${payer.title}.`}</p>
        )}
        {!due.length && !home && !help.length && !invoices.length && (
          <p>{`${duration(Math.round((to - from) / MINUTE) * MINUTE, 'long')} will pass. Nothing you know of comes due.`}</p>
        )}
        {late && <p role='alert'>This moment has passed while you were reading. Go back and choose again.</p>}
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
  useRealTime('You are choosing how far to skip');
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
  const now = useNow(2 * SECOND);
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
