import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronDown, Square, Trash2 } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { usage } from '@/brain';
import {
  addRule,
  autopilot,
  dayKey,
  dayText,
  dropRule,
  keepMine,
  sawIt,
  setLimits,
  shareLimit,
  shareSpent,
  spentOn,
  stopPilot,
  sumOf,
  sumSince,
  thinking,
  usePilot
} from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { Accept } from './accept';
import { AskCard } from './ask';
import { CallSettings } from './call/settings';
import { Chat } from './chat';
import { Button, clockText, money, openPlace, Part, Sheet, TextButton } from './kit';
import { LimitsForm } from './limits';
import { byDay, Line, LineSheet } from './log';
import { Start } from './start';
import { FIELD, FOCUS, INK, PHONE, QUIET } from './tone';
import type { CSSProperties } from 'react';
import type { LogLine, Pilot } from '@/world/autopilot';

const MORE = 25;

/** Filled, with what is used up of it. */
function Meter({
  label,
  used,
  of,
  text
}: {
  label: string;
  used: number;
  of: number;
  text: string;
}): React.JSX.Element {
  const part = of > 0 ? Math.min(1, used / of) : 0;
  return (
    <div>
      <div className='flex items-baseline justify-between gap-2 text-[14px]'>
        <span className={QUIET}>{label}</span>
        <span className='font-medium tabular-nums'>{text}</span>
      </div>
      <div className='mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/8 dark:bg-white/12'>
        <div className='h-full rounded-full bg-(--ap)' style={{ width: `${part * 100}%` }} />
      </div>
    </div>
  );
}

function Running({ pilot, busy, open }: { pilot: Pilot; busy: boolean; open: number }): React.JSX.Element {
  useNow(MINUTE);
  const { spent, used } = autopilot.use((s) => ({
    spent: spentOn(pilot.companyId, undefined, s.log),
    used: spentOn(pilot.companyId, undefined, s.log, true)
  }));
  const claude = usage.use((s) => ({ usd: shareSpent(s) })).usd;
  const planned = autopilot.use((s) => ({
    n: s.log.filter((l) => l.companyId === pilot.companyId && l.status === 'planned').length
  })).n;
  return (
    <section className='mx-3 rounded-[28px] bg-white px-5 pt-5 pb-5 dark:bg-[#1a1d23]'>
      <div className='flex items-center gap-3'>
        <span className='relative grid size-3 shrink-0 place-items-center'>
          {!pilot.quiet && (
            <span className='absolute inset-0 rounded-full bg-[#188038] motion-safe:animate-ping dark:bg-[#81c995]' />
          )}
          <span
            className={cn(
              'size-3 rounded-full',
              pilot.quiet ? 'bg-[#b06000] dark:bg-[#fdd663]' : 'bg-[#188038] dark:bg-[#81c995]'
            )}
          />
        </span>
        <p role='status' className='min-w-0 flex-1 text-[17px] leading-[22px] font-semibold'>
          {pilot.quiet
            ? 'Waiting'
            : busy
              ? 'Reading what came in'
              : planned
                ? `${planned} ${planned === 1 ? 'thing' : 'things'} about to happen`
                : open
                  ? 'Waiting for your answer'
                  : 'Watching over it'}
        </p>
      </div>
      <p className={cn('pt-1.5 text-[14.5px] leading-5', QUIET)}>
        {pilot.quiet ??
          `${pilot.aim ? `Aim: ${pilot.aim}. `.replace('.. ', '. ') : ''}${pilot.lookedAt ? `Last look ${clockText(pilot.lookedAt)}.` : 'It takes its first look now.'}`}
      </p>
      <Button
        tone='stop'
        className='mt-4 min-h-14 w-full text-[17px]'
        onClick={() => stopPilot(pilot.companyId)}
      >
        <Square size={17} fill='currentColor' strokeWidth={0} aria-hidden />
        Stop
      </Button>
      <div className='grid gap-3 pt-5'>
        <Meter
          label={used > spent ? 'Spent and promised today' : 'Spent today'}
          used={used}
          of={pilot.free ? 0 : pilot.perDayCents}
          text={pilot.free ? `${money(used)}, no limit` : `${money(used)} of ${money(pilot.perDayCents)}`}
        />
        <Meter
          label='Claude today'
          used={claude}
          of={shareLimit(pilot)}
          text={`$${claude.toFixed(2)} of $${shareLimit(pilot).toFixed(2)}`}
        />
      </div>
    </section>
  );
}

function Rules({ pilot }: { pilot: Pilot }): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <Part title='Your rules'>
      <ul className='px-5'>
        {pilot.rules.map((rule) => (
          <li key={rule.id} className='flex items-center gap-2 py-1'>
            <span className='min-w-0 flex-1 text-[15.5px] leading-[21px] [overflow-wrap:anywhere]'>
              {rule.text}
            </span>
            <button
              type='button'
              aria-label={`Delete: ${rule.text}`}
              onClick={() => dropRule(pilot.companyId, rule.id)}
              className={cn('grid size-11 shrink-0 place-items-center rounded-full', QUIET, FOCUS)}
            >
              <Trash2 size={19} aria-hidden />
            </button>
          </li>
        ))}
        {pilot.mine.map(({ id, label }) => (
          <li key={id} className='flex items-center gap-2 py-1'>
            <span className='min-w-0 flex-1 text-[15.5px] leading-[21px] [overflow-wrap:anywhere]'>
              Always ask me about {label}
            </span>
            <button
              type='button'
              aria-label={`Let it decide about ${label} again`}
              onClick={() => keepMine(pilot.companyId, id, label, false)}
              className={cn('grid size-11 shrink-0 place-items-center rounded-full', QUIET, FOCUS)}
            >
              <Trash2 size={19} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form
        className='flex gap-2 px-5 pt-2 pb-3'
        onSubmit={(event) => {
          event.preventDefault();
          addRule(pilot.companyId, text);
          setText('');
        }}
      >
        <input
          value={text}
          maxLength={300}
          aria-label='A new rule'
          placeholder='Never give more than 10% off'
          onChange={(event) => setText(event.target.value)}
          className={cn(FIELD, 'min-w-0 flex-1')}
        />
        <Button type='submit' disabled={!text.trim()}>
          Add
        </Button>
      </form>
    </Part>
  );
}

/** It read them and nothing had to be done. Worth looking up, not worth the first place. */
const isQuiet = ({ status, approved }: LogLine): boolean => status === 'left' && !approved;
function LeftAlone({
  lines,
  onOpen
}: {
  lines: LogLine[];
  onOpen: (line: LogLine) => void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  if (!lines.length) return null;
  return (
    <>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          'flex min-h-12 w-full items-center gap-2 px-5 text-left text-[14.5px] font-medium',
          QUIET,
          FOCUS,
          'focus-visible:ring-inset'
        )}
      >
        <span className='flex-1'>
          {lines.length === 1 ? 'One thing' : `${lines.length} things`} read and left alone
        </span>
        <ChevronDown size={18} className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && lines.map((line) => <Line key={line.id} line={line} onOpen={() => onOpen(line)} />)}
    </>
  );
}

/** What happened since they last looked. Each line leads to the message itself. */
function Away({ companyId, since }: { companyId: string; since: number }): React.JSX.Element | null {
  const { log, asks } = autopilot.use((s) => ({ log: s.log, asks: s.asks }));
  const [all, setAll] = useState(false);
  const sum = sumSince(companyId, since, { ...autopilot.get(), log, asks });
  if (!sum.lines.length) return null;
  // Whoever was on the phone comes first.
  const sorted = [...sum.lines].sort((a, b) => Number(b.app === 'phone') - Number(a.app === 'phone'));
  const lines = all ? sorted : sorted.slice(0, 6);
  return (
    <Part title='While you were away'>
      <p className={cn('px-5 pb-1 text-[14px] leading-5', QUIET)}>{dayText(sum)}.</p>
      {lines.map((line) => (
        <Line key={line.id} line={line} onOpen={() => openPlace(line)} />
      ))}
      {sum.lines.length > lines.length && (
        <TextButton className='mx-5 h-11' onClick={() => setAll(true)}>
          All {sum.lines.length}
        </TextButton>
      )}
    </Part>
  );
}

/** What it did, by day. The word for the evening stands above the day it is about. */
function Log({
  companyId,
  onOpen
}: {
  companyId: string;
  onOpen: (line: LogLine) => void;
}): React.JSX.Element | null {
  const { log, days, asks } = autopilot.use((s) => ({ log: s.log, days: s.days, asks: s.asks }));
  const [many, setMany] = useState(MORE);
  const mine = log.filter((l) => l.companyId === companyId);
  const today = dayKey(clock.now());
  if (!mine.length) return null;
  return (
    <>
      {byDay(mine.slice(0, many)).map(({ name, lines }) => {
        const key = dayKey(lines[0].at);
        const sum =
          key === today
            ? sumOf(companyId, today, { ...autopilot.get(), log, asks })
            : days.find((d) => d.companyId === companyId && d.day === key);
        return (
          <Part key={name} title={name}>
            {sum && <p className={cn('px-5 pb-1 text-[14px] leading-5', QUIET)}>{dayText(sum)}.</p>}
            {lines
              .filter((line) => !isQuiet(line))
              .map((line) => (
                <Line key={line.id} line={line} onOpen={() => onOpen(line)} />
              ))}
            <LeftAlone lines={lines.filter(isQuiet)} onOpen={onOpen} />
          </Part>
        );
      })}
      {mine.length > many && (
        <div className='px-3'>
          <Button className='w-full bg-white! dark:bg-[#1a1d23]!' onClick={() => setMany(many + MORE)}>
            Earlier
          </Button>
        </div>
      )}
    </>
  );
}

/** Everything about the deputy of one company. The place around it gives the colour with `--ap` and `--ap-on`. */
export function AutopilotPage({
  companyId,
  name,
  ask,
  style,
  theme = PHONE,
  back,
  className
}: {
  companyId: string;
  name: string;
  /** The question a notification leads to. */
  ask?: string | null;
  style?: CSSProperties;
  /** Classes that say what `--ap` and `--ap-on` are. */
  theme?: string;
  back?: () => void;
  className?: string;
}): React.JSX.Element {
  const pilot = usePilot(companyId);
  const { busy } = thinking.use((s) => ({ busy: !!s.looking[companyId] }));
  const open = autopilot
    .use((s) => ({ all: s.asks }))
    .all.filter((a) => a.companyId === companyId && a.status === 'open');
  const [line, setLine] = useState<string | null>(null);
  const [limits, setOpenLimits] = useState(false);
  const shown = autopilot.use((s) => ({ one: line ? s.log.find((l) => l.id === line) : undefined })).one;
  const root = useRef<HTMLDivElement>(null);
  // From when they last had it open until they opened it now.
  const [since] = useState(() =>
    pilot?.seenAt && clock.now() - pilot.seenAt > 5 * MINUTE ? pilot.seenAt : null
  );
  useEffect(() => {
    sawIt(companyId);
    return () => sawIt(companyId);
  }, [companyId]);
  useEffect(() => {
    if (ask)
      root.current?.querySelector(`[data-ask="${CSS.escape(ask)}"]`)?.scrollIntoView({ block: 'start' });
  }, [ask]);
  const past = pilot && !pilot.on && pilot.parting;

  return (
    <div
      ref={root}
      data-autopilot-page
      style={style}
      className={cn(
        '@container/autopilot thin-scrollbar relative h-full overflow-y-auto overscroll-contain bg-[#f1f3f7] font-google dark:bg-[#0f1115]',
        INK,
        theme,
        className
      )}
    >
      <header className='sticky top-0 z-10 flex h-16 items-center gap-1 bg-inherit px-2'>
        {back && (
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className={cn('grid size-12 shrink-0 place-items-center rounded-full', FOCUS)}
          >
            <ArrowLeft size={23} aria-hidden />
          </button>
        )}
        <span className={cn('min-w-0 flex-1', !back && 'pl-3')}>
          <h1 className='truncate text-[20px] leading-6 font-semibold tracking-[-0.01em]'>Autopilot</h1>
          <span className={cn('block truncate text-[13.5px] leading-[18px]', QUIET)}>{name}</span>
        </span>
        {pilot?.on && (
          <TextButton className='mx-2 h-11' onClick={() => setOpenLimits(true)}>
            Limits
          </TextButton>
        )}
      </header>
      <div className='mx-auto max-w-[1040px] pb-10 @3xl/autopilot:grid @3xl/autopilot:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] @3xl/autopilot:grid-rows-[auto_1fr] @3xl/autopilot:items-start'>
        <div className='space-y-3 pb-3'>
          {pilot?.on ? (
            <Running pilot={pilot} busy={busy} open={open.length} />
          ) : (
            <>
              {past ? (
                <section className='mx-3 rounded-[28px] bg-white px-5 py-5 dark:bg-[#1a1d23]' role='status'>
                  <h2 className='text-[18px] font-semibold'>
                    Stopped{' '}
                    {pilot.stoppedAt &&
                      inHomeTime(pilot.stoppedAt, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}
                  </h2>
                  <p className='pt-1.5 text-[15.5px] leading-[22px] [overflow-wrap:anywhere]'>
                    {pilot.parting}
                  </p>
                </section>
              ) : (
                <p className='px-8 pt-1 pb-3 text-[17px] leading-6 text-balance'>
                  Lean back. It answers the mail, pays the bills, looks after customers and staff, and tells
                  you what it did.
                </p>
              )}
              <Start key={pilot?.stoppedAt} companyId={companyId} name={name} />
            </>
          )}
          <Accept companyId={companyId} name={name} />
          {open.length > 0 && (
            <Part title={open.length === 1 ? 'It asks you' : `It asks you ${open.length} things`}>
              <div className='divide-y divide-black/8 dark:divide-white/10'>
                {open.map((one) => (
                  <AskCard key={one.id} ask={one} />
                ))}
              </div>
            </Part>
          )}
        </div>
        <div className='space-y-3 pb-3 empty:hidden @3xl/autopilot:col-start-2 @3xl/autopilot:row-span-2 @3xl/autopilot:row-start-1'>
          {since && <Away companyId={companyId} since={since} />}
          <Log companyId={companyId} onOpen={(one) => setLine(one.id)} />
        </div>
        <div className='space-y-3'>
          {pilot && (
            <Part title='Talk to it'>
              <Chat companyId={companyId} on={pilot.on} />
            </Part>
          )}
          {pilot && (
            <Part title='Calls it takes'>
              <CallSettings />
            </Part>
          )}
          {pilot && <Rules pilot={pilot} />}
        </div>
      </div>
      {shown && (
        <LineSheet
          key={shown.id}
          line={shown}
          style={style}
          className={theme}
          onClose={() => setLine(null)}
        />
      )}
      {limits && pilot && (
        <Sheet title='Limits' style={style} className={theme} onClose={() => setOpenLimits(false)}>
          <LimitsForm limits={pilot} onChange={(change) => setLimits(companyId, change)} />
          <Button tone='strong' className='mt-5 w-full' onClick={() => setOpenLimits(false)}>
            Done
          </Button>
        </Sheet>
      )}
    </div>
  );
}
