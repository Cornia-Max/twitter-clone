import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { ArrowLeft, ArrowRight, Copy, Equal, ThumbsDown } from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { arena, begin, goOn, halt, isOpen, retry, sideKey, typing, vote } from '../../engine/arena';
import { leaderboard } from '../../engine/race/board';
import { modelById } from '../../engine/race/state';
import { Button, ModelName } from './kit';
import { PromptBox } from './prompt';
import type { Match, Trouble, Vote } from '../../engine/arena';

const TROUBLE: Record<Trouble, string> = {
  no_key: "The arena needs a working Claude API key to write answers. Check yours in the phone's settings.",
  budget: 'The daily budget for Claude is used up, or the API account has no credit left.',
  refused: 'This model does not answer that.',
  network: 'The connection was lost.',
  stopped: 'Stopped.'
};
const CHOICES: { id: Vote; name: string; Icon: typeof Equal }[] = [
  { id: 'left', name: 'Left is Better', Icon: ArrowLeft },
  { id: 'tie', name: "It's a tie", Icon: Equal },
  { id: 'bad', name: 'Both are bad', Icon: ThumbsDown },
  { id: 'right', name: 'Right is Better', Icon: ArrowRight }
];

function ReplyCard({ match, round, side }: { match: Match; round: number; side: number }): React.JSX.Element {
  const last = round === match.rounds.length - 1;
  const live = typing.use((s) => (last ? s.text[sideKey(match.id, side)] : undefined));
  const reply = match.rounds[round].replies[side];
  const model = modelById(match.models[side]);
  const open = isOpen(match);
  const won = match.vote && (match.vote === 'left' ? side === 0 : match.vote === 'right' && side === 1);
  const text = reply?.text ?? live ?? '';
  const row =
    open && model && last && round === 0
      ? leaderboard().find((entry) => entry.model.id === model.id)
      : undefined;
  return (
    <section
      aria-label={open && model ? model.name : `Assistant ${'AB'[side]}`}
      className={cn(
        'flex min-w-0 flex-col rounded-2xl border bg-(--box)',
        won ? 'border-(--win) ring-1 ring-(--win)' : 'border-(--line)'
      )}
    >
      <header className='flex h-11 items-center gap-2 border-b border-(--line) pr-1.5 pl-4 font-medium'>
        <span className='min-w-0 flex-1 truncate'>
          {open && model ? <ModelName model={model} /> : `Assistant ${'AB'[side]}`}
        </span>
        {row && (
          <span className='shrink-0 text-xs font-normal text-(--soft)'>
            #{row.rank} · {row.elo}
          </span>
        )}
        <Button
          look='bare'
          aria-label='Copy'
          className='h-8! px-2!'
          disabled={!reply?.text}
          onClick={() =>
            void copyText(reply?.text ?? '').then((ok) =>
              toast(ok ? 'Copied' : 'Copying is not allowed here')
            )
          }
        >
          <Copy size={15} strokeWidth={1.7} />
        </Button>
      </header>
      <div className='min-w-0 flex-1 px-4 py-3.5 text-[15px] leading-6'>
        {text && <Markdown text={text} />}
        {!reply &&
          (live === undefined ? (
            <p className='text-(--soft)'>
              No answer arrived.{' '}
              <button
                type='button'
                className='cursor-pointer text-(--link) hover:underline'
                onClick={() => retry(match.id)}
              >
                Ask again
              </button>
            </p>
          ) : (
            <Spinner size={16} className='mt-1 text-(--faint)' />
          ))}
        {reply?.failed && (
          <div role='alert' className='mt-1 text-(--soft)'>
            <p>{TROUBLE[reply.failed]}</p>
            <div className='mt-2 flex gap-2'>
              {(reply.failed === 'no_key' || reply.failed === 'budget') && (
                <Button className='h-8!' onClick={() => openApp('settings', '/claude')}>
                  Open Settings
                </Button>
              )}
              {last && reply.failed !== 'refused' && (
                <Button className='h-8!' onClick={() => retry(match.id)}>
                  Ask again
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function MatchPage({ id, go }: { id: string; go: (to: string) => void }): React.JSX.Element {
  const match = arena.use((s) => s.matches[id]);
  const busy = typing.use((s) =>
    Boolean(match?.models.some((_, side) => s.text[sideKey(id, side)] !== undefined))
  );
  const end = useRef<HTMLDivElement>(null);
  const rounds = match?.rounds.length ?? 0;
  useEffect(() => {
    if (rounds > 1) end.current?.scrollIntoView({ block: 'end' });
  }, [rounds]);
  if (!match)
    return (
      <div className='grid flex-1 place-content-center justify-items-center gap-4 p-6'>
        <p className='text-[16px] font-medium'>This comparison does not exist.</p>
        <Button onClick={() => go('/')}>New Chat</Button>
      </div>
    );
  const two = match.models.length > 1;
  const answered = match.rounds.at(-1)?.replies.every((reply) => reply && (!reply.failed || reply.text));
  return (
    <>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4'>
        <div className={cn('mx-auto grid gap-5 pt-4 pb-8', two ? 'max-w-[1160px]' : 'max-w-[760px]')}>
          {match.rounds.map(({ prompt }, round) => (
            <div key={round} className='grid min-w-0 gap-4'>
              <p className='max-w-[80%] justify-self-end rounded-2xl bg-(--select) px-4 py-2.5 text-[15px] leading-6 wrap-anywhere whitespace-pre-wrap'>
                {prompt}
              </p>
              <div
                className={cn(
                  'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3',
                  two && '@2xl/app:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'
                )}
              >
                {match.models.map((_, side) => (
                  <ReplyCard key={side} match={match} round={round} side={side} />
                ))}
              </div>
            </div>
          ))}
          {two && answered && !busy && !match.vote && (
            <div role='group' aria-label='Vote' className='flex flex-wrap justify-center gap-2'>
              {CHOICES.map(({ id: choice, name, Icon }) => (
                <Button key={choice} className='h-10!' onClick={() => vote(id, choice)}>
                  {choice !== 'right' && <Icon size={16} strokeWidth={1.7} />} {name}{' '}
                  {choice === 'right' && <Icon size={16} strokeWidth={1.7} />}
                </Button>
              ))}
            </div>
          )}
          {match.vote && (
            <div className='flex flex-wrap items-center justify-center gap-3 text-(--soft)'>
              <span>
                {
                  {
                    left: 'You chose the left answer.',
                    right: 'You chose the right answer.',
                    tie: 'You called it a tie.',
                    bad: 'You found both bad.'
                  }[match.vote]
                }
              </span>
              <Button
                onClick={() =>
                  go(match.mode === 'battle' ? `/c/${begin('battle', match.rounds[0].prompt)}` : '/')
                }
              >
                {match.mode === 'battle' ? 'Same question, new models' : 'New Chat'}
              </Button>
              <Button look='bare' onClick={() => go('/leaderboard/text')}>
                See the leaderboard
              </Button>
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className='shrink-0 px-4 pb-3'>
        <div className='mx-auto max-w-[760px]'>
          <PromptBox
            placeholder='Ask followup…'
            busy={busy}
            onStop={() => halt(id)}
            onSend={(text) => goOn(id, text)}
          />
          <p className='pt-2 text-center text-xs leading-4 text-(--faint)'>
            Written by Claude in the manner of each model. None of these companies&apos; real models are used.
            Answers may be wrong.
          </p>
        </div>
      </div>
    </>
  );
}
