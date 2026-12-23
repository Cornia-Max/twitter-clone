import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Check, ChevronRight } from 'lucide-react';
import { useMe } from '../../engine/me';
import { isCode } from '../../engine/loading/need';
import { makeLoadable, mayCommit, saveMade, stopMaking, useJob } from '../../engine/loading/work';
import { A, btn, btnDark, Busy, input, line, mono, Notice } from '../kit';
import type { Job, MadeFile, Result, Stage } from '../../engine/loading/work';
import type { RepoView } from '../repo/view';

const STEPS: [Stage, (job: Job) => string][] = [
  ['opening', () => 'Starting Python on this device'],
  ['reading', () => 'Opening the weights'],
  ['writing', ({ reads }) => `Claude reads ${reads ?? 'the code'} and writes what is missing`],
  ['trying', () => 'Loading the weights with it and asking the model something']
];

/** Real seconds since this step began. Python and Claude take as long as they take. */
function Seconds({ since }: { since: number }): React.JSX.Element {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const beat = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(beat);
  }, []);
  return (
    <span className='text-gray-400 tabular-nums'>{Math.max(0, Math.round((now - since) / 1000))} s</span>
  );
}

const Log = ({ text }: { text: string }): React.JSX.Element | null =>
  text.trim() ? (
    <details className='mt-3 text-xs text-gray-500'>
      <summary className='cursor-pointer py-1'>Log</summary>
      <pre
        className={cn(
          mono,
          'mt-1 max-h-60 overflow-auto rounded-lg bg-gray-50 p-3 whitespace-pre-wrap dark:bg-gray-900'
        )}
      >
        {text.trim()}
      </pre>
    </details>
  ) : null;

function Working({ job }: { job: Job }): React.JSX.Element {
  const at = STEPS.findIndex(([stage]) => stage === job.stage);
  return (
    <div>
      <ul className='space-y-2 text-sm' aria-live='polite'>
        {STEPS.map(([stage, text], i) =>
          i > at ? null : (
            <li key={stage} className='flex items-start gap-2'>
              <span className='mt-0.5 flex size-4 shrink-0 items-center justify-center'>
                {i < at ? <Check size={14} className='text-green-600' /> : <Busy size={14} />}
              </span>
              <span className={cn('min-w-0 grow break-words', i < at && 'text-gray-400')}>
                {text(job)}
                {i === at && job.tries > 1 && ` (attempt ${job.tries})`}
              </span>
              {i === at && <Seconds since={job.since} />}
            </li>
          )
        )}
      </ul>
      {job.problem && job.tries > 1 && (
        <p className='mt-3 text-xs break-words text-gray-500'>
          The last attempt did not work: {job.problem.trim().split('\n').at(-1)?.slice(0, 220)}
        </p>
      )}
      <Log text={job.log} />
      <button
        type='button'
        className='mt-3 cursor-pointer text-sm text-gray-500 underline'
        onClick={() => stopMaking(job.id)}
      >
        Stop
      </button>
    </div>
  );
}

/** For a repository that holds the weights only. */
function OwnCode({ onCode, why }: { onCode: (texts: string[]) => void; why?: string }): React.JSX.Element {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div>
      <p className='text-sm text-gray-600 dark:text-gray-400'>
        {why && `${why} `}
        Add the training script, or paste it. Claude writes what is missing from it. The script itself is not
        uploaded.
      </p>
      <textarea
        aria-label='Training script'
        value={text}
        rows={6}
        spellCheck={false}
        autoCapitalize='off'
        autoCorrect='off'
        placeholder='import torch…'
        onChange={(event) => setText(event.target.value)}
        className={cn(input, mono, 'mt-3 h-auto border py-2 text-xs leading-relaxed')}
      />
      <input
        ref={picker}
        type='file'
        multiple
        hidden
        accept='.py,.ipynb,.sh,.txt,text/x-python,text/plain'
        onChange={(event) => {
          const picked = [...(event.target.files ?? [])];
          event.target.value = '';
          void Promise.all(picked.map(async (file) => ({ name: file.name, text: await file.text() }))).then(
            (next) => setFiles((before) => [...before, ...next])
          );
        }}
      />
      {files.map(({ name }, i) => (
        <p key={i} className='mt-1 flex items-center gap-2 text-sm'>
          <span className={cn(mono, 'truncate')}>{name}</span>
          <button
            type='button'
            className='cursor-pointer text-gray-500 underline'
            onClick={() => setFiles(files.filter((_, n) => n !== i))}
          >
            Remove
          </button>
        </p>
      ))}
      <div className='mt-3 flex flex-wrap gap-2'>
        <button
          type='button'
          disabled={!text.trim() && !files.length}
          className={cn(btnDark, 'h-10 px-4')}
          onClick={() => onCode([...files.map((file) => file.text), text].filter((one) => one.trim()))}
        >
          Read this code
        </button>
        <button type='button' className={cn(btn, 'h-10 px-4')} onClick={() => picker.current?.click()}>
          Choose a file
        </button>
      </div>
    </div>
  );
}

const sizeOf = (bytes: number): string =>
  bytes < 1000
    ? `${bytes} B`
    : bytes < 1e6
      ? `${(bytes / 1e3).toFixed(1)} kB`
      : `${(bytes / 1e6).toFixed(1)} MB`;

const MadeRow = ({ path, size, text, changed }: MadeFile): React.JSX.Element => (
  <details className={cn('group border-t first:border-t-0', line)}>
    <summary className='flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden'>
      <ChevronRight size={14} className='shrink-0 text-gray-400 group-open:rotate-90' />
      <span className={cn(mono, 'min-w-0 grow truncate text-xs')}>{path}</span>
      <span className='text-xs text-gray-400'>{changed ? 'changed' : 'new'}</span>
      <span className='text-xs text-gray-400 tabular-nums'>{sizeOf(size)}</span>
    </summary>
    <pre
      className={cn(
        mono,
        'max-h-80 overflow-auto bg-gray-50 p-3 text-[.7rem] leading-relaxed dark:bg-gray-900'
      )}
    >
      {text ?? 'The same numbers as in the weights, in a file that can be loaded.'}
    </pre>
  </details>
);

function Measured({ result }: { result: Result }): React.JSX.Element | null {
  const { loss, chance } = result;
  if (loss === undefined || chance === undefined) return null;
  return (
    <p className='mt-2 text-xs text-gray-500'>
      Loss {loss.toFixed(2)} on “{result.sample}”, measured just now. Guessing at random gives{' '}
      {chance.toFixed(2)}.
      {loss > chance * 0.93 &&
        ' So it has learned very little, or its tokenizer was another one than this. Look at the files before you save them.'}
    </p>
  );
}

function Made({ job, result }: { job: Job; result: Result }): React.JSX.Element {
  const mine = mayCommit(job.id);
  const saving = job.stage === 'saving';
  return (
    <div>
      <p className='text-sm font-semibold'>
        {result.kind === 'text'
          ? 'It loads. These are its first words:'
          : 'It loads. This is its first answer:'}
      </p>
      <p className='mt-2 max-h-60 overflow-y-auto rounded-lg bg-gray-50 px-3 py-2 text-sm break-words whitespace-pre-wrap dark:bg-gray-900'>
        <span className='text-gray-400'>{result.prompt}</span>
        {result.kind === 'text' ? '' : '\n'}
        {result.text.replace(/\n{3,}/g, '\n\n').trimEnd()}
      </p>
      <p className='mt-2 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400'>
        <span className='size-1.5 rounded-full bg-green-500' />
        Computed by its own weights, on this device. All {result.tensors} tensors are used.
      </p>
      <Measured result={result} />
      <p className='mt-4 text-sm'>
        Nothing is saved yet. These files would go into the repository, the weights stay as they are:
      </p>
      <div className={cn('mt-2 overflow-hidden rounded-lg border', line)}>
        {result.files.map((file) => (
          <MadeRow key={file.path} {...file} />
        ))}
      </div>
      {job.problem && (
        <Notice tone='red' className='mt-3 break-words whitespace-pre-wrap'>
          <span role='alert'>{job.problem}</span>
        </Notice>
      )}
      <div className='mt-3 flex flex-wrap items-center gap-2'>
        {mine && (
          <button
            type='button'
            disabled={saving}
            className={cn(btnDark, 'h-10 px-4')}
            onClick={() => void saveMade(job.id, false)}
          >
            {saving ? <Busy /> : 'Commit to main'}
          </button>
        )}
        <button
          type='button'
          disabled={saving}
          className={cn(mine ? btn : btnDark, 'h-10 px-4')}
          onClick={() => void saveMade(job.id, true)}
        >
          Open a pull request
        </button>
        <button
          type='button'
          disabled={saving}
          className='cursor-pointer px-2 text-sm text-gray-500 underline'
          onClick={() => stopMaking(job.id)}
        >
          Discard
        </button>
      </div>
    </div>
  );
}

/** In the place of the prompt while nothing says how the model is built: what is missing, and the way to words out of it. */
export function Loadable({
  repo,
  why,
  onBlocked
}: {
  repo: RepoView;
  why: string;
  onBlocked: () => void;
}): React.JSX.Element {
  const me = useMe();
  const { id } = repo;
  const job = useJob(id);
  const [asked, setAsked] = useState(false);
  const code = (repo.record?.files ?? []).filter(isCode).map(({ path }) => path);
  const go = (texts: string[] = []): void => {
    if (!me) return onBlocked();
    setAsked(false);
    void makeLoadable(id, texts);
  };
  const box = (children: React.ReactNode): React.JSX.Element => (
    <div className={cn('rounded-lg border p-3', line)}>{children}</div>
  );
  if (job && /^(opening|reading|writing|trying)$/.test(job.stage)) return box(<Working job={job} />);
  if (job?.result && /^(done|saving)$/.test(job.stage)) return box(<Made job={job} result={job.result} />);
  if (job?.stage === 'saved' && job.pull)
    return box(
      <p className='text-sm'>
        The files are in{' '}
        <A to={job.pull} className='underline'>
          a pull request
        </A>
        . Once it is merged, the model answers here.
      </p>
    );
  if (job?.stage === 'code') return box(<OwnCode onCode={go} why={job.problem} />);
  return box(
    <>
      <p className='text-sm'>{why}</p>
      {job?.stage === 'failed' && (
        <Notice tone='red' className='mt-3 break-words whitespace-pre-wrap'>
          <span role='alert'>{job.problem}</span>
        </Notice>
      )}
      {asked || !code.length ? (
        <div className='mt-3'>
          <OwnCode onCode={go} why={code.length ? undefined : 'The code that built it is not here either.'} />
        </div>
      ) : (
        <>
          <p className='mt-2 text-sm text-gray-600 dark:text-gray-400'>
            Claude can read <span className={cn(mono, 'text-xs')}>{code[0]}</span>
            {code.length > 1 && ` and ${code.length - 1} more`} and write the missing files. They are tried on
            the weights on this device first, and you see them before anything is saved.
          </p>
          <div className='mt-3 flex flex-wrap items-center gap-2'>
            <button type='button' className={cn(btnDark, 'h-10 px-4')} onClick={() => go()}>
              {job?.stage === 'failed' ? 'Try again' : 'Make it loadable'}
            </button>
            <button
              type='button'
              className='cursor-pointer px-2 text-sm text-gray-500 underline'
              onClick={() => setAsked(true)}
            >
              Use other code
            </button>
          </div>
        </>
      )}
      {job?.log && <Log text={job.log} />}
    </>
  );
}
