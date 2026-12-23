import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { useMetrics } from '@/os/shell/metrics';
import { StatusIcons } from '@/os/shell/status-icons';
import { clockTime, useMinute } from '@/os/shell/time';
import { Overlay } from '@/os/surface';
import { SimulatedEmergency } from '@/ui/real-help';
import { SimMark } from '@/ui/sim-mark';
import { useMediaUrl } from '@/ui/media';
import { liveCall } from '@/world/autopilot/calls';
import {
  canListen,
  cutIn,
  earState,
  heardOf,
  LANGUAGES,
  mouthState,
  retryEar,
  speechService,
  spokenLanguage,
  unlockVoices,
  voiceSettings
} from '@/world/voice';
import {
  cardHue,
  decline,
  hangUp,
  pickUp,
  pressKey,
  say,
  screenCall,
  setHeld,
  setHoldMusic,
  setMuted,
  setSpeaker,
  setTyping,
  silenceRinger,
  takeWaiting,
  typing
} from '../../engine/calls/calls';
import { talkTime } from '../../engine/calls/machine';
import { callNow, calls } from '../../engine/calls/state';
import { shownAt } from '../../engine/directory';
import { prettyNumber } from '../../engine/numbers';
import { Face, Icon, IconBtn, More, TAP } from '../kit';
import { Keys } from './dial-pad';
import type { Call } from '../../engine/calls/machine';
import type { IconName } from '../kit';

export const callTime = (ms: number): string => {
  const all = Math.floor(ms / 1000);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${all >= 3600 ? `${Math.floor(all / 3600)}:` : ''}${two(Math.floor(all / 60) % 60)}:${two(all % 60)}`;
};

const ENDED: Record<NonNullable<Call['end']>, string> = {
  hung_up: 'Call ended',
  remote: 'Call ended',
  cancelled: 'Call ended',
  declined: 'Call ended',
  missed: 'Missed call',
  no_answer: 'No answer',
  busy: 'Line busy',
  failed: 'Call failed'
};

/** The call over everything else on the phone. Closes itself when there is no call to show. */
export default function CallScreen({ close }: { close: () => void }): React.JSX.Element | null {
  const { call, minimized } = callNow.use();
  const gone = !call || minimized;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  if (!call) return null;
  return (
    <Overlay>
      <div
        role='dialog'
        aria-label='Call'
        tabIndex={-1}
        ref={(node) => {
          if (node && !node.contains(document.activeElement)) node.focus();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          if (call.phase !== 'incoming') close();
        }}
        className='dark @container absolute inset-0 overflow-hidden bg-[#111111] font-google text-white outline-none [color-scheme:dark]'
      >
        <StatusLine />
        {call.phase === 'incoming' ? <Incoming call={call} /> : <Running call={call} onMinimize={close} />}
      </div>
    </Overlay>
  );
}

/** Calls lie over everything, the phone's own status bar included. */
function StatusLine(): React.JSX.Element {
  const { statusBar, handheld, view } = useMetrics();
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 z-10 flex items-end text-[14px] leading-none font-medium text-white [--status-inverse:#111]',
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
        <span className='flex items-center gap-2'>
          {clockTime(useMinute())}
          <Icon name='call_fill' size={13} />
        </span>
        <StatusIcons />
      </span>
    </div>
  );
}

/* ---------------------------------------------------- incoming ---------------------------------------------------- */

function Incoming({ call }: { call: Call }): React.JSX.Element {
  const shown = shownAt(call.number);
  const picture = useMediaUrl(shown.business ? undefined : shown.avatarUrl);
  const { thinking } = callNow.use((s) => ({ thinking: s.thinking }));
  const { why } = liveCall.use((s) => ({ why: s.why }));
  const [texting, setTexting] = useState(false);
  const [quiet, setQuiet] = useState(false);
  // Most accounts have a picture of a few hundred pixels: sharp as a face, mush over a whole screen.
  const [small, setSmall] = useState(false);
  const screening = call.stage === 'screening';
  const hue = call.spam ? 4 : cardHue(call.party);
  // Only a line that belongs to a real company can be checked. A name somebody gives for themselves cannot.
  const verified = shown.business && shown.simulated && !call.party.startsWith('emergency:');
  return (
    <div
      className='flex h-full flex-col'
      style={{
        background: `radial-gradient(120% 80% at 20% 0%, hsl(${hue} 45% 34%), transparent 70%), radial-gradient(100% 70% at 100% 100%, hsl(${(hue + 50) % 360} 42% 28%), transparent 70%), hsl(${hue} 30% 14%)`
      }}
    >
      {picture && !screening && !small && (
        <>
          <img
            src={picture}
            alt=''
            draggable={false}
            onLoad={({ currentTarget }) => setSmall(currentTarget.naturalWidth < 640)}
            className='absolute inset-0 size-full scale-105 object-cover'
          />
          <div className='absolute inset-0 bg-linear-to-b from-black/55 via-black/5 to-black/45' />
        </>
      )}
      <div className={cn('relative px-6 text-center', screening ? 'pt-14' : 'pt-[12cqh]')}>
        {(verified || (picture && small)) && !screening && (
          <span className={cn('mx-auto mb-4 grid w-fit rounded-full', verified && 'bg-white p-1')}>
            <Face
              name={shown.name}
              src={shown.avatarUrl}
              size={verified ? 84 : 112}
              business={shown.business}
            />
          </span>
        )}
        {call.spam ? (
          <p className='mx-auto flex w-fit items-center gap-1.5 rounded-full bg-[#F9DEDC] px-3 py-1 text-sm font-medium text-[#8C1D18]'>
            <Icon name='error_fill' size={18} /> Suspected spam
          </p>
        ) : (
          <p className='text-sm text-white/85'>{screening ? 'Screening call from' : 'Call from'}</p>
        )}
        <h1
          className={cn(
            'mt-2 font-bold tracking-tight break-words [font-stretch:125%]',
            screening
              ? 'text-3xl'
              : shown.name.length > 18
                ? 'text-[32px] leading-10 text-balance'
                : 'text-[44px] leading-13'
          )}
          style={{ color: `hsl(${(hue + 330) % 360} 85% 84%)` }}
        >
          {shown.name}
        </h1>
        {verified && call.subject && (
          <p className='mx-auto mt-2 max-w-[22rem] text-xl leading-7 text-balance'>{call.subject}</p>
        )}
        <p className='mt-2 flex flex-wrap items-center justify-center gap-x-2 text-lg'>
          {verified && (
            <span className='flex items-center gap-1 text-[#A8C7FA]'>
              <Icon name='check_circle_fill' size={18} /> Verified
            </span>
          )}
          {shown.known
            ? `${shown.business ? (verified ? '' : 'Business • ') : 'Mobile • '}${prettyNumber(call.number)}`
            : 'Unknown caller'}
          {shown.simulated && <SimMark provenance='simulated' />}
        </p>
        {why && !screening && (
          <p className='mx-auto mt-3 max-w-[22rem] text-sm leading-5 text-white/85'>{why}.</p>
        )}
        {call.party.startsWith('emergency:') && <SimulatedEmergency dark about={call.id} className='mt-4' />}
      </div>
      {screening ? (
        <div className='mx-auto mt-6 min-h-0 w-full max-w-[34rem] flex-1 space-y-3 overflow-y-auto px-5'>
          {call.lines.map((line) => (
            <div key={line.id} className='rounded-2xl bg-white/95 p-4 text-[#1F1F1F]'>
              <p className='text-xs font-medium text-[#0B57D0]'>
                {line.from === 'screen' ? 'Said to the caller' : 'Caller replied'}
              </p>
              <p className='mt-1.5 text-base leading-6'>{line.text}</p>
            </div>
          ))}
          {thinking && (
            <p className='animate-pulse text-center text-sm text-white/80'>Waiting for the caller…</p>
          )}
        </div>
      ) : (
        <div className='flex-1' />
      )}
      <div className='relative mx-auto w-full max-w-[26rem] px-5 pb-12'>
        <div className='mb-6 flex flex-wrap justify-center gap-2'>
          {screening ? (
            <>
              {['Tell me more', 'Is it urgent?'].map((text) => (
                <Pill
                  key={text}
                  icon='record_voice_over'
                  disabled={thinking}
                  onClick={() =>
                    void screenCall(
                      text === 'Tell me more'
                        ? 'Could you tell me more about why you are calling?'
                        : 'Is it urgent?'
                    )
                  }
                >
                  {text}
                </Pill>
              ))}
            </>
          ) : (
            <>
              <Pill icon='record_voice_over' onClick={() => void screenCall()}>
                Screen call
              </Pill>
              <Pill icon='chat_bubble' onClick={() => setTexting(true)}>
                Message
              </Pill>
              <Pill
                icon='notifications_off'
                disabled={quiet}
                onClick={() => {
                  silenceRinger();
                  setQuiet(true);
                }}
              >
                {quiet ? 'Silenced' : 'Silence'}
              </Pill>
            </>
          )}
        </div>
        <Slider onAnswer={pickUp} onDecline={() => decline()} />
      </div>
      {texting && <QuickReplies onClose={() => setTexting(false)} />}
    </div>
  );
}

function Pill({
  icon,
  onClick,
  disabled,
  children
}: {
  icon: IconName;
  onClick: () => void;
  disabled?: boolean;
  children: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-12 items-center gap-2 rounded-full bg-[#FEF8F3] px-4 text-[15px] font-medium text-[#1F1F1F]',
        TAP
      )}
    >
      <Icon name={icon} size={20} />
      {children}
    </button>
  );
}

/** Slide the handset to one side; tapping a word does the same. */
function Slider({ onAnswer, onDecline }: { onAnswer: () => void; onDecline: () => void }): React.JSX.Element {
  const [x, setX] = useState(0);
  const start = useRef<number | null>(null);
  const REACH = 112;
  const drop = (): void => {
    start.current = null;
    if (x > REACH * 0.7) onAnswer();
    else if (x < -REACH * 0.7) onDecline();
    setX(0);
  };
  const lean = x / REACH;
  return (
    <div className='relative flex h-24 items-center justify-between overflow-hidden rounded-full bg-[#F1ECE7]/92 px-3 text-[17px] font-medium text-[#1F1F1F] select-none'>
      <button
        type='button'
        onClick={onDecline}
        className='h-full w-[7.5rem] rounded-full outline-none focus-visible:bg-black/8'
        style={{ opacity: 1 - Math.max(0, lean) }}
      >
        Decline
      </button>
      <button
        type='button'
        onClick={onAnswer}
        className='h-full w-[7.5rem] rounded-full outline-none focus-visible:bg-black/8'
        style={{ opacity: 1 + Math.min(0, lean) }}
      >
        Answer
      </button>
      <span
        aria-hidden
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = event.clientX;
        }}
        onPointerMove={(event) => {
          if (start.current !== null) setX(Math.max(-REACH, Math.min(REACH, event.clientX - start.current)));
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
        className={cn(
          'absolute top-4 left-1/2 grid h-16 w-[88px] cursor-grab touch-none place-items-center rounded-full bg-[#FFFBF7] active:cursor-grabbing',
          !x && 'transition-transform duration-200'
        )}
        style={{
          transform: `translateX(calc(-50% + ${x}px))`,
          color: x < -20 ? '#B3261E' : '#188038'
        }}
      >
        <Icon name='call_fill' size={32} style={{ rotate: `${Math.max(0, -lean) * 135}deg` }} />
      </span>
    </div>
  );
}

const REPLIES = [
  "Can't talk now. What's up?",
  "I'll call you right back.",
  "I'll call you later.",
  "Can't talk now. Call me later?"
];
function QuickReplies({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [own, setOwn] = useState<string | null>(null);
  return (
    <div className='absolute inset-0 flex items-end justify-center bg-black/50' onClick={onClose}>
      <div
        role='dialog'
        aria-label='Reply with a message'
        onClick={(event) => event.stopPropagation()}
        className='w-full max-w-[34rem] rounded-t-[28px] bg-[#221A1F] px-2 pt-5 pb-8'
      >
        <h2 className='px-5 pb-2 text-sm text-white/70'>Decline and send a message</h2>
        {own === null ? (
          <>
            {REPLIES.map((text) => (
              <button
                key={text}
                type='button'
                onClick={() => decline(text)}
                className={cn('block h-13 w-full rounded-2xl px-5 text-left', TAP)}
              >
                {text}
              </button>
            ))}
            <button
              type='button'
              onClick={() => setOwn('')}
              className={cn('block h-13 w-full rounded-2xl px-5 text-left text-[#FFB0D0]', TAP)}
            >
              Write your own…
            </button>
          </>
        ) : (
          <form
            className='flex gap-2 px-3 pt-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (own.trim()) decline(own.trim());
            }}
          >
            <input
              autoFocus
              value={own}
              onChange={(event) => setOwn(event.target.value)}
              aria-label='Your message'
              placeholder='Your message'
              className='h-14 min-w-0 flex-1 rounded-full bg-white/10 px-5 outline-none placeholder:text-white/60'
            />
            <button
              type='submit'
              aria-label='Send'
              disabled={!own.trim()}
              className={cn('grid size-14 place-items-center rounded-full bg-[#FFD8E8] text-[#3E001D]', TAP)}
            >
              <Icon name='send' />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------- running ---------------------------------------------------- */

function status(call: Call, now: number): string {
  if (call.phase === 'ended')
    return call.connectedAt !== undefined && call.end !== 'failed'
      ? `Call ended • ${callTime(talkTime(call, now))}`
      : ENDED[call.end ?? 'remote'];
  if (call.phase === 'dialing') return 'Calling…';
  if (call.phase === 'ringing') return 'Ringing…';
  if (call.heldAt) return `On hold • ${callTime(now - call.heldAt)}`;
  if (call.stage === 'queue') return `Waiting for a representative • ${callTime(talkTime(call, now))}`;
  if (call.stage === 'voicemail') return `Voicemail • ${callTime(talkTime(call, now))}`;
  return callTime(talkTime(call, now));
}

function Running({ call, onMinimize }: { call: Call; onMinimize: () => void }): React.JSX.Element {
  const { speaking, thinking, typing: writing, waiting } = callNow.use();
  const { speaker, holdMusic } = calls.use();
  const { captions, interrupt, microphone } = voiceSettings.use();
  const { words, status: ear } = earState.use();
  const { statusBar } = useMetrics();
  const now = useNow(SECOND / 2);
  const shown = shownAt(call.number);
  const [keypad, setKeypad] = useState(false);
  const [languages, setLanguages] = useState(false);
  const live = call.phase === 'connected';
  const spoken = call.lines.filter(({ from }) => from !== 'screen' || call.lines.length < 4);
  // Without them only what the phone itself has to say is on the screen.
  const lines = captions ? spoken : spoken.filter(({ from }) => from === 'note');
  const small = keypad || (captions && spoken.length > 0);
  const talking = live && ['person', 'menu', 'voicemail'].includes(call.stage ?? '');
  const box = useRef<HTMLDivElement>(null);
  const heard = speaking?.heard;
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [lines.length, thinking, keypad, words, heard]);

  const buttons: [IconName, string, boolean, () => void][] = [
    ['dialpad', 'Keypad', keypad, () => setKeypad(!keypad)],
    [call.muted ? 'mic_off_fill' : 'mic_off', 'Mute', call.muted, () => setMuted(!call.muted)],
    [speaker ? 'volume_up_fill' : 'volume_up', 'Speaker', speaker, () => setSpeaker(!speaker)]
  ];
  const pickLanguage = (language: string): void => {
    setLanguages(false);
    voiceSettings.set((s) => void (s.language = language));
    if (microphone && ear === 'on') retryEar();
  };

  return (
    <div className='flex h-full flex-col'>
      <header
        className='flex shrink-0 items-center justify-between px-1'
        style={{ paddingTop: `calc(${statusBar} + 2px)` }}
      >
        <IconBtn
          icon='collapse_content'
          label='Go on in the background'
          onClick={onMinimize}
          className='text-white/80'
        />
        <IconBtn
          icon='closed_caption'
          label={captions ? 'Hide captions' : 'Show captions'}
          onClick={() => voiceSettings.set((s) => void (s.captions = !s.captions))}
          className={captions ? 'text-[#FFB0D8]' : 'text-white/60'}
        />
      </header>
      {waiting && <SecondCall number={waiting.number} subject={waiting.input.subject} />}
      <div
        className={cn(
          'flex shrink-0 flex-col items-center px-6 text-center transition-[padding] duration-300',
          small ? 'pt-0' : 'pt-[6cqh]'
        )}
      >
        <span className='relative'>
          {speaking && (
            <span
              aria-hidden
              className='absolute -inset-2 animate-pulse rounded-full border-2 border-[#FFB0D8]/70'
            />
          )}
          <Face
            name={shown.name}
            src={shown.avatarUrl}
            size={small ? 64 : 98}
            unknown={!shown.known}
            business={shown.business}
          />
        </span>
        <h1
          className={cn(
            'mt-3 flex max-w-full items-center gap-2 leading-10',
            small ? 'text-2xl' : 'text-[32px]'
          )}
        >
          <span className='truncate'>{shown.name}</span>
          {shown.simulated && <SimMark provenance='simulated' />}
        </h1>
        {call.as && live && (
          <p className='mt-1 max-w-full truncate text-sm text-white/75'>
            {call.as.name}, {call.as.role}
          </p>
        )}
        <p role='status' className='mt-1 text-base tabular-nums text-white/90'>
          {status(call, now)}
        </p>
        {call.party.startsWith('emergency:') && (
          <SimulatedEmergency dark about={call.id} className='mt-3 w-full' />
        )}
      </div>

      <div
        ref={box}
        aria-live='polite'
        className='mx-auto min-h-0 w-full max-w-[40rem] flex-1 overflow-y-auto px-4 pt-5 pb-3'
      >
        <div className='flex min-h-full flex-col justify-end gap-2'>
          {lines.map((line) => {
            if (line.from === 'note')
              return (
                <p
                  key={line.id}
                  className='mx-auto my-2 max-w-80 text-center text-sm leading-5 text-[#FFB4AB]'
                >
                  {line.text}
                </p>
              );
            // It appears as it is heard. A line of which nothing has been heard is still on its way.
            const text = speaking?.id === line.id ? heardOf(line.text, speaking.heard) : line.text;
            return (
              text && (
                <p
                  key={line.id}
                  className={cn(
                    'max-w-[84%] rounded-[20px] px-4 py-2.5 text-[17px] leading-6',
                    line.from === 'player'
                      ? 'self-end rounded-br-md bg-[#FFD8E8] text-[#3E001D]'
                      : line.from === 'line'
                        ? 'self-start rounded-bl-md bg-transparent px-1 text-white/70 italic'
                        : 'self-start rounded-bl-md bg-[#2D2429] text-white'
                  )}
                >
                  {text}
                </p>
              )
            );
          })}
          {captions && words && (
            <p className='max-w-[84%] self-end rounded-[20px] rounded-br-md bg-[#FFD8E8]/25 px-4 py-2.5 text-[17px] leading-6 text-[#FFD8E8]'>
              {words}
            </p>
          )}
          {captions && thinking && live && !words && (
            <span
              aria-label='The other side is about to speak'
              className='flex h-9 items-center gap-1 self-start rounded-[20px] bg-[#2D2429] px-4'
            >
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className='size-1.5 animate-pulse rounded-full bg-[#FFB0D0]'
                  style={{ animationDelay: `${i * 0.2}s` }}
                />
              ))}
            </span>
          )}
        </div>
      </div>

      <div className='shrink-0 rounded-t-[28px] bg-[#221A1F] px-4 pt-4 pb-8'>
        <div className='mx-auto max-w-[30rem]'>
          {!keypad &&
            (talking && writing ? (
              <Write call={call} />
            ) : (
              call.phase !== 'ended' &&
              call.stage !== 'queue' &&
              call.stage !== 'announcement' && (
                <Talk call={call} talking={talking} onWrite={() => setTyping(true)} />
              )
            ))}
          {keypad && (
            <div className='pb-4'>
              <p
                aria-label='Keys pressed'
                className='h-10 truncate text-center text-2xl tracking-widest tabular-nums'
              >
                {call.digits}
              </p>
              <Keys onKey={pressKey} dark />
            </div>
          )}
          {call.stage === 'queue' && live && (
            <button
              type='button'
              aria-pressed={holdMusic}
              onClick={() => setHoldMusic(!holdMusic)}
              className={cn(
                'mx-auto mb-5 flex h-10 items-center gap-2 rounded-full px-4 text-sm',
                holdMusic ? 'bg-[#FFD8E8] text-[#3E001D]' : 'bg-white/10',
                TAP
              )}
            >
              <Icon name='music_note' size={18} />
              {holdMusic ? 'Hold music on' : 'Play hold music'}
            </button>
          )}
          <div className='grid grid-cols-4 gap-1'>
            {buttons.map(([icon, label, on, run]) => (
              <Round
                key={label}
                icon={icon}
                label={label}
                on={on}
                onClick={run}
                disabled={!live && label !== 'Speaker'}
              />
            ))}
            <More
              dark
              align='end'
              trigger={<Round icon='more_vert' label='More' />}
              items={[
                {
                  label: call.heldAt ? 'Resume call' : 'Hold call',
                  icon: <Icon name={call.heldAt ? 'play_arrow' : 'pause'} />,
                  disabled: !live || call.stage === 'queue',
                  onSelect: () => setHeld(!call.heldAt)
                },
                {
                  label: 'Hold music',
                  icon: <Icon name='music_note' />,
                  checked: holdMusic,
                  onSelect: () => setHoldMusic(!holdMusic)
                },
                canListen() && {
                  label: 'Your language',
                  icon: <Icon name='language' />,
                  onSelect: () => setLanguages(true)
                },
                canListen() && {
                  label: 'Talk over them (headphones)',
                  icon: <Icon name='hearing' />,
                  checked: interrupt === 'on',
                  onSelect: () =>
                    voiceSettings.set((s) => void (s.interrupt = interrupt === 'on' ? 'auto' : 'on'))
                },
                {
                  label: 'Send a message',
                  icon: <Icon name='chat' />,
                  onSelect: () => {
                    onMinimize();
                    openApp('messages', `/thread/${encodeURIComponent(call.number)}`);
                  }
                },
                !!shown.contactId && {
                  label: 'Contact info',
                  icon: <Icon name='person' />,
                  onSelect: () => {
                    onMinimize();
                    openApp('contacts', `/person/${shown.contactId}`);
                  }
                }
              ]}
            />
          </div>
          <button
            type='button'
            aria-label='End call'
            onClick={hangUp}
            disabled={call.phase === 'ended'}
            className={cn(
              'mx-auto mt-6 grid size-[70px] place-items-center rounded-full bg-[#FF5449] text-[#1A0000]',
              TAP
            )}
          >
            <Icon name='call_end_fill' size={34} />
          </button>
        </div>
      </div>
      {languages && <Languages onPick={pickLanguage} onClose={() => setLanguages(false)} />}
    </div>
  );
}

/** Somebody else rings in the middle of a call. */
function SecondCall({ number, subject }: { number: string; subject?: string }): React.JSX.Element {
  const shown = shownAt(number);
  return (
    <section
      role='alert'
      className='mx-auto mt-1 mb-3 flex w-[calc(100%-2rem)] max-w-[34rem] shrink-0 flex-wrap items-center gap-3 rounded-[24px] bg-[#322329] p-3'
    >
      <Face
        name={shown.name}
        src={shown.avatarUrl}
        size={44}
        unknown={!shown.known}
        business={shown.business}
      />
      <span className='min-w-0 flex-1 basis-32'>
        <span className='block truncate font-medium'>{shown.name}</span>
        <span className='block truncate text-sm text-white/75'>
          {shown.business && subject ? subject : 'is calling you too'}
        </span>
      </span>
      <span className='flex gap-2'>
        <button
          type='button'
          onClick={() => takeWaiting('decline')}
          className={cn('h-11 rounded-full bg-white/12 px-4 text-sm font-medium', TAP)}
        >
          Decline
        </button>
        <button
          type='button'
          onClick={() => takeWaiting('take')}
          className={cn('h-11 rounded-full bg-[#B5F2C0] px-4 text-sm font-medium text-[#04210F]', TAP)}
        >
          End &amp; answer
        </button>
      </span>
    </section>
  );
}

/** Inside the call, because the call lies over every other dialog of the phone. */
function Languages({
  onPick,
  onClose
}: {
  onPick: (language: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const mine = spokenLanguage();
  return (
    <div
      className='absolute inset-0 z-20 flex items-end justify-center bg-black/50'
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        role='dialog'
        aria-label='What do you speak?'
        onClick={(event) => event.stopPropagation()}
        className='flex max-h-[80%] w-full max-w-[34rem] flex-col rounded-t-[28px] bg-[#221A1F] pt-6 pb-8'
      >
        <h2 className='px-7 text-2xl'>What do you speak?</h2>
        <p className='px-7 pt-1 pb-3 text-sm leading-5 text-white/70'>
          Not everybody you call speaks it, too.
        </p>
        <div role='radiogroup' className='min-h-0 overflow-y-auto px-2'>
          {LANGUAGES.map(([value, label]) => (
            <button
              key={value}
              type='button'
              role='radio'
              autoFocus={value === mine}
              aria-checked={value === mine}
              onClick={() => onPick(value)}
              className={cn('flex min-h-12 w-full items-center gap-4 rounded-2xl px-5 text-left', TAP)}
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-5 place-items-center rounded-full border-2',
                  value === mine ? 'border-[#FFB0D8]' : 'border-white/50'
                )}
              >
                {value === mine && <span className='size-2.5 rounded-full bg-[#FFB0D8]' />}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Round({
  icon,
  label,
  on,
  onClick,
  disabled
}: {
  icon: IconName;
  label: string;
  on?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={onClick}
      disabled={disabled}
      className='group flex w-full flex-col items-center gap-2.5 text-sm outline-none disabled:opacity-40'
    >
      <span
        className={cn(
          'grid size-12 place-items-center rounded-full transition-colors group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-white',
          on ? 'bg-[#FFD8F0] text-[#2B1220]' : 'bg-[#432E3A] text-[#FFB0D8]'
        )}
      >
        <Icon name={icon} />
      </span>
      {label}
    </button>
  );
}

const ROUND = 'grid size-13 shrink-0 place-items-center rounded-full';

/** The player just talks. This says whether they can be heard, and what to do when not. */
function Talk({
  call,
  talking,
  onWrite
}: {
  call: Call;
  talking: boolean;
  onWrite: () => void;
}): React.JSX.Element {
  const { status: ear, words } = earState.use();
  const { captions, told, microphone } = voiceSettings.use();
  const { blocked } = mouthState.use();
  // Read once, on the first call.
  const [explain] = useState(!told);
  useEffect(() => {
    if (talking) voiceSettings.set((s) => void (s.told = true));
  }, [talking]);

  const where = `${speechService()} turns your voice into text, and the text goes to Claude.`;
  let line: string;
  let onTap: (() => void) | undefined;
  let icon: IconName = 'mic_fill';
  if (blocked) [line, icon, onTap] = ['Tap to turn the sound on', 'volume_up', unlockVoices];
  else if (call.heldAt) [line, icon] = ['The call is on hold', 'pause'];
  else if (call.muted) [line, icon, onTap] = ['You are muted', 'mic_off_fill', () => setMuted(false)];
  else if (ear === 'denied')
    [line, icon, onTap] = [
      'The microphone is blocked. Allow it for this page in your browser, then tap here.',
      'mic_off_fill',
      retryEar
    ];
  else if (ear === 'silent')
    [line, icon, onTap] = ['No microphone found. Tap to try again.', 'mic_off_fill', retryEar];
  else if (ear === 'missing')
    [line, icon, onTap] = [
      'This browser cannot understand speech right now. Tap to type instead.',
      'keyboard',
      onWrite
    ];
  else if (!microphone) [line, onTap] = ['Tap to talk', retryEar];
  else if (ear === 'asking') line = `Allow the microphone, then just talk. ${where}`;
  else if (!talking) line = explain ? `Just talk when they pick up. ${where}` : 'Just talk when they pick up';
  else if (ear === 'waiting') [line, icon, onTap] = ['Tap to interrupt', 'graphic_eq', cutIn];
  else if (ear === 'off')
    [line, icon] = [
      call.stage === 'voicemail' ? 'Talk after the beep' : 'A recording is playing',
      'graphic_eq'
    ];
  else
    line =
      (!captions && words) ||
      (explain && !words && !call.lines.some(({ from }) => from === 'player')
        ? `Listening. ${where}`
        : 'Listening…');
  const open = talking && ear === 'on' && !call.muted && !call.heldAt;

  const inside = (
    <>
      <Icon
        name={icon}
        className={cn(open ? 'text-[#FFB0D8]' : 'text-white/70', open && words && 'animate-pulse')}
      />
      <span
        className={cn(
          'min-w-0 flex-1 text-left',
          line.length > 60 ? 'text-[13px] leading-[17px]' : 'truncate'
        )}
      >
        {line}
      </span>
    </>
  );
  const look =
    'flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-[26px] bg-white/10 px-4 py-2 text-base';
  return (
    <div className='mb-5 flex items-center gap-2'>
      {onTap ? (
        <button type='button' onClick={onTap} className={cn(look, TAP)}>
          {inside}
        </button>
      ) : (
        <p className={look}>{inside}</p>
      )}
      <button
        type='button'
        aria-label='Type instead'
        onClick={onWrite}
        className={cn(ROUND, 'bg-[#432E3A] text-[#FFB0D8]', TAP)}
      >
        <Icon name='keyboard' />
      </button>
    </div>
  );
}

/** The same with the keyboard. */
function Write({ call }: { call: Call }): React.JSX.Element {
  const [text, setText] = useState('');
  const { status: ear } = earState.use();
  const field = useRef<HTMLInputElement>(null);
  const off = call.muted || !!call.heldAt;
  const deaf = !canListen() || ear === 'missing';
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  return (
    <form
      className='mb-5'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || off) return;
        say(text);
        setText('');
      }}
    >
      {deaf && (
        <p className='mb-2 px-2 text-[13px] leading-[17px] text-white/70'>
          This browser cannot understand speech, so type what you want to say. Chrome, Edge and Safari can.
        </p>
      )}
      {!deaf && !off && (
        <p className='mb-2 px-2 text-[13px] leading-[17px] text-white/70'>
          The microphone is off while you type.
        </p>
      )}
      <div className='flex items-center gap-2'>
        <input
          ref={field}
          value={text}
          disabled={off}
          enterKeyHint='send'
          onChange={(event) => {
            setText(event.target.value);
            typing();
          }}
          aria-label='What you say'
          placeholder={
            call.heldAt
              ? 'The call is on hold'
              : call.muted
                ? 'You are muted'
                : call.stage === 'voicemail'
                  ? 'Say your message'
                  : call.stage === 'menu'
                    ? 'Say what you need, or use the keypad'
                    : 'Say something'
          }
          className='h-13 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-base outline-none placeholder:text-white/60 focus:bg-white/14 disabled:opacity-60'
        />
        {text.trim() || deaf ? (
          <button
            type='submit'
            aria-label='Say it'
            disabled={off || !text.trim()}
            className={cn(ROUND, 'bg-[#FFD8E8] text-[#3E001D] disabled:opacity-40', TAP)}
          >
            <Icon name='send' />
          </button>
        ) : (
          <button
            type='button'
            aria-label='Talk'
            onClick={() => {
              unlockVoices();
              setTyping(false);
              if (!voiceSettings.get().microphone || ear !== 'off') retryEar();
            }}
            className={cn(ROUND, 'bg-[#432E3A] text-[#FFB0D8]', TAP)}
          >
            <Icon name='mic' />
          </button>
        )}
      </div>
    </form>
  );
}

/** The green bar that leads back to a call in the background. */
export function CallBar({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const { call, minimized } = callNow.use();
  const now = useNow(SECOND);
  // Autopilot has a line of its own at the top of the phone.
  const strip = liveCall.use((s) => ({ on: !!s.call })).on;
  if (!call || !minimized || call.phase === 'ended' || (call.bot && strip)) return null;
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        'flex h-12 w-full shrink-0 items-center justify-center gap-2 bg-[#188038] text-sm font-medium text-white',
        TAP
      )}
    >
      <Icon name='phone_in_talk' size={18} />
      Return to call • {shownAt(call.number).name} • {callTime(talkTime(call, Math.max(now, clock.now())))}
    </button>
  );
}
