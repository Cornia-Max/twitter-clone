import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { compact } from '@/ui/format';
import { mouthState, unlockVoices, useMicrophoneLine } from '@/world/voice';
import { accountById, isMine, session, useMe, viewAccount } from '../../../engine';
import {
  AvatarImage,
  DialogHeader,
  Empty,
  Field,
  Icon,
  IconButton,
  Loading,
  NameBadges,
  PageHeader,
  to,
  Trouble,
  useActions,
  useNav,
  XButton,
  XDialog
} from '../../../ui';
import {
  findSpaces,
  hostSpace,
  isLive,
  joinSpace,
  leaveSpace,
  listenersAt,
  hush,
  onStage as mayTalk,
  raiseHand,
  setMuted,
  spaces,
  speak,
  speakingTime,
  useSpaces
} from '../../engine/spaces';
import { SimLine, useTime } from '../parts';
import type { XAccount } from '@/contracts/social';
import type { MoreScreenProps } from '../../../ui';
import type { Space } from '../../engine/spaces';

const PURPLE = 'linear-gradient(135deg, #7856ff 0%, #5b3fd6 55%, #a63be0 100%)';
const people = (space: Space): XAccount[] =>
  [space.hostId, ...space.speakerIds].flatMap((id) => {
    const account = accountById(id);
    return account ? [viewAccount(account)] : [];
  });

/** /i/spaces: the rooms that are on. */
export default function Spaces(): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const now = useTime(15_000);
  const list = useSpaces(now);
  const state = session.use((s) => ({ busy: !!s.busy.spaces, trouble: s.trouble.spaces }));
  const [starting, setStarting] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string>();
  const look = (): void => void findSpaces([me?.topic, me?.bio].filter((t): t is string => !!t));
  useEffect(look, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader title='Spaces' subtitle={me && `@${me.handle}`}>
        <XButton size='sm' onClick={() => setStarting(true)}>
          Start a Space
        </XButton>
      </PageHeader>
      <div className='flex flex-col gap-3 p-4'>
        {list.map((space) => {
          const [host, ...others] = people(space);
          return (
            <button
              key={space.id}
              type='button'
              onClick={() => {
                unlockVoices();
                navigate(`${to.spaces}/${space.id}`);
              }}
              className='rounded-2xl p-4 text-left text-white transition-opacity hover:opacity-95'
              style={{ background: PURPLE }}
            >
              <span className='flex items-center gap-1.5 text-[13px] font-bold'>
                <Bars on /> LIVE
              </span>
              <b className='mt-2 block text-xl leading-6 text-balance'>{space.title}</b>
              <span className='mt-3 flex items-center'>
                {[host, ...others].map((account, i) => (
                  <span
                    key={account.id}
                    className={cn('rounded-full ring-2 ring-[#6a49ea]', i > 0 && '-ml-2')}
                  >
                    <AvatarImage account={account} size={28} />
                  </span>
                ))}
                <span className='ml-3 text-[14px]'>{compact(listenersAt(space, now))} listening</span>
              </span>
              <span className='mt-3 flex items-center gap-1 border-t border-white/25 pt-3 text-[14px]'>
                <span className='truncate'>{host?.name}</span>
                <span className='rounded bg-white/25 px-1.5 text-[12px] font-bold'>Host</span>
              </span>
            </button>
          );
        })}
      </div>
      {!list.length &&
        (state.busy ? (
          <Loading />
        ) : state.trouble ? (
          <Trouble text={state.trouble} retry={look} />
        ) : (
          <Empty title='Nobody is live' action={{ label: 'Start a Space', run: () => setStarting(true) }}>
            Spaces are live audio conversations. Start one, or look in again later.
          </Empty>
        ))}
      {list.length > 0 && <SimLine>Hosts and speakers are played by Claude.</SimLine>}
      <XDialog open={starting} onClose={() => setStarting(false)} label='Create your Space'>
        <DialogHeader title='Create your Space' onClose={() => setStarting(false)} />
        <form
          className='flex flex-col gap-4 p-4'
          onSubmit={(event) => {
            event.preventDefault();
            const made = hostSpace(title);
            if (typeof made === 'string') return setError(made);
            setStarting(false);
            navigate(`${to.spaces}/${made.id}`);
          }}
        >
          <Field
            label='What do you want to talk about?'
            value={title}
            onText={(text) => (setTitle(text.slice(0, 70)), setError(undefined))}
            counter={70}
            error={error}
          />
          <p className='text-[13px] text-(--x-dim)'>
            Your followers can come in and speak. Just talk: everybody hears you, and you hear them. What is
            said is captioned, too.
          </p>
          <XButton type='submit' look='accent' size='lg' disabled={!title.trim()}>
            Start now
          </XButton>
        </form>
      </XDialog>
    </>
  );
}

const Bars = ({ on }: { on: boolean }): React.JSX.Element => (
  <span aria-hidden className='flex h-3 items-end gap-[2px]'>
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className={cn('w-[3px] rounded-full bg-current', on ? 'h-3 animate-pulse' : 'h-1')}
        style={{ animationDelay: `${i * 180}ms`, height: on ? [8, 12, 6][i] : undefined }}
      />
    ))}
  </span>
);

/** /i/spaces/<id>: inside a room. */
export function Room({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate, close } = useNav();
  const { toast, confirm } = useActions();
  const id = path.split('/')[3]?.split('?')[0] ?? '';
  const space = spaces.use((s) => ({ v: s.byId[id] })).v;
  const { silent, muted } = spaces.use((s) => ({ silent: s.silent, muted: s.muted }));
  const microphone = useMicrophoneLine(muted);
  const { blocked } = mouthState.use();
  const me = useMe();
  const now = useTime(500);
  const [text, setText] = useState('');
  const state = session.use((s) => ({ busy: !!s.busy[`space:${id}`], trouble: s.trouble[`space:${id}`] }));
  const end = useRef<HTMLDivElement>(null);
  const live = !!space && isLive(space, now);
  const said = space?.lines.filter(({ at }) => at <= now) ?? [];
  const count = said.length;

  useEffect(() => {
    if (live && me) joinSpace(id);
  }, [id, live, me]);
  useEffect(() => {
    const box = end.current?.parentElement;
    box?.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [count]);

  if (!space || !live)
    return (
      <>
        <PageHeader title='Space' />
        <Empty
          title='This Space has ended'
          action={{ label: 'More Spaces', run: () => navigate(to.spaces, { replace: true }) }}
        >
          {space ? `“${space.title}” is over. It wasn’t recorded.` : 'It isn’t available any more.'}
        </Empty>
      </>
    );
  const last = said.at(-1);
  const talkingNow = last && now < last.at + speakingTime(last.text) ? last.by : undefined;
  const hosting = isMine(space.hostId);
  const onStage = mayTalk(space);
  const leave = (): void => {
    const go = (): void => {
      leaveSpace();
      navigate(to.spaces, { replace: true });
    };
    if (!hosting) return go();
    confirm({
      title: 'End this Space?',
      text: 'It ends for everybody who is listening.',
      confirm: 'End',
      danger: true,
      run: go
    });
  };
  return (
    <div className='absolute inset-0 flex flex-col'>
      <header className='flex h-[53px] shrink-0 items-center justify-between px-3'>
        <IconButton label='Minimize' onClick={close}>
          <Icon name='chevronDown' />
        </IconButton>
        <span className='flex items-center gap-1'>
          <IconButton
            label={silent ? 'Sound on' : 'Captions only'}
            onClick={() => {
              spaces.set((s) => void (s.silent = !silent));
              if (!silent) hush();
            }}
          >
            <Icon name={silent ? 'soundOff' : 'sound'} />
          </IconButton>
          <button type='button' onClick={leave} className='px-2 font-bold text-(--x-danger)'>
            {hosting ? 'End' : 'Leave'}
          </button>
        </span>
      </header>
      <h1 className='px-5 text-[23px] leading-7 font-extrabold text-balance'>{space.title}</h1>
      <p className='mt-1 flex items-center gap-2 px-5 text-[14px] text-(--x-dim)'>
        <span className='flex items-center gap-1.5 font-bold text-[#7856ff]'>
          <Bars on={!!talkingNow} /> LIVE
        </span>
        {compact(listenersAt(space, now))} listening
      </p>
      <ul className='grid shrink-0 grid-cols-4 gap-x-2 gap-y-4 px-4 py-5'>
        {people(space).map((account) => {
          const speaking = account.id === talkingNow;
          return (
            <li key={account.id} className='flex min-w-0 flex-col items-center text-center'>
              <button
                type='button'
                aria-label={`${account.name}${speaking ? ', speaking' : ''}`}
                onClick={() => navigate(to.profile(account.handle))}
                className={cn(
                  'rounded-full border-[3px] p-[2px] transition-colors',
                  speaking ? 'border-[#7856ff]' : 'border-transparent'
                )}
              >
                <AvatarImage account={account} size={56} />
              </button>
              <span className='mt-1 flex max-w-full items-center gap-0.5 text-[14px] font-bold'>
                <span className='truncate'>{account.name}</span> <NameBadges account={account} />
              </span>
              <span className='text-[13px] text-(--x-dim)'>
                {account.id === space.hostId ? 'Host' : 'Speaker'}
              </span>
            </li>
          );
        })}
        {!onStage && me && (
          <li className='flex min-w-0 flex-col items-center text-center'>
            <span className='rounded-full border-[3px] border-transparent p-[2px]'>
              <AvatarImage account={me} size={56} />
            </span>
            <span className='mt-1 max-w-full truncate text-[14px] font-bold'>You</span>
            <span className='text-[13px] text-(--x-dim)'>
              {space.hand === 'asked' ? 'Requested' : 'Listener'}
            </span>
          </li>
        )}
      </ul>
      <div
        className='no-scrollbar min-h-0 flex-1 overflow-y-auto border-t border-(--x-line) px-5 py-3'
        role='log'
        aria-label='Captions'
      >
        {said.slice(-40).map((line, i, all) => (
          <p key={`${line.at}${line.by}`} className={cn('mb-3', i < all.length - 1 && 'text-(--x-dim)')}>
            <b className='mr-1.5 text-(--x-text)'>{accountById(line.by)?.name}</b>
            {line.text}
          </p>
        ))}
        {onStage && microphone.words && (
          <p className='mb-3 text-(--x-dim)'>
            <b className='mr-1.5 text-(--x-text)'>{me?.name}</b>
            {microphone.words}
          </p>
        )}
        {!said.length &&
          !microphone.words &&
          (state.trouble ? (
            <p className='text-(--x-dim)'>{state.trouble}</p>
          ) : hosting ? (
            <p className='text-(--x-dim)'>
              {space.speakerIds.length
                ? 'You’re live. Say something.'
                : 'You’re live. People need a moment to come in.'}
            </p>
          ) : (
            <Loading />
          ))}
        <div ref={end} />
      </div>
      <div className='shrink-0 border-t border-(--x-line) px-4 py-3'>
        {!onStage && blocked && !silent && (
          <button
            type='button'
            onClick={unlockVoices}
            className='mb-2 min-h-11 w-full text-left text-[14px] font-bold text-[#7856ff]'
          >
            Tap to turn the sound on
          </button>
        )}
        {onStage && (
          <div className='mb-2 flex items-center gap-3 text-[14px] leading-[18px]'>
            <button
              type='button'
              aria-label={muted ? 'Unmute' : 'Mute'}
              aria-pressed={!muted}
              onClick={() => setMuted(!muted)}
              className={cn(
                'relative grid size-11 shrink-0 place-items-center rounded-full border border-[#7856ff]',
                muted ? 'text-[#7856ff]' : 'bg-[#7856ff] text-white'
              )}
            >
              <Icon name='mic' />
              {muted && <span aria-hidden className='absolute h-7 w-0.5 rotate-45 rounded-full bg-current' />}
            </button>
            {microphone.onTap ? (
              <button
                type='button'
                onClick={microphone.onTap}
                className='min-h-11 text-left font-bold text-[#7856ff]'
              >
                {microphone.text}
              </button>
            ) : (
              <p role='status' className='text-(--x-dim)'>
                {microphone.text}
              </p>
            )}
          </div>
        )}
        {onStage ? (
          <form
            className='flex items-center gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              speak(id, text);
              setText('');
            }}
          >
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-label='Say something'
              placeholder='Or type it'
              maxLength={500}
              className='h-11 min-w-0 flex-1 rounded-full bg-(--x-field) px-4 outline-none placeholder:text-(--x-dim)'
            />
            <button
              type='submit'
              aria-label='Speak'
              disabled={!text.trim()}
              className='grid size-11 place-items-center rounded-full bg-[#7856ff] text-white disabled:opacity-50'
            >
              <Icon name='up' />
            </button>
          </form>
        ) : (
          <div className='flex items-center justify-between'>
            <button
              type='button'
              disabled={space.hand === 'asked'}
              onClick={() => {
                raiseHand(id);
                toast('Request sent to the host.');
              }}
              className='flex items-center gap-2 font-bold disabled:text-(--x-dim)'
            >
              <span className='grid size-11 place-items-center rounded-full border border-[#7856ff] text-[#7856ff]'>
                <Icon name='mic' />
              </span>
              {space.hand === 'asked'
                ? 'Waiting for the host'
                : space.hand === 'passed'
                  ? 'Not now. Ask again'
                  : 'Request to speak'}
            </button>
            <IconButton
              label='Post about this Space'
              onClick={() =>
                navigate(
                  to.compose({
                    text: `Listening to “${space.title}” by @${accountById(space.hostId)?.handle}`
                  })
                )
              }
            >
              <Icon name='compose' />
            </IconButton>
          </div>
        )}
        <p className='mt-2 text-center text-[12px] text-(--x-dim)'>
          Everybody else here is played by Claude. Captions are what they say.
        </p>
      </div>
    </div>
  );
}
