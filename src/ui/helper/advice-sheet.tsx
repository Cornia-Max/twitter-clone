import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Check, ShieldAlert } from 'lucide-react';
import { openSheet, toast } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { advise, atWork, bracketsIn, helper, keyOf, readTalk, stepsOf, take } from '@/world/helper';
import { Chip, FADED, GapFields, Mark, paperNames, PHONE, SOFT, Thinking } from './kit';
import type { Course, HelperApp, Talk } from '@/world/helper';

interface Input {
  app: HelperApp;
  talk: string;
  /** Puts an answer into the open field. Without it the conversation is opened. */
  write?: (text: string, papers: string[]) => void;
}

const SURE = {
  sure: 'I am sure about this.',
  leaning: 'I lean this way, not more.',
  guess: 'This is a guess.'
};

function Option({
  course,
  index,
  best,
  input,
  talk,
  done,
  close
}: {
  course: Course;
  index: number;
  best: boolean;
  input: Input;
  talk: Talk | undefined;
  done?: string;
  close: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(course.answer?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const step =
    course.step === 'answer' ? undefined : talk && stepsOf(talk).find(({ id }) => id === course.step);
  const gap = course.step === 'answer' && bracketsIn(text).length > 0;
  const papers = course.answer?.papers ?? [];
  const run = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      const said = await take(input.app, input.talk, index, text);
      close();
      if (said) toast(said);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work.');
      setBusy(false);
    }
  };
  const [editing, setEditing] = useState(false);
  // Where the sheet stands over a field, the words go there; elsewhere they are changed right here.
  const edit = (): void => {
    if (!input.write) return setEditing(true);
    close();
    input.write(text, papers);
  };
  return (
    <li className={cn('rounded-2xl p-4', SOFT, best && 'ring-2 ring-(--ai)')}>
      {best && <p className='pb-1 text-[13px] font-medium text-(--ai)'>I would do this</p>}
      <h3 className='text-[16px] leading-[22px] font-medium'>{course.title}</h3>
      <p className={cn('pt-1 text-[14px] leading-5', FADED)}>{course.follows}</p>
      {editing && (
        <textarea
          autoFocus
          aria-label='Your answer'
          value={text}
          onChange={({ target }) => setText(target.value)}
          className='mt-3 field-sizing-content min-h-24 w-full resize-none rounded-2xl border border-(--ai) bg-transparent px-4 py-3 text-[16px] leading-6 outline-none'
        />
      )}
      {text && !editing && (
        <blockquote className='mt-3 border-l-2 border-(--ai) pl-3 text-[14px] leading-5 whitespace-pre-wrap'>
          {text}
        </blockquote>
      )}
      {text && course.answer?.means && text === course.answer.text && (
        <p className={cn('pt-2 text-[13.5px] leading-5', FADED)}>In English: {course.answer.means}</p>
      )}
      {!!papers.length && <p className={cn('pt-2 text-[13.5px]', FADED)}>Goes along: {paperNames(papers)}</p>}
      {text && (
        <div className='pt-3 empty:hidden'>
          <GapFields all text={text} write={setText} />
        </div>
      )}
      {problem && (
        <p role='alert' className='pt-2 text-[14px] text-[#d93025]'>
          {problem}
        </p>
      )}
      {done === course.title ? (
        <p className='flex items-center gap-1.5 pt-3 text-[14px] font-medium'>
          <Check size={17} /> Done
        </p>
      ) : (
        <div className='flex flex-wrap items-center gap-2 pt-3'>
          <button
            type='button'
            disabled={
              busy || gap || (course.step === 'answer' && !text.trim()) || (course.step !== 'answer' && !step)
            }
            onClick={() => void run()}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-full px-4 py-2 text-left text-[14px] leading-tight font-medium disabled:opacity-40',
              best ? 'bg-(--ai) text-(--ai-on)' : 'border border-(--ai) text-(--ai)'
            )}
          >
            {busy && <Spinner size={15} />}
            {course.step === 'answer' ? 'Send this answer' : (step?.label ?? 'Not possible any more')}
          </button>
          {text && !editing && (input.write || course.step === 'answer') && (
            <Chip onClick={edit}>{course.step === 'answer' ? 'Change it first' : 'Write this too'}</Chip>
          )}
        </div>
      )}
    </li>
  );
}

function AdviceSheet({ input, close }: { input: Input; close: () => void }): React.JSX.Element {
  const { app, talk: ref } = input;
  const key = keyOf({ app, ref });
  const [talk, setTalk] = useState<Talk>();
  const kept = helper.use((s) => s.advice[key]);
  const { busy, problem } = atWork.use((s) => ({ busy: s.busy[key], problem: s.problem[key] }));
  const advice = kept && kept.stamp === talk?.stamp ? kept : undefined;
  useEffect(() => {
    void readTalk(app, ref).then(setTalk);
    void advise(app, ref);
  }, [app, ref]);
  return (
    <div className={cn('px-5 pt-1 pb-6', PHONE)}>
      <h2 className='flex items-center gap-2 pb-3 text-[20px] font-medium'>
        <span className='text-(--ai)'>
          <Mark size={20} />
        </span>
        What should I do?
      </h2>
      {!advice && !problem && (
        <div className='space-y-3 pb-2'>
          <Thinking text={talk ? `Thinking about ${talk.with}` : 'Reading'} />
          {[72, 96, 96].map((height, i) => (
            <div key={i} className={cn('animate-pulse rounded-2xl', SOFT)} style={{ height }} />
          ))}
        </div>
      )}
      {!advice && problem && !busy && (
        <div className='space-y-3'>
          <p role='alert' className='text-[15px]'>
            {problem}
          </p>
          <Chip onClick={() => void advise(app, ref, true)}>Try again</Chip>
        </div>
      )}
      {advice && (
        <>
          {advice.warning && (
            <p
              role='alert'
              className='mb-3 flex items-start gap-2 rounded-xl bg-[#b3261e]/12 px-3 py-2.5 text-[14px] leading-5'
            >
              <ShieldAlert size={18} className='mt-0.5 shrink-0 text-[#d93025]' aria-hidden />
              {advice.warning}
            </p>
          )}
          <dl className='space-y-3 pb-4 text-[15px] leading-[21px]'>
            <div>
              <dt className={cn('text-[13px]', FADED)}>What they want</dt>
              <dd>{advice.wants}</dd>
            </div>
            <div>
              <dt className={cn('text-[13px]', FADED)}>What is at stake</dt>
              <dd>{advice.stake}</dd>
            </div>
          </dl>
          <ul className='space-y-3'>
            {advice.courses.map((course, i) => (
              <Option
                key={`${advice.at}:${i}`}
                course={course}
                index={i}
                best={i === advice.best}
                input={input}
                talk={talk}
                done={advice.done}
                close={close}
              />
            ))}
          </ul>
          <div className='space-y-1.5 pt-4 text-[14px] leading-5'>
            <p>{advice.why}</p>
            <p className={FADED}>
              {SURE[advice.sure]} {advice.unknown}
            </p>
          </div>
          <div className='pt-4'>
            <Chip disabled={!!busy} onClick={() => void advise(app, ref, true)}>
              {busy ? 'Thinking again' : 'Think again'}
            </Chip>
          </div>
        </>
      )}
    </div>
  );
}

/** What the other side wants, what is at stake, what is open and which of it to take. Nothing is done without a tap. */
export const openAdvice = (input: Input): void =>
  void openSheet<void>((close) => <AdviceSheet input={input} close={() => close()} />);
