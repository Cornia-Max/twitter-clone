import { useState } from 'react';
import cn from 'clsx';
import {
  Captions,
  CaptionsOff,
  Info,
  MessageSquareText,
  Mic,
  MicOff,
  Phone,
  SendHorizontal,
  Video,
  VideoOff,
  X
} from 'lucide-react';
import { brainAvailable } from '@/brain';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { duration } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { useAccount } from '@/world/accounts';
import { useActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { usePlayer } from '@/world/player';
import { askForMicrophone, unlockVoices, useMicrophoneLine } from '@/world/voice';
import { addNote } from '../../engine/candidates';
import { endInterview, interviewByCode, joinInterview } from '../../engine/interviews';
import { whenText } from '../../engine/situation';
import { hiring, linkedin } from '../../engine/state';
import { useInterviewTalk } from './talk';
import type { Ms } from '@/contracts/common';
import type { SurfaceProps } from '@/contracts/module';
import type { Candidate, Interview, Job } from '../../engine/types';

const timeOfDay = (at: Ms): string => inHomeTime(at, { hour: 'numeric', minute: '2-digit' });
const FONT = { fontFamily: "'Google Sans', 'Product Sans', Roboto, 'Helvetica Neue', Arial, sans-serif" };

/** meet.google.com: the room of an interview, and the list of what is coming up. */
export default function Meet({ path, navigate }: SurfaceProps): React.JSX.Element {
  hiring.use();
  const code = path.split(/[/?]/)[1] ?? '';
  const found = code ? interviewByCode(code) : null;
  const job = found && hiring.get().jobs[found.candidate.jobId];
  if (!code) return <Landing onOpen={(to) => navigate(`/${to}`)} />;
  if (!found || !job)
    return (
      <Notice
        title='Check your meeting code'
        text='Make sure you entered the correct meeting code in the URL, for example meet.google.com/xxx-yyyy-zzz.'
      >
        <button type='button' className={BLUE} onClick={() => navigate('/')}>
          Return to home screen
        </button>
      </Notice>
    );
  const { candidate, interview } = found;
  if (interview.status === 'live')
    return <Call key={interview.id} candidate={candidate} interview={interview} job={job} />;
  if (interview.status === 'done') return <Over candidate={candidate} interview={interview} />;
  if (interview.status === 'cancelled' || interview.status === 'missed')
    return (
      <Notice
        title='This meeting is over'
        text={
          interview.status === 'cancelled'
            ? 'The interview was cancelled.'
            : 'You did not come, and the other person left.'
        }
      >
        <button type='button' className={BLUE} onClick={() => navigate('/')}>
          Return to home screen
        </button>
      </Notice>
    );
  return <GreenRoom candidate={candidate} interview={interview} job={job} />;
}
const BLUE =
  'h-10 rounded-full bg-[#0b57d0] px-6 text-[14px] font-medium text-white hover:bg-[#0842a0] disabled:bg-[#e8eaed] disabled:text-[#9aa0a6]';

function Notice({
  title,
  text,
  children
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      style={FONT}
      className='flex h-full flex-col items-center justify-center bg-white px-6 text-center text-[#202124]'
    >
      <h1 className='text-[28px] leading-9'>{title}</h1>
      <p className='mt-3 mb-6 max-w-[46ch] text-[14px] leading-5 text-[#5f6368]'>{text}</p>
      {children}
    </div>
  );
}

function Landing({ onOpen }: { onOpen: (code: string) => void }): React.JSX.Element {
  const now = useNow(MINUTE);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const next = hiring.use((s) =>
    Object.values(s.candidates)
      .flatMap((c) => c.interviews.map((i) => ({ i, c, title: s.jobs[c.jobId]?.title ?? 'Interview' })))
      .filter(({ i }) => !i.place && (i.status === 'confirmed' || i.status === 'live'))
      .sort((a, b) => a.i.at - b.i.at)
  );
  return (
    <div style={FONT} className='h-full overflow-y-auto bg-white text-[#202124]'>
      <header className='flex h-16 items-center justify-between px-5 text-[22px] text-[#5f6368]'>
        <span className='flex items-center gap-2'>
          <MeetMark /> Google Meet
        </span>
        <span className='text-[16px]'>{timeOfDay(now)}</span>
      </header>
      <main className='mx-auto max-w-[560px] px-5 pt-8 text-center @3xl:pt-20'>
        <h1 className='text-[32px] leading-10 @3xl:text-[44px] @3xl:leading-[52px]'>
          Video calls and meetings for everyone
        </h1>
        <p className='mt-3 text-[18px] leading-6 text-[#5f6368]'>Your interviews take place here</p>
        <form
          className='mt-8 flex justify-center gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            const clean = code.trim().replace(/^.*\//, '').toLowerCase();
            if (interviewByCode(clean)) onOpen(clean);
            else setWrong(true);
          }}
        >
          <input
            value={code}
            aria-label='Enter a code or link'
            placeholder='Enter a code or link'
            className='h-12 min-w-0 flex-1 rounded-full border border-[#747775] px-5 text-[16px] outline-none focus:border-2 focus:border-[#0b57d0]'
            onChange={({ target }) => {
              setCode(target.value);
              setWrong(false);
            }}
          />
          <button
            type='submit'
            disabled={!code.trim()}
            className='px-4 text-[14px] font-medium text-[#0b57d0] disabled:text-[#9aa0a6]'
          >
            Join
          </button>
        </form>
        {wrong && (
          <p role='alert' className='mt-2 text-[14px] text-[#b3261e]'>
            There is no meeting with this code.
          </p>
        )}
        <ul className='mt-10 text-left'>
          {next.map(({ i, c, title }) => (
            <li key={i.id}>
              <button
                type='button'
                className='flex w-full items-center gap-4 rounded-2xl p-4 text-left hover:bg-[#f1f3f4]'
                onClick={() => onOpen(i.code)}
              >
                <Video size={22} className='text-[#0b57d0]' />
                <span className='min-w-0 flex-1'>
                  <b className='block truncate text-[16px] font-medium'>
                    Interview: <PersonName id={c.actorId} />
                  </b>
                  <span className='text-[14px] text-[#5f6368]'>
                    {whenText(i.at)} · {title}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!next.length && (
          <p className='border-t border-[#dadce0] pt-6 text-[14px] text-[#5f6368]'>
            No interviews are planned. Invite applicants from your job posts on LinkedIn.
          </p>
        )}
      </main>
    </div>
  );
}
const PersonName = ({ id }: { id: string }): React.JSX.Element => <>{useActor(id)?.name ?? 'Applicant'}</>;
const MeetMark = (): React.JSX.Element => (
  <svg viewBox='0 0 87.5 72' width={30} aria-hidden>
    <path fill='#00832d' d='M49.5 36l8.53 9.75 11.47 7.33 2-17.02-2-16.64-11.69 6.44z' />
    <path fill='#0066da' d='M0 51.5V66c0 3.315 2.685 6 6 6h14.5l3-10.96-3-9.54-9.95-3z' />
    <path fill='#e94235' d='M20.5 0L0 20.5l10.55 3 9.95-3 2.95-9.41z' />
    <path fill='#2684fc' d='M20.5 20.5H0v31h20.5z' />
    <path
      fill='#00ac47'
      d='M82.6 8.68L69.5 19.42v33.66l13.16 10.79c1.97 1.54 4.85.135 4.85-2.37V11c0-2.535-2.945-3.925-4.91-2.32zM49.5 36v15.5h-29V72h43c3.315 0 6-2.685 6-6V53.08z'
    />
    <path fill='#ffba00' d='M63.5 0h-43v20.5h29V36l20-16.57V6c0-3.315-2.685-6-6-6z' />
  </svg>
);

const usePicture = (): string | undefined => {
  const own = linkedin.use((s) => s.me?.photoUrl);
  const google = useAccount('google')?.avatarUrl;
  return useMediaUrl(own ?? google) ?? undefined;
};

function GreenRoom({
  candidate: c,
  interview,
  job
}: {
  candidate: Candidate;
  interview: Interview;
  job: Job;
}): React.JSX.Element {
  const player = usePlayer();
  const actor = useActor(c.actorId);
  const picture = usePicture();
  const now = useNow(SECOND);
  const wait = interview.at - now;
  const early = wait > 15 * MINUTE;
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const waiting = interview.status === 'confirmed' && !early;
  return (
    <div style={FONT} className='h-full overflow-y-auto bg-white text-[#202124]'>
      <header className='flex h-16 items-center gap-2 px-5 text-[22px] text-[#5f6368]'>
        <MeetMark /> Google Meet
      </header>
      <main className='mx-auto flex max-w-[1100px] flex-col items-center gap-8 px-4 pt-4 pb-10 @4xl:flex-row @4xl:gap-16 @4xl:pt-16'>
        <div className='relative grid aspect-video w-full max-w-[640px] place-items-center overflow-hidden rounded-2xl bg-[#202124] text-white'>
          <span className='absolute top-4 left-4 text-[14px]'>{player?.firstName}</span>
          {camera ? (
            <Avatar
              name={player ? `${player.firstName} ${player.lastName}` : 'You'}
              src={picture}
              size={132}
            />
          ) : (
            <span className='text-[24px]'>Camera is off</span>
          )}
          <span className='absolute bottom-4 flex gap-4'>
            <Round
              on={mic}
              label={mic ? 'Turn off microphone' : 'Turn on microphone'}
              onClick={() => setMic(!mic)}
            >
              {mic ? <Mic size={22} /> : <MicOff size={22} />}
            </Round>
            <Round
              on={camera}
              label={camera ? 'Turn off camera' : 'Turn on camera'}
              onClick={() => setCamera(!camera)}
            >
              {camera ? <Video size={22} /> : <VideoOff size={22} />}
            </Round>
          </span>
        </div>
        <div className='text-center'>
          <h1 className='text-[28px] leading-9'>
            {interview.status === 'confirmed' ? 'Ready to join?' : 'Not confirmed yet'}
          </h1>
          <p className='mt-2 text-[14px] leading-5 text-[#5f6368]'>
            Interview with {actor?.name}, {job.title}
            <br />
            {whenText(interview.at)}
          </p>
          {waiting && (
            <p className='mt-4 flex items-center justify-center gap-2 text-[14px]'>
              <Avatar name={actor?.name ?? ''} src={actor?.avatarUrl} size={28} /> {actor?.name.split(' ')[0]}{' '}
              is in this call
            </p>
          )}
          <button
            type='button'
            disabled={!waiting || !brainAvailable('live')}
            className={cn(BLUE, 'mt-6 h-14 px-8')}
            onClick={() => {
              // The tap that leads in opens the loudspeaker and the microphone.
              unlockVoices();
              askForMicrophone();
              joinInterview(c.id, interview.id);
            }}
          >
            Join now
          </button>
          {interview.status !== 'confirmed' ? (
            <p className='mt-3 max-w-[34ch] text-[14px] text-[#5f6368]'>
              {actor?.name.split(' ')[0]} has not agreed to a time yet. Look in your LinkedIn messages.
            </p>
          ) : early ? (
            <p className='mt-3 text-[14px] text-[#5f6368]'>
              The room opens 15 minutes before, in {duration(wait - 15 * MINUTE, 'long')}.
            </p>
          ) : (
            !brainAvailable('live') && (
              <p className='mt-3 max-w-[34ch] text-[14px] text-[#5f6368]'>
                Nobody can speak right now: Claude is not connected or today’s budget is used up.{' '}
                <button
                  type='button'
                  className='font-medium text-[#0b57d0]'
                  onClick={() => openApp('settings', '/claude')}
                >
                  Open Settings
                </button>
              </p>
            )
          )}
        </div>
      </main>
    </div>
  );
}
function Round({
  on,
  label,
  onClick,
  children,
  red
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  red?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'grid h-12 shrink-0 place-items-center text-white transition-colors',
        red
          ? 'w-[72px] rounded-full bg-[#dc362e] hover:bg-[#b3261e]'
          : on
            ? 'w-12 rounded-full bg-[#333537] hover:bg-[#444746]'
            : 'w-12 rounded-2xl bg-[#f9dedc] text-[#601410]'
      )}
    >
      {children}
    </button>
  );
}

function Call({
  candidate: c,
  interview,
  job
}: {
  candidate: Candidate;
  interview: Interview;
  job: Job;
}): React.JSX.Element {
  const player = usePlayer();
  const actor = useActor(c.actorId);
  const picture = usePicture();
  const now = useNow(SECOND);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [captions, setCaptions] = useState(true);
  const [side, setSide] = useState<'transcript' | 'notes' | null>(null);
  const [text, setText] = useState('');
  const { transcript } = interview;
  const last = transcript.at(-1);
  const talk = useInterviewTalk(
    { candidateId: c.id, interviewId: interview.id, actorId: c.actorId },
    { muted: !mic, waiting: !last || last.from === 'player' }
  );
  const { state } = talk;
  const microphone = useMicrophoneLine(!mic);
  const talking = state === 'talking';

  const say = (): void => {
    if (!text.trim() || !mic) return;
    talk.tell(text);
    setText('');
  };
  // Whoever has said something last, up to the word that is being said.
  const caption = microphone.words
    ? { from: 'player', text: microphone.words }
    : talking
      ? { from: 'actor', text: talk.caption }
      : last && (state === 'idle' || last.from === 'player')
        ? last
        : null;
  return (
    <div style={FONT} className='@container relative flex h-full flex-col bg-[#131314] text-[#e3e3e3]'>
      <div className='flex min-h-0 flex-1 gap-3 p-3'>
        <div
          className={cn(
            'relative min-w-0 flex-1 overflow-hidden rounded-2xl bg-[#3c4043]',
            side && '@max-3xl:hidden'
          )}
          style={{ background: 'radial-gradient(circle at 50% 42%, #5f6f7f, #2c3338 75%)' }}
        >
          <div className='absolute inset-0 grid place-items-center'>
            <span
              className={cn(
                'rounded-full transition-shadow duration-300',
                talking && 'shadow-[0_0_0_10px_rgb(168_199_250/.35),0_0_0_22px_rgb(168_199_250/.16)]'
              )}
            >
              <Avatar name={actor?.name ?? ''} src={actor?.avatarUrl} size={168} />
            </span>
          </div>
          <span className='absolute bottom-3 left-4 text-[14px] [text-shadow:0_1px_2px_#000]'>
            {actor?.name}
          </span>
          {talking && (
            <span
              aria-hidden
              className='absolute top-3 right-3 flex size-8 items-center justify-center gap-0.5 rounded-full bg-[#0b57d0]'
            >
              {[8, 14, 8].map((h, i) => (
                <span
                  key={i}
                  className='w-1 animate-pulse rounded-full bg-white'
                  style={{ height: h, animationDelay: `${i * 160}ms` }}
                />
              ))}
            </span>
          )}
          <div className='absolute right-3 bottom-3 grid h-[104px] w-[140px] place-items-center overflow-hidden rounded-xl bg-[#202124] shadow-lg @3xl:h-[126px] @3xl:w-[224px]'>
            {camera ? (
              <Avatar
                name={player ? `${player.firstName} ${player.lastName}` : 'You'}
                src={picture}
                size={56}
              />
            ) : (
              <VideoOff size={26} />
            )}
            <span className='absolute bottom-1.5 left-2.5 text-[12px]'>You</span>
            {!mic && <MicOff size={16} className='absolute top-2 right-2' />}
          </div>
          {state === 'thinking' && (
            <span
              role='status'
              className='absolute top-3 left-4 rounded-full bg-black/40 px-3 py-1 text-[12px]'
            >
              {transcript.length ? `${actor?.name.split(' ')[0]} is thinking…` : 'Connecting…'}
            </span>
          )}
        </div>
        {side && (
          <aside className='flex w-full flex-col rounded-2xl bg-white text-[#1f1f1f] @3xl:w-[340px]'>
            <h2 className='flex h-14 shrink-0 items-center justify-between pr-2 pl-5 text-[18px]'>
              {side === 'notes' ? 'Applicant' : 'Transcript'}
              <button
                type='button'
                aria-label='Close'
                className='grid size-10 place-items-center rounded-full hover:bg-black/5'
                onClick={() => setSide(null)}
              >
                <X size={22} />
              </button>
            </h2>
            {side === 'transcript' ? (
              <ol className='min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-5 text-[14px] leading-5'>
                {transcript.map((t, i) => (
                  <li key={i}>
                    <b className='font-medium'>{t.from === 'player' ? 'You' : actor?.name.split(' ')[0]}</b>{' '}
                    <span className='text-[12px] text-[#5f6368]'>{timeOfDay(t.at)}</span>
                    <p>{t.text}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <Cheat candidate={c} job={job} />
            )}
          </aside>
        )}
      </div>
      {captions && (
        <div
          aria-live='polite'
          className='mx-auto min-h-[76px] w-full max-w-[860px] px-5 text-[16px] leading-6 @3xl:text-[18px]'
        >
          {state === 'failed' ? (
            <p>
              The connection was interrupted.{' '}
              <button type='button' className='font-medium text-[#a8c7fa]' onClick={talk.retry}>
                Try again
              </button>
            </p>
          ) : (
            caption && (
              <>
                <b className='block text-[14px] font-medium text-[#c4c7c5]'>
                  {caption.from === 'player' ? 'You' : actor?.name}
                </b>
                <p className='max-h-24 overflow-y-auto'>{caption.text}</p>
              </>
            )
          )}
        </div>
      )}
      {microphone.onTap ? (
        <button
          type='button'
          onClick={microphone.onTap}
          className='mx-auto mt-1 min-h-10 max-w-[860px] rounded-full bg-[#282a2c] px-5 text-[14px] text-[#a8c7fa]'
        >
          {microphone.text}
        </button>
      ) : (
        <p
          role='status'
          className='mx-auto mt-1 flex w-full max-w-[860px] items-center gap-2 px-5 text-[13px] leading-[18px] text-[#c4c7c5]'
        >
          <span
            aria-hidden
            className={cn(
              'size-2 shrink-0 rounded-full',
              microphone.open ? 'animate-pulse bg-[#6dd58c]' : 'bg-[#8e918f]'
            )}
          />
          {microphone.text}
        </p>
      )}
      <form
        className='mx-auto mt-2 flex w-full max-w-[860px] items-end gap-2 px-3'
        onSubmit={(event) => {
          event.preventDefault();
          say();
        }}
      >
        <textarea
          rows={1}
          value={text}
          disabled={!mic}
          aria-label='What you say'
          placeholder={mic ? 'Just talk, or type here' : 'You are muted'}
          className='field-sizing-content max-h-32 min-h-12 min-w-0 flex-1 resize-none rounded-3xl bg-[#282a2c] px-5 py-3 text-[16px] leading-6 outline-none placeholder:text-[#8e918f]'
          onChange={({ target }) => setText(target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            say();
          }}
        />
        <button
          type='submit'
          aria-label='Say it'
          disabled={!text.trim() || !mic}
          className='grid size-12 shrink-0 place-items-center rounded-full bg-[#a8c7fa] text-[#062e6f] disabled:bg-[#282a2c] disabled:text-[#8e918f]'
        >
          <SendHorizontal size={22} />
        </button>
      </form>
      <footer className='flex shrink-0 items-center justify-between gap-3 px-4 py-4'>
        <span className='hidden min-w-0 flex-1 truncate text-[16px] @4xl:block'>
          {timeOfDay(now)} | {interview.code}
        </span>
        <span className='flex flex-1 justify-center gap-2'>
          <Round
            on={mic}
            label={mic ? 'Turn off microphone' : 'Turn on microphone'}
            onClick={() => setMic(!mic)}
          >
            {mic ? <Mic size={22} /> : <MicOff size={22} />}
          </Round>
          <Round
            on={camera}
            label={camera ? 'Turn off camera' : 'Turn on camera'}
            onClick={() => setCamera(!camera)}
          >
            {camera ? <Video size={22} /> : <VideoOff size={22} />}
          </Round>
          <Round
            on
            label={captions ? 'Turn off captions' : 'Turn on captions'}
            onClick={() => setCaptions(!captions)}
          >
            {captions ? <Captions size={22} /> : <CaptionsOff size={22} />}
          </Round>
          <Round
            on
            red
            label='Leave call'
            onClick={() => {
              talk.finish();
              endInterview(c.id, interview.id);
            }}
          >
            <Phone size={24} className='rotate-[135deg]' />
          </Round>
        </span>
        <span className='flex flex-1 items-center justify-end gap-1'>
          <span className='hidden text-[14px] text-[#c4c7c5] tabular-nums @xl:block'>
            {duration(now - (interview.startedAt ?? now), 'clock')}
          </span>
          <button
            type='button'
            aria-label='Applicant'
            aria-pressed={side === 'notes'}
            className='grid size-11 place-items-center rounded-full hover:bg-white/10'
            onClick={() => setSide(side === 'notes' ? null : 'notes')}
          >
            <Info size={22} />
          </button>
          <button
            type='button'
            aria-label='Transcript'
            aria-pressed={side === 'transcript'}
            className='grid size-11 place-items-center rounded-full hover:bg-white/10'
            onClick={() => setSide(side === 'transcript' ? null : 'transcript')}
          >
            <MessageSquareText size={22} />
          </button>
        </span>
      </footer>
    </div>
  );
}
/** What one wants to have in front of oneself during the talk. */
function Cheat({ candidate: c, job }: { candidate: Candidate; job: Job }): React.JSX.Element {
  const [note, setNote] = useState('');
  return (
    <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-5 text-[14px] leading-5'>
      <p>{c.current}</p>
      <p className='mt-2 text-[#5f6368]'>{c.letter ?? c.pitch}</p>
      {job.skills.length > 0 && (
        <p className='mt-3'>
          <b className='font-medium'>Wanted:</b> {job.skills.join(', ')}
        </p>
      )}
      <form
        className='mt-4'
        onSubmit={(event) => {
          event.preventDefault();
          addNote(c.id, note);
          setNote('');
        }}
      >
        <textarea
          rows={3}
          value={note}
          aria-label='Note'
          placeholder='Write down what you notice'
          className='w-full rounded-lg border border-[#c4c7c5] p-2 outline-none focus:border-[#0b57d0]'
          onChange={({ target }) => setNote(target.value)}
        />
        <button
          type='submit'
          disabled={!note.trim()}
          className='mt-1 font-medium text-[#0b57d0] disabled:text-[#9aa0a6]'
        >
          Save note
        </button>
      </form>
      <ul className='mt-3 space-y-2'>
        {[...c.notes].reverse().map((n) => (
          <li key={n.at} className='rounded-lg bg-[#f1f3f4] p-2 whitespace-pre-wrap'>
            {n.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Over({
  candidate: c,
  interview
}: {
  candidate: Candidate;
  interview: Interview;
}): React.JSX.Element {
  const actor = useActor(c.actorId);
  const lasted = (interview.endedAt ?? interview.at) - (interview.startedAt ?? interview.at);
  return (
    <Notice
      title='You left the meeting'
      text={`You talked with ${actor?.name} for ${duration(Math.max(lasted, MINUTE), 'long').split(' ').slice(0, 2).join(' ')}. The transcript is with the application.`}
    >
      <button
        type='button'
        className={BLUE}
        onClick={() => openApp('linkedin', `/hiring/jobs/${c.jobId}/applicants/${c.id}`)}
      >
        Back to the application
      </button>
    </Notice>
  );
}
