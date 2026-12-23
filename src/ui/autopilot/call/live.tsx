import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, ChevronDown, EarOff, Ear, Hand, PhoneOff } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { useMetrics } from '@/os/shell/metrics';
import { StatusIcons } from '@/os/shell/status-icons';
import { clockTime, useMinute } from '@/os/shell/time';
import { Overlay } from '@/os/surface';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { playerName } from '@/world/player';
import { liveCall, onTheLine } from '@/world/autopilot/calls';
import { FILL, FOCUS, INK, QUIET, RED } from '../tone';
import { lasts } from './strip';
import type { LiveCall, LiveLine } from '@/world/autopilot/calls';

const STEP: Record<LiveCall['step'], string> = {
  ringing: 'Rings',
  dialing: 'Calling',
  menu: 'In their phone menu',
  queue: 'Waiting for somebody to pick up',
  voicemail: 'Leaving a message',
  talking: 'Talking',
  ended: 'Hung up'
};

/** One side of the talk. What has not been heard yet is only hinted at. */
function Bubble({ line, call }: { line: LiveLine; call: LiveCall }): React.JSX.Element {
  if (line.by === 'note')
    return <li className={cn('px-4 py-1 text-center text-[14px] leading-5', QUIET)}>{line.text}</li>;
  const ours = line.by === 'bot' || line.by === 'me';
  const heard = call.speaking?.id === line.id ? call.speaking.heard : line.text.length;
  const who = {
    bot: call.bot,
    me: 'You',
    them: call.as?.split(',')[0] ?? call.who.replace(/^Maybe: /, ''),
    line: 'Recording'
  }[line.by];
  return (
    <li className={cn('flex flex-col', ours ? 'items-end' : 'items-start')}>
      <span className={cn('flex items-center gap-1.5 px-1 pb-1 text-[13px] leading-4', QUIET)}>
        {who}
        {!ours && call.simulated && <SimMark provenance='simulated' />}
      </span>
      <p
        className={cn(
          'max-w-[86%] rounded-[20px] px-4 py-2.5 text-[16px] leading-[22px] [overflow-wrap:anywhere]',
          ours ? 'rounded-tr-[6px] bg-[#c8efcf] text-[#0a2912] dark:bg-[#1c4a2a] dark:text-[#dff7e3]' : FILL,
          !ours && 'rounded-tl-[6px]'
        )}
      >
        {line.text.slice(0, heard)}
        <span className='opacity-40'>{line.text.slice(heard)}</span>
      </p>
    </li>
  );
}

function Whisper({ bot }: { bot: string }): React.JSX.Element {
  const [text, setText] = useState('');
  const { whispers } = liveCall.use((s) => ({ whispers: s.whispers }));
  const last = whispers.at(-1);
  return (
    <div className='px-4'>
      <p aria-live='polite' className={cn('min-h-5 px-1 pb-1.5 text-[13.5px] leading-5', QUIET)}>
        {last ? (
          <>
            {last.used
              ? `${bot} has done that: `
              : last.late
                ? 'The call ended before that: '
                : `${bot} works on that: `}
            <span className='font-medium'>{last.text}</span>
          </>
        ) : (
          `Only ${bot} sees what you write here. It holds for the whole call.`
        )}
      </p>
      <form
        className='flex items-end gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          onTheLine()?.whisper(text);
          setText('');
        }}
      >
        <input
          value={text}
          maxLength={200}
          enterKeyHint='send'
          autoComplete='off'
          aria-label={`Tell ${bot} what to say`}
          placeholder='Ask for 20% less'
          onChange={(event) => setText(event.target.value)}
          className={cn(
            'h-12 min-w-0 flex-1 rounded-full px-5 text-[16px] outline-none placeholder:text-[#6b7280] focus-visible:ring-2 focus-visible:ring-[#146c2e] dark:placeholder:text-[#9aa1ad]',
            FILL
          )}
        />
        <button
          type='submit'
          aria-label='Whisper it'
          disabled={!text.trim()}
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-full bg-[#146c2e] text-white disabled:opacity-40',
            FOCUS
          )}
        >
          <ArrowUp size={21} aria-hidden />
        </button>
      </form>
    </div>
  );
}

const Round = ({ className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'flex min-h-14 min-w-0 items-center justify-center gap-2 rounded-full px-4 text-[15.5px] leading-5 font-semibold transition-transform outline-none focus-visible:ring-2 focus-visible:ring-[#146c2e] focus-visible:ring-offset-2 active:scale-[.98] dark:focus-visible:ring-offset-[#0f1115]',
      className
    )}
  />
);

/** The clock of the phone: this lies over it. */
function StatusLine(): React.JSX.Element {
  const { statusBar, handheld, view } = useMetrics();
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 flex items-end text-[14px] leading-none font-medium [--status-inverse:#fff] dark:[--status-inverse:#111]',
        view === 'wide' ? 'px-6' : handheld ? 'px-4' : 'px-7'
      )}
      style={{ height: statusBar }}
    >
      <span
        className={cn(
          'flex w-full items-center justify-between',
          view === 'wide' ? 'h-8' : 'h-[30px]',
          !handheld && view === 'phone' && 'mb-2'
        )}
      >
        {clockTime(useMinute())}
        <StatusIcons />
      </span>
    </div>
  );
}

/** The call as it goes on: who, why, every sentence of both sides, and the ways to step in. */
export function LiveCallScreen({ close }: { close: () => void }): React.JSX.Element | null {
  const { call } = liveCall.use((s) => ({ call: s.call }));
  const { statusBar, navBar } = useMetrics();
  const now = useNow(SECOND);
  const end = useRef<HTMLDivElement>(null);
  const written = call?.lines.reduce((sum, { text }) => sum + text.length, 0) ?? 0;
  const gone = !call;
  // The player has the call now, or it is long over.
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [written, call?.thinking, call?.step]);
  if (!call) return null;
  const over = call.step === 'ended';
  const first = playerName().split(' ')[0];
  return (
    <Overlay>
      <section
        data-live-call
        role='dialog'
        tabIndex={-1}
        ref={(node) => {
          if (node && !node.contains(document.activeElement)) node.focus();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close();
        }}
        aria-label={`${call.bot} is on the phone with ${call.who}`}
        style={{ paddingTop: statusBar, paddingBottom: `calc(${navBar} + 12px)` }}
        className={cn(
          '@container absolute inset-0 flex flex-col overflow-hidden bg-white font-google outline-none dark:bg-[#0f1115]',
          INK
        )}
      >
        <StatusLine />
        <header className='mx-auto w-full max-w-[640px] shrink-0 px-4 pb-3'>
          <div className='flex h-14 items-center gap-1'>
            <button
              type='button'
              aria-label='Put the call away'
              onClick={close}
              className={cn('-ml-2 grid size-12 place-items-center rounded-full', FOCUS)}
            >
              <ChevronDown size={24} aria-hidden />
            </button>
            <p className={cn('min-w-0 flex-1 truncate text-[15px]', QUIET)}>
              {over ? `${call.bot} was on the phone` : `${call.bot} is on the phone for you`}
            </p>
            <span className='text-[17px] font-medium tabular-nums'>
              {call.connectedAt ? lasts(call.connectedAt, call.endedAt ?? now) : ''}
            </span>
          </div>
          <div className='flex items-center gap-3.5'>
            <Avatar name={call.who.replace(/^Maybe: /, '')} src={call.avatarUrl} size={52} />
            <div className='min-w-0 flex-1'>
              <h1 className='flex items-center gap-2 text-[22px] leading-7 font-semibold tracking-[-0.02em]'>
                <span className='truncate'>{call.who}</span>
                {call.simulated && <SimMark provenance='simulated' />}
              </h1>
              <p className={cn('truncate text-[14.5px] leading-5', QUIET)}>
                {call.as ??
                  (call.spam ? 'Suspected spam' : call.known ? STEP[call.step] : 'A number you do not know')}
              </p>
            </div>
          </div>
          {(call.about ?? call.goal) && (
            <p className='pt-3 text-[15.5px] leading-[21px] [overflow-wrap:anywhere]'>
              {call.goal ?? call.about}
            </p>
          )}
        </header>
        {call.waiting && !over && (
          <div className='mx-auto flex w-full max-w-[640px] items-center gap-3 bg-[#d7e3ff] px-5 py-2.5 text-[#0b1c3d] dark:bg-[#1d2f55] dark:text-[#dbe6ff]'>
            <p className='min-w-0 flex-1 text-[15px] leading-5'>
              <span className='font-semibold'>{call.waiting.who}</span> is waiting
              {call.waiting.about && `: ${call.waiting.about}`}
            </p>
            <button
              type='button'
              onClick={() => onTheLine()?.answerOther()}
              className='min-h-11 rounded-full bg-[#0b57d0] px-5 text-[15px] font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-current'
            >
              Take it
            </button>
          </div>
        )}
        <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-black/8 dark:border-white/10'>
          <ol
            aria-label='What is being said'
            className='mx-auto flex min-h-full w-full max-w-[640px] flex-col justify-end gap-3 px-4 py-4'
          >
            {call.lines.map((line) => (
              <Bubble key={line.id} line={line} call={call} />
            ))}
            {!over && !call.speaking && (
              <li className={cn('px-1 text-[14px] leading-5', QUIET, call.thinking === 'bot' && 'self-end')}>
                {call.thinking === 'bot'
                  ? `${call.bot} is thinking`
                  : call.step === 'talking'
                    ? ''
                    : `${STEP[call.step]}\u2026`}
              </li>
            )}
            {over && (
              <li className={cn('py-1 text-center text-[14px]', QUIET)}>
                {call.bot} writes down what came of it. You find it in its log and in your calls.
              </li>
            )}
          </ol>
          <div ref={end} />
        </div>
        <footer className='mx-auto w-full max-w-[640px] shrink-0 pt-3'>
          {over ? (
            <div className='px-4'>
              <Round className={cn('w-full', FILL)} onClick={close}>
                Close
              </Round>
            </div>
          ) : (
            <>
              <Whisper bot={call.bot} />
              <div className='grid grid-cols-2 gap-2 px-4 pt-3'>
                <Round
                  aria-pressed={call.audible}
                  onClick={() => onTheLine()?.listen(!call.audible)}
                  className={
                    call.audible ? 'bg-[#c8efcf] text-[#0a2912] dark:bg-[#1c4a2a] dark:text-[#dff7e3]' : FILL
                  }
                >
                  {call.audible ? <EarOff size={20} aria-hidden /> : <Ear size={20} aria-hidden />}
                  {call.audible ? 'Sound off' : 'Listen'}
                </Round>
                <Round className={RED} onClick={() => onTheLine()?.hangUp()}>
                  <PhoneOff size={20} aria-hidden /> Hang up
                </Round>
                <Round
                  className='col-span-2 bg-[#146c2e] text-white'
                  aria-label={`Take over: ${call.bot} tells them that ${first} is on the line now`}
                  onClick={() => onTheLine()?.takeOver()}
                >
                  <Hand size={20} aria-hidden /> Take over
                </Round>
              </div>
            </>
          )}
        </footer>
      </section>
    </Overlay>
  );
}
