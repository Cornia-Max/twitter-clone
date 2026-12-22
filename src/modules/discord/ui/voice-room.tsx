import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, SendHorizontal } from 'lucide-react';
import { openApp } from '@/os/api';
import { MINUTE, useNow } from '@/kernel/clock';
import { canSpeak, hush, useMicrophoneLine } from '@/world/voice';
import { dmName } from '../engine/dms';
import { nameIn, useUser } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { live, myId, setMe, useMe } from '../engine/state';
import { hangUp, joinVoice, occupantsOf, speak, toggleDeafen, toggleMute } from '../engine/voice';
import { HangUpIcon, HeadphonesIcon, HeadphonesOffIcon, MicIcon, MicOffIcon, SpeakerIcon } from './icons';
import { Button, SCROLL, Tip, Toggle, useShell } from './kit';
import { troubleText, useSilence } from './trouble';
import { UserAvatar, UserName } from './user-bits';
import type { MicrophoneLine } from '@/world/voice';
import type { VoiceState } from '../engine/state';
import type { Channel, Server, UserId } from '../engine/types';

/** People as tiles, what they say as live captions, and a line to say something oneself. */
export function VoiceRoom({
  channel,
  server,
  onBack
}: {
  channel: Channel;
  server?: Server;
  onBack?: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const now = useNow(MINUTE);
  const voice = live.use((s) => ({ voice: s.voice })).voice;
  const here = voice?.channelId === channel.id;
  const may = !server || permissionsIn(server, myId(), channel).has('connect');
  const people = here ? [...voice.memberIds, myId()] : occupantsOf(channel.id, now);
  return (
    <section
      aria-label={channel.name}
      className='dark flex min-h-0 min-w-0 flex-1 flex-col bg-black text-white'
    >
      <header className={cn('flex shrink-0 items-center gap-2 px-3', shell.narrow ? 'h-14' : 'h-12')}>
        {onBack && (
          <button
            type='button'
            aria-label='Back'
            className='grid size-10 place-items-center'
            onClick={onBack}
          >
            <ArrowLeft />
          </button>
        )}
        <SpeakerIcon className='text-white/70' />
        <h1 className='truncate text-[16px] font-semibold'>{server ? channel.name : dmName(channel)}</h1>
      </header>
      {here ? (
        <Room voice={voice} people={people} server={server} />
      ) : (
        <div className='grid flex-1 place-items-center p-6 text-center'>
          <div>
            <h2 className='text-[28px] font-bold'>{channel.name}</h2>
            <div className='mt-4 flex justify-center -space-x-2'>
              {people.slice(0, 8).map((id) => (
                <UserAvatar key={id} id={id} size={40} className='rounded-full border-2 border-black' />
              ))}
            </div>
            <p className='mt-3 text-white/75'>
              {people.length
                ? `${people
                    .slice(0, 2)
                    .map((id) => nameIn(server, id))
                    .join(
                      ' and '
                    )}${people.length > 2 ? ` and ${people.length - 2} more are` : people.length === 1 ? ' is' : ' are'} in this voice channel`
                : 'No one is currently in voice'}
            </p>
            <Button
              look='green'
              size='lg'
              className='mt-6'
              disabled={!may}
              onClick={() => joinVoice(channel.id)}
            >
              Join Voice
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** The call with a friend or a group, above their messages while it lasts. */
export function CallRoom({ channel }: { channel: Channel }): React.JSX.Element | null {
  const { voice } = live.use((s) => ({ voice: s.voice }));
  if (voice?.channelId !== channel.id) return null;
  return (
    <section
      aria-label={voice.call === 'ringing' ? 'Calling' : 'Voice call'}
      className='dark flex h-[60%] min-h-[330px] shrink-0 flex-col bg-black text-white'
    >
      <Room voice={voice} people={[...voice.memberIds, myId()]} sideBySide />
    </section>
  );
}

function Room({
  voice,
  people,
  server,
  sideBySide
}: {
  voice: VoiceState;
  people: UserId[];
  server?: Server;
  sideBySide?: boolean;
}): React.JSX.Element {
  const { narrow } = useShell();
  const { quietVoice } = useMe();
  const microphone = useMicrophoneLine(voice.muted);
  const now = useNow(250);
  const most = narrow ? 2 : 4;
  const columns = Math.min(
    most,
    people.length <= (narrow && !sideBySide ? 3 : 1) ? 1 : Math.ceil(Math.sqrt(people.length))
  );
  const [text, setText] = useState('');
  const captions = useRef<HTMLDivElement>(null);
  const said = voice.deafened ? [] : voice.lines.filter(({ at }) => at <= now);
  const speaking = new Set(
    voice.lines.filter(({ at, endsAt }) => at <= now && now < endsAt).map(({ userId }) => userId)
  );
  const { length } = said;
  useEffect(() => {
    captions.current?.scrollTo({ top: captions.current.scrollHeight, behavior: 'smooth' });
  }, [length]);
  const silence = useSilence();
  const problem = voice.problem ?? (people.length > 1 ? silence : null);
  const trouble = problem ? troubleText(problem) : null;
  return (
    <>
      <div
        className={cn('grid min-h-0 flex-1 auto-rows-fr gap-2 p-3', SCROLL)}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {people.map((id) => (
          <Tile
            key={id}
            id={id}
            server={server}
            speaking={speaking.has(id)}
            muted={id === myId() && voice.muted}
            ringing={voice.call === 'ringing' && id !== myId()}
          />
        ))}
      </div>
      <div
        ref={captions}
        aria-live='polite'
        aria-label='Live captions'
        className={cn(
          sideBySide ? 'h-[84px]' : 'h-[132px]',
          'shrink-0 space-y-1.5 border-t border-white/10 bg-[#0e0e10] px-4 py-3 text-[15px] leading-5',
          SCROLL
        )}
      >
        {said.slice(-30).map((line) => (
          <p key={line.id} className={now < line.endsAt ? 'text-white' : 'text-white/55'}>
            <b className='font-semibold'>{nameIn(server, line.userId)}: </b>
            {line.text}
          </p>
        ))}
        {microphone.words && (
          <p className='text-white/70'>
            <b className='font-semibold'>{nameIn(server, myId())}: </b>
            {microphone.words}
          </p>
        )}
        {!said.length && !trouble && !microphone.words && (
          <p className='text-white/50'>
            {voice.deafened
              ? 'You are deafened: no captions either.'
              : voice.call === 'ringing'
                ? 'Ringing…'
                : people.length > 1
                  ? 'Live captions appear here when somebody talks.'
                  : 'You are the only one here. People drop in when they have time.'}
          </p>
        )}
        {trouble && (
          <p className='flex items-center gap-3 text-[#f9a8a8]'>
            <span className='flex-1'>{trouble.text}</span>
            {trouble.settings && (
              <Button size='sm' onClick={() => openApp('settings', '/claude')}>
                Open Settings
              </Button>
            )}
          </p>
        )}
      </div>
      <footer className='flex shrink-0 flex-wrap items-center justify-center gap-2 bg-[#0e0e10] px-3 pt-1 pb-4'>
        {voice.call !== 'ringing' && <MicrophoneBar line={microphone} />}
        <form
          className='flex min-w-[220px] flex-1 items-center rounded-lg bg-white/10 pr-1'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim() || voice.muted) return;
            speak(text.trim());
            setText('');
          }}
        >
          <input
            aria-label='Say something'
            autoFocus={!narrow}
            value={text}
            disabled={voice.muted || voice.call === 'ringing'}
            maxLength={400}
            placeholder={voice.muted ? 'You are muted' : 'Say something…'}
            onChange={(event) => setText(event.target.value)}
            className='h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none placeholder:text-white/50 disabled:opacity-60'
          />
          <button
            type='submit'
            aria-label='Say'
            disabled={!text.trim() || voice.muted}
            className='grid size-9 place-items-center rounded-lg text-white/80 hover:bg-white/10 disabled:opacity-30'
          >
            <SendHorizontal size={18} />
          </button>
        </form>
        <RoundButton label={voice.muted ? 'Unmute' : 'Mute'} off={voice.muted} onClick={toggleMute}>
          {voice.muted ? <MicOffIcon /> : <MicIcon />}
        </RoundButton>
        <RoundButton
          label={voice.deafened ? 'Undeafen' : 'Deafen'}
          off={voice.deafened}
          onClick={toggleDeafen}
        >
          {voice.deafened ? <HeadphonesOffIcon /> : <HeadphonesIcon />}
        </RoundButton>
        {canSpeak() && (
          <label className='flex h-11 items-center gap-2 rounded-lg bg-white/10 px-3 text-[13px]'>
            Voices
            <Toggle
              label='Voices'
              on={!quietVoice}
              onChange={(on) => {
                setMe((m) => void (m.quietVoice = !on));
                if (!on) hush();
              }}
            />
          </label>
        )}
        <Tip text='Disconnect'>
          <button
            type='button'
            aria-label='Disconnect'
            className='grid h-11 w-14 place-items-center rounded-lg bg-[#d22d39] text-white hover:bg-[#b42831]'
            onClick={hangUp}
          >
            <HangUpIcon />
          </button>
        </Tip>
      </footer>
    </>
  );
}
/** Whether the player is heard, and on a phone the way to interrupt. */
function MicrophoneBar({
  line: { text, onTap, open, trouble }
}: {
  line: MicrophoneLine;
}): React.JSX.Element {
  const inside = (
    <>
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 rounded-full',
          open ? 'animate-pulse bg-[#3ba55c]' : trouble ? 'bg-[#f0b232]' : 'bg-white/40'
        )}
      />
      {text}
    </>
  );
  const look = 'flex w-full items-center gap-2 px-1 text-left text-[13px] leading-[17px] text-white/75';
  return onTap ? (
    <button
      type='button'
      onClick={onTap}
      className={cn(look, 'min-h-9 rounded-lg bg-white/10 px-3 text-white')}
    >
      {inside}
    </button>
  ) : (
    <p role='status' className={look}>
      {inside}
    </p>
  );
}
const RoundButton = ({
  label,
  off,
  onClick,
  children
}: {
  label: string;
  off: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <Tip text={label}>
    <button
      type='button'
      aria-label={label}
      className={cn(
        'grid h-11 w-14 place-items-center rounded-lg',
        off ? 'bg-white text-[#d22d39]' : 'bg-white/10 text-white hover:bg-white/20'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  </Tip>
);

function Tile({
  id,
  server,
  speaking,
  muted,
  ringing
}: {
  id: UserId;
  server?: Server;
  speaking: boolean;
  muted: boolean;
  ringing: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const { accent } = useUser(id);
  return (
    <button
      type='button'
      aria-label={nameIn(server, id)}
      className='relative grid min-h-[110px] place-items-center overflow-hidden rounded-lg'
      style={{
        background: `color-mix(in oklab, ${accent} 55%, #17171a)`,
        boxShadow: speaking ? 'inset 0 0 0 2px #3ba55c' : undefined
      }}
      onClick={(event) => shell.peek(id, event.currentTarget, server?.id)}
    >
      <UserAvatar id={id} size={80} ring={speaking} className={cn(ringing && 'animate-pulse')} />
      <span className='absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1 rounded-[4px] bg-black/60 px-2 py-1 text-[14px] font-medium'>
        {muted && <MicOffIcon size={14} />}
        <UserName id={id} server={server} plain />
      </span>
    </button>
  );
}
