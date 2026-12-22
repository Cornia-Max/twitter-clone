import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, Languages, RotateCcw, ShieldAlert, Undo2, X } from 'lucide-react';
import { openApp } from '@/os/api';
import { useLongPress } from '@/ui/gestures';
import { change, helper, mayGuess, placeOf, TONES } from '@/world/helper';
import { openAdvice } from './advice-sheet';
import { AutoLine, openAuto } from './auto-sheet';
import { Chip, FADED, FIELD, GapFields, Mark, paperNames, SOFT, Thinking } from './kit';
import { useHelper } from './use-helper';
import type { Answer, HelperApp } from '@/world/helper';

export interface HelperProps {
  app: HelperApp;
  /** Which conversation, as its module knows it. */
  talk: string;
  /** Changes with every new message. */
  version?: unknown;
  /** What stands in the field of the app right now. */
  text: string;
  /** Puts an answer into the field. Sending stays with the app's own button. */
  write: (text: string, papers: string[]) => void;
  /** The app's own colour, as classes: `--ai`, and `--ai-on` for what is written on it. */
  tone: string;
  className?: string;
}

/** Long enough on a message to want to answer it. */
const DWELL = 1200;

/**
 * Three short answers to the newest message, as chips. Written when somebody stays on the message, not when it comes in.
 */
export function AnswerChips({
  onWish,
  roomy,
  warned,
  ...props
}: HelperProps & {
  /** Opens the panel with a wish of one's own. */
  onWish: () => void;
  /** There is room for more than one line of buttons. */
  roomy?: boolean;
  /** The app says itself what is wrong with this message. */
  warned?: boolean;
}): React.JSX.Element | null {
  const { app, talk: ref, version, write, tone, className } = props;
  const on = helper.use((s) => s.on);
  const { talk, suggested, busy, problem, standing, load } = useHelper(app, ref, version);
  const waits = !!talk && !talk.closed && !!talk.lines.length && !talk.lines.at(-1)!.mine;
  const asks = on && waits && !suggested && !problem && !busy;
  useEffect(() => {
    if (!asks || !mayGuess()) return;
    const timer = setTimeout(() => load(), DWELL);
    return () => clearTimeout(timer);
  }, [asks, load, talk?.stamp]);
  if (!on || !talk || talk.closed) return null;
  const more = waits && (
    <>
      {!suggested && !busy && <Chip onClick={() => load()}>Suggest answers</Chip>}
      <Chip onClick={() => openAdvice({ app, talk: ref, write })}>What should I do?</Chip>
      {roomy && !standing && placeOf(app)?.listen && (
        <Chip onClick={() => openAuto(talk)}>Answer for me</Chip>
      )}
    </>
  );
  return (
    <div className={cn('space-y-2', tone, className)}>
      {suggested?.warning && waits && !warned && <Warning text={suggested.warning} />}
      {suggested?.theirs && waits && <Theirs text={suggested.theirs} />}
      {standing && <AutoLine talk={talk} standing={standing} />}
      {(!roomy || (waits && (busy === 'suggest' || suggested))) && (
        <div
          className='no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4'
          aria-label='Suggested answers'
        >
          {!roomy && (
            <Chip aria-label='Help me write' title='Help me write' onClick={onWish}>
              <Mark size={17} />
            </Chip>
          )}
          {waits && busy === 'suggest' && <Thinking text='Writing answers' />}
          {waits &&
            suggested?.answers.map((answer, i) => (
              <AnswerChip
                key={i}
                answer={answer}
                onPick={() => write(answer.text, answer.papers)}
                onHold={() => {
                  write(answer.text, answer.papers);
                  onWish();
                }}
              />
            ))}
          {!roomy && more}
        </div>
      )}
      {roomy && (
        <div className='flex flex-wrap items-center gap-2'>
          <Chip onClick={onWish}>
            <Mark size={16} /> Help me write
          </Chip>
          {more}
        </div>
      )}
      {problem && !busy && <Problem text={problem} again={() => load(true)} />}
    </div>
  );
}

function AnswerChip({
  answer,
  onPick,
  onHold
}: {
  answer: Answer;
  onPick: () => void;
  onHold: () => void;
}): React.JSX.Element {
  const hold = useLongPress(onHold);
  return (
    <span {...hold} className='shrink-0'>
      <Chip strong onClick={onPick} title={answer.text}>
        {answer.label}
      </Chip>
    </span>
  );
}

const Warning = ({ text }: { text: string }): React.JSX.Element => (
  <p
    role='alert'
    className='flex items-start gap-2 rounded-xl bg-[#b3261e]/12 px-3 py-2 text-[14px] leading-5'
  >
    <ShieldAlert size={17} className='mt-0.5 shrink-0 text-[#d93025]' aria-hidden />
    {text}
  </p>
);
const Theirs = ({ text }: { text: string }): React.JSX.Element => (
  <p className={cn('flex items-start gap-2 rounded-xl px-3 py-2 text-[14px] leading-5', SOFT)}>
    <Languages size={16} className='mt-0.5 shrink-0 text-(--ai)' aria-hidden />
    <span className='line-clamp-6'>{text}</span>
  </p>
);
function Problem({ text, again }: { text: string; again: () => void }): React.JSX.Element {
  const settings = /Settings/.test(text);
  return (
    <p role='alert' className='flex items-center gap-2 text-[13.5px]'>
      <span className='min-w-0 flex-1'>{text}</span>
      <Chip className='h-8!' onClick={settings ? () => openApp('settings', '/claude') : again}>
        {settings ? 'Open Settings' : 'Try again'}
      </Chip>
    </p>
  );
}

/** Everything the assistant can do with the text in the field. Sits right above it. */
export function HelperPanel({
  onClose,
  focus,
  ...props
}: HelperProps & {
  onClose: () => void;
  /** The cursor goes into the wish: the player came here to say something. */
  focus?: boolean;
}): React.JSX.Element {
  const { app, talk: ref, version, text, write, tone, className } = props;
  const { talk, suggested, busy, problem, standing, load } = useHelper(app, ref, version);
  const [wish, setWish] = useState('');
  const [past, setPast] = useState<string[]>([]);
  const [last, setLast] = useState<Answer>();
  const field = useRef<HTMLInputElement>(null);
  const waits = !!talk && !talk.closed && !!talk.lines.length && !talk.lines.at(-1)!.mine;

  useEffect(() => {
    if (waits && !suggested && !busy && !problem) load();
  }, [waits, suggested, busy, problem, load]);
  useEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);

  const put = (answer: Answer): void => {
    setPast((all) => [...all.slice(-12), text]);
    setLast(answer);
    write(answer.text, answer.papers);
  };
  const ask = async (words: string): Promise<void> => {
    if (!words.trim() || busy) return;
    const answer = await change(app, ref, words, text);
    if (!answer) return;
    put(answer);
    setWish('');
  };
  const written = !!text.trim();
  // What it means only as long as it still says that.
  const shown = last && last.text.trim() === text.trim() ? last : undefined;

  return (
    <section
      aria-label='Writing help'
      className={cn('space-y-2.5', tone, className)}
      // A composer that sends on Ctrl+Enter must not send because of a wish.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className='flex items-center gap-2 text-[14px] font-medium'>
        <span className='text-(--ai)'>
          <Mark />
        </span>
        <span className='min-w-0 flex-1 truncate'>
          {talk?.lines.length && !talk.closed ? `Answer ${talk.with}` : 'Help me write'}
        </span>
        <button
          type='button'
          aria-label='Close writing help'
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClose}
          className='-my-1 -mr-2 grid size-9 place-items-center rounded-full'
        >
          <X size={18} className={FADED} />
        </button>
      </div>
      {(talk?.warning ?? suggested?.warning) && <Warning text={(talk?.warning ?? suggested?.warning)!} />}
      {waits && suggested?.theirs && <Theirs text={suggested.theirs} />}
      {standing && talk && <AutoLine talk={talk} standing={standing} />}
      {(waits || busy) && (
        <div className='no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4'>
          {busy && busy !== 'advise' ? (
            <Thinking text={busy === 'change' ? 'Writing' : 'Writing three answers'} />
          ) : (
            waits &&
            suggested?.answers.map((answer, i) => (
              <Chip key={i} strong title={answer.text} onClick={() => put(answer)}>
                {answer.label}
              </Chip>
            ))
          )}
          {waits && suggested && !busy && (
            <Chip aria-label='Three other answers' title='Three other answers' onClick={() => load(true)}>
              <RotateCcw size={16} />
            </Chip>
          )}
        </div>
      )}
      {problem && !busy && <Problem text={problem} again={() => (wish ? void ask(wish) : load(true))} />}
      <form
        className='flex items-center gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void ask(wish);
        }}
      >
        <input
          ref={field}
          value={wish}
          onChange={({ target }) => setWish(target.value)}
          aria-label={written ? 'What to change' : 'What do you want to say?'}
          placeholder={written ? 'Change it: say no but friendly' : 'In your words: no too expensive'}
          enterKeyHint='go'
          className={FIELD}
        />
        <button
          type='submit'
          aria-label='Write it'
          disabled={!wish.trim() || !!busy}
          className='grid size-11 shrink-0 place-items-center rounded-full bg-(--ai) text-(--ai-on) disabled:opacity-35'
        >
          <ArrowUp size={20} />
        </button>
      </form>
      <GapFields text={text} write={(next) => put({ label: '', text: next, papers: [] })} />
      {shown?.means && (
        <p className={cn('text-[13.5px] leading-5', FADED)}>
          <span className='font-medium'>In English:</span> {shown.means}
        </p>
      )}
      {!!shown?.papers.length && (
        <p className={cn('text-[13.5px]', FADED)}>Goes along: {paperNames(shown.papers)}</p>
      )}
      <div className='no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4'>
        {past.length > 0 && (
          <Chip
            onClick={() => {
              write(past.at(-1)!, []);
              setPast((all) => all.slice(0, -1));
              setLast(undefined);
            }}
          >
            <Undo2 size={16} /> Undo
          </Chip>
        )}
        {written &&
          (Object.keys(TONES) as (keyof typeof TONES)[]).map((tone) => (
            <Chip key={tone} disabled={!!busy} onClick={() => void ask(TONES[tone])}>
              {tone}
            </Chip>
          ))}
        {!!talk?.lines.length && !talk.closed && (
          <Chip
            onClick={() =>
              openAdvice({ app, talk: ref, write: (next, papers) => put({ label: '', text: next, papers }) })
            }
          >
            What should I do?
          </Chip>
        )}
        {waits && !standing && placeOf(app)?.listen && (
          <Chip onClick={() => openAuto(talk)}>Answer for me</Chip>
        )}
      </div>
    </section>
  );
}
