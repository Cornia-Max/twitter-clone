import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, Headphones, Keyboard, MessageCircle, Mic, MicOff, PhoneOff } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { duration } from '@/ui/format';
import { useMicrophoneLine } from '@/world/voice';
import { endHuddle, retryHuddle, speak, speakingAt, toggleMute } from '../engine/huddle';
import { nameOf } from '../engine/notify';
import { userOf } from '../engine/people';
import { live, pathOf } from '../engine/state';
import { ME } from '../engine/types';
import { Face, styles, useShell } from './kit';
import { wordsFor } from './trouble';

const round = 'grid size-13 place-items-center rounded-full shadow-sm';

/** The huddle one is in: faces, who speaks, and what is said as captions. */
export function HuddleView(): React.JSX.Element | null {
  const { ws, narrow, back, go } = useShell();
  const { huddle } = live.use((s) => ({ huddle: s.huddle }));
  const now = useNow(400);
  const line = useMicrophoneLine(!!huddle?.muted);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const said = huddle?.lines.filter(({ at }) => at <= now) ?? [];
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [said.length]);
  if (!huddle) return null;
  const channel = ws.channels[huddle.channelId];
  if (!channel) return null;
  const speaking = speakingAt(huddle.lines, now) ?? (line.words ? ME : undefined);
  const problem = huddle.problem && wordsFor(huddle.problem);
  const alone = huddle.people.length < 2;
  return (
    <section
      aria-label='Huddle'
      className={cn(
        'flex h-full flex-col text-[#1d1c1d]',
        styles.huddle,
        narrow ? 'min-w-0 flex-1' : 'w-[25rem] shrink-0'
      )}
    >
      <header className='flex shrink-0 items-center gap-2 px-3 py-3 text-white'>
        {narrow && (
          <button type='button' aria-label='Back' onClick={back} className='grid size-10 place-items-center'>
            <ChevronLeft size={24} />
          </button>
        )}
        <div className='min-w-0 flex-1'>
          <p className='truncate text-[17px] font-black'>
            {channel.kind === 'channel' ? `#${channel.name}` : nameOf(ws, channel)}
          </p>
          <p className='text-[13px]'>
            {huddle.people.length} {huddle.people.length === 1 ? 'person' : 'people'},{' '}
            {duration(now - huddle.since, 'clock')}
          </p>
        </div>
        <button
          type='button'
          onClick={endHuddle}
          className='h-11 rounded-full bg-[#e01e5a] px-5 text-[15px] font-black text-white'
        >
          Leave
        </button>
      </header>
      <div className='grid shrink-0 grid-cols-3 gap-2 px-3'>
        {huddle.people.map((id) => {
          const user = userOf(ws, id);
          return (
            <div
              key={id}
              className={cn(
                'flex flex-col items-center gap-1.5 rounded-2xl bg-white/45 p-3',
                speaking === id && 'bg-white/85 shadow-[0_0_0_3px_#2bac76]'
              )}
            >
              <Face user={user} size={64} />
              <span className='flex max-w-full items-center gap-1 text-[13px] font-bold'>
                {id === ME && huddle.muted && <MicOff size={12} />}
                <span className='truncate'>{user.name.split(' ')[0]}</span>
              </span>
            </div>
          );
        })}
      </div>
      <div ref={box} role='log' aria-live='polite' className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>
        {alone && !said.length && (
          <p className='text-center text-[15px]'>
            {huddle.thinking ? 'Calling...' : 'Nobody has joined. Say something, or try again later.'}
          </p>
        )}
        {said.map((l) => (
          <p key={l.id} className='mb-2 text-[16px] leading-[22px]'>
            <b>{userOf(ws, l.by).name.split(' ')[0]}</b> {l.text}
          </p>
        ))}
      </div>
      {problem && (
        <div
          role='alert'
          className='mx-4 mb-2 flex items-center gap-3 rounded-xl bg-white/80 px-3 py-2 text-[14px]'
        >
          <span className='flex-1'>{problem.text}</span>
          <button
            type='button'
            className='font-bold text-[#1264a3]'
            onClick={() => (problem.settings ? openApp('settings', '/claude') : retryHuddle())}
          >
            {problem.settings ? 'Settings' : 'Try again'}
          </button>
        </div>
      )}
      <button
        type='button'
        disabled={!line.onTap}
        onClick={line.onTap}
        className={cn('px-5 pb-2 text-center text-[14px]', line.trouble && 'font-bold')}
      >
        {line.words || line.text}
      </button>
      {typing && (
        <form
          className='mx-4 mb-3 flex gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) speak(text);
            setText('');
          }}
        >
          <input
            autoFocus
            value={text}
            aria-label='Say it by typing'
            placeholder='Say it by typing'
            onChange={(event) => setText(event.target.value)}
            className='h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-[16px] outline-none'
          />
          <button
            type='submit'
            disabled={!text.trim()}
            className='h-11 rounded-full bg-[#007a5a] px-4 font-bold text-white disabled:opacity-50'
          >
            Say
          </button>
        </form>
      )}
      <footer className='flex shrink-0 justify-center gap-4 pb-6'>
        <button
          type='button'
          aria-label={huddle.muted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
          className={cn(round, huddle.muted ? 'bg-[#1d1c1d] text-white' : 'bg-white')}
        >
          {huddle.muted ? <MicOff size={22} /> : <Mic size={22} />}
        </button>
        <button
          type='button'
          aria-label='Type instead'
          aria-pressed={typing}
          onClick={() => setTyping(!typing)}
          className={cn(round, typing ? 'bg-white' : 'bg-[#1d1c1d] text-white')}
        >
          <Keyboard size={22} />
        </button>
        <button
          type='button'
          aria-label='Open the conversation'
          onClick={() => go(pathOf(channel))}
          className={cn(round, 'bg-[#1d1c1d] text-white')}
        >
          <MessageCircle size={22} />
        </button>
        <button
          type='button'
          aria-label='Leave huddle'
          onClick={endHuddle}
          className={cn(round, 'bg-[#e01e5a] text-white')}
        >
          <PhoneOff size={22} />
        </button>
      </footer>
    </section>
  );
}

/** The strip that says one is still in a huddle while looking at something else. */
export function HuddleStrip({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const { ws } = useShell();
  const { huddle } = live.use((s) => ({ huddle: s.huddle }));
  if (!huddle || huddle.ws !== ws.id || !ws.channels[huddle.channelId]) return null;
  return (
    <div className='flex shrink-0 items-center gap-2 bg-[#e3fbf2] px-4 py-1.5 text-[14px] text-[#0b5f47]'>
      <button
        type='button'
        onClick={onOpen}
        className='flex min-w-0 flex-1 items-center gap-2 text-left font-bold'
      >
        <Headphones size={17} className='shrink-0' />
        <span className='truncate'>Huddle in {nameOf(ws, ws.channels[huddle.channelId])}</span>
      </button>
      <button
        type='button'
        aria-label={huddle.muted ? 'Unmute' : 'Mute'}
        onClick={toggleMute}
        className='grid size-9 place-items-center'
      >
        {huddle.muted ? <MicOff size={18} /> : <Mic size={18} />}
      </button>
      <button
        type='button'
        onClick={endHuddle}
        className='h-8 rounded-full bg-[#e01e5a] px-3 font-bold text-white'
      >
        Leave
      </button>
    </div>
  );
}
