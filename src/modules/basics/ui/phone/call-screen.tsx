import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { Overlay } from '@/os/surface';
import { SimMark } from '@/ui/sim-mark';
import { useMediaUrl } from '@/ui/media';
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
  wordsSoFar
} from '../../engine/calls/calls';
import { talkTime } from '../../engine/calls/machine';
import { canListen, listen } from '../../engine/calls/speech';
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
        {call.phase === 'incoming' ? <Incoming call={call} /> : <Running call={call} onMinimize={close} />}
      </div>
    </Overlay>
  );
}

/* ---------------------------------------------------- incoming ---------------------------------------------------- */

function Incoming({ call }: { call: Call }): React.JSX.Element {
  const shown = shownAt(call.number);
  const picture = useMediaUrl(shown.business ? undefined : shown.avatarUrl);
  const { thinking } = callNow.use((s) => ({ thinking: s.thinking }));
  const [texting, setTexting] = useState(false);
  const screening = call.stage === 'screening';
  const hue = cardHue(call.party);
  return (
    <div
      className='flex h-full flex-col'
      style={{
        background: `radial-gradient(120% 80% at 20% 0%, hsl(${hue} 45% 34%), transparent 70%), radial-gradient(100% 70% at 100% 100%, hsl(${(hue + 50) % 360} 42% 28%), transparent 70%), hsl(${hue} 30% 14%)`
      }}
    >
      {picture && !screening && (
        <>
          <img
            src={picture}
            alt=''
            draggable={false}
            className='absolute inset-0 size-full scale-105 object-cover'
          />
          <div className='absolute inset-0 bg-linear-to-b from-black/55 via-black/5 to-black/45' />
        </>
      )}
      <div className={cn('relative px-6 text-center', screening ? 'pt-14' : 'pt-[12cqh]')}>
        <p className='text-sm text-white/85'>{screening ? 'Screening call from' : 'Call from'}</p>
        <h1
          className={cn(
            'mt-2 font-bold tracking-tight break-words [font-stretch:125%]',
            screening ? 'text-3xl' : 'text-[44px] leading-13'
          )}
          style={{ color: `hsl(${(hue + 330) % 360} 85% 84%)` }}
        >
          {shown.name}
        </h1>
        <p className='mt-2 flex items-center justify-center gap-2 text-lg'>
          {shown.known
            ? `${shown.business ? 'Business' : 'Mobile'} • ${prettyNumber(call.number)}`
            : 'Unknown caller'}
          {shown.simulated && <SimMark provenance='simulated' />}
        </p>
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
  const { speaking, thinking } = callNow.use();
  const { speaker, holdMusic } = calls.use();
  const now = useNow(speaking ? 100 : SECOND / 2);
  const shown = shownAt(call.number);
  const [keypad, setKeypad] = useState(false);
  const live = call.phase === 'connected';
  const spoken = call.lines.filter(({ from }) => from !== 'screen' || call.lines.length < 4);
  const talk = spoken.length > 0;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [spoken.length, thinking, keypad]);

  const buttons: [IconName, string, boolean, () => void][] = [
    ['dialpad', 'Keypad', keypad, () => setKeypad(!keypad)],
    [call.muted ? 'mic_off_fill' : 'mic_off', 'Mute', call.muted, () => setMuted(!call.muted)],
    [speaker ? 'volume_up_fill' : 'volume_up', 'Speaker', speaker, () => setSpeaker(!speaker)]
  ];

  return (
    <div className='flex h-full flex-col'>
      <header className='flex shrink-0 items-center justify-between px-1 pt-9 @min-[44rem]:pt-2'>
        <IconBtn
          icon='collapse_content'
          label='Go on in the background'
          onClick={onMinimize}
          className='text-white/80'
        />
      </header>
      <div
        className={cn(
          'flex shrink-0 flex-col items-center px-6 text-center transition-[padding] duration-300',
          talk || keypad ? 'pt-0' : 'pt-[7cqh]'
        )}
      >
        <Face
          name={shown.name}
          src={shown.avatarUrl}
          size={talk || keypad ? 64 : 98}
          unknown={!shown.known}
          business={shown.business}
        />
        <h1
          className={cn(
            'mt-3 flex max-w-full items-center gap-2 leading-10',
            talk || keypad ? 'text-2xl' : 'text-[32px]'
          )}
        >
          <span className='truncate'>{shown.name}</span>
          {shown.simulated && <SimMark provenance='simulated' />}
        </h1>
        <p role='status' className='mt-1 text-base tabular-nums text-white/90'>
          {status(call, now)}
        </p>
      </div>

      <div
        ref={box}
        aria-live='polite'
        className='mx-auto min-h-0 w-full max-w-[40rem] flex-1 overflow-y-auto px-4 pt-5 pb-3'
      >
        <div className='flex min-h-full flex-col justify-end gap-2'>
          {spoken.map((line) => {
            const now_ = speaking?.id === line.id ? wordsSoFar(line.text, speaking, now) : line.text;
            if (line.from === 'note')
              return (
                <p
                  key={line.id}
                  className='mx-auto my-2 max-w-80 text-center text-sm leading-5 text-[#FFB4AB]'
                >
                  {line.text}
                </p>
              );
            const mine = line.from === 'player';
            return (
              <p
                key={line.id}
                className={cn(
                  'max-w-[84%] rounded-[20px] px-4 py-2.5 text-[17px] leading-6',
                  mine
                    ? 'self-end rounded-br-md bg-[#FFD8E8] text-[#3E001D]'
                    : line.from === 'line'
                      ? 'self-start rounded-bl-md bg-transparent px-1 text-white/70 italic'
                      : 'self-start rounded-bl-md bg-[#2D2429] text-white'
                )}
              >
                {now_}
              </p>
            );
          })}
          {thinking && live && (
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
          {live &&
            !keypad &&
            (call.stage === 'person' || call.stage === 'menu' || call.stage === 'voicemail') && (
              <Speak call={call} />
            )}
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

/** The player's side: typed, or spoken into the microphone. */
function Speak({ call }: { call: Call }): React.JSX.Element {
  const [text, setText] = useState('');
  const [hearing, setHearing] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const keep = useRef(false);
  useEffect(
    () => () => {
      keep.current = false;
      stop.current?.();
    },
    []
  );
  const off = call.muted || !!call.heldAt;

  const hear = (): void => {
    let heard = '';
    setHearing(true);
    stop.current = listen({
      onText: (words) => {
        heard = words;
        setText(words);
      },
      onDone: (problem) => {
        stop.current = null;
        setText('');
        const { call: now } = callNow.get();
        if (heard.trim() && now && !now.muted) say(heard);
        if (problem) {
          keep.current = false;
          toast(problem === 'denied' ? 'Allow the microphone to talk' : 'The microphone stopped working');
        }
        // The line stays open until the player turns the microphone off.
        if (keep.current && now?.phase === 'connected') hear();
        else setHearing(false);
      }
    });
  };
  const toggle = (): void => {
    if (hearing) {
      keep.current = false;
      stop.current?.();
      return;
    }
    if (!canListen())
      return void toast('Speech recognition is not available in this browser. Type what you want to say.');
    keep.current = true;
    hear();
  };

  return (
    <form
      className='mb-5 flex items-center gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || off) return;
        say(text);
        setText('');
      }}
    >
      <input
        autoFocus={matchMedia('(pointer: fine)').matches}
        value={text}
        disabled={off}
        onChange={(event) => setText(event.target.value)}
        aria-label='What you say'
        placeholder={
          call.heldAt
            ? 'The call is on hold'
            : call.muted
              ? 'You are muted'
              : hearing
                ? 'Listening…'
                : call.stage === 'voicemail'
                  ? 'Say your message'
                  : call.stage === 'menu'
                    ? 'Say what you need, or use the keypad'
                    : 'Say something'
        }
        className='h-13 min-w-0 flex-1 rounded-full bg-white/10 px-5 text-base outline-none placeholder:text-white/60 focus:bg-white/14 disabled:opacity-60'
      />
      {text.trim() && !hearing ? (
        <button
          type='submit'
          aria-label='Say it'
          disabled={off}
          className={cn(
            'grid size-13 shrink-0 place-items-center rounded-full bg-[#FFD8E8] text-[#3E001D]',
            TAP
          )}
        >
          <Icon name='send' />
        </button>
      ) : (
        <button
          type='button'
          aria-label={hearing ? 'Stop listening' : 'Talk'}
          aria-pressed={hearing}
          disabled={off}
          onClick={toggle}
          className={cn(
            'grid size-13 shrink-0 place-items-center rounded-full',
            hearing ? 'animate-pulse bg-[#FF5449] text-[#1A0000]' : 'bg-[#432E3A] text-[#FFB0D8]',
            TAP
          )}
        >
          <Icon name={hearing ? 'mic_fill' : 'mic'} />
        </button>
      )}
    </form>
  );
}

/** The green bar that leads back to a call in the background. */
export function CallBar({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const { call, minimized } = callNow.use();
  const now = useNow(SECOND);
  if (!call || !minimized || call.phase === 'ended') return null;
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
