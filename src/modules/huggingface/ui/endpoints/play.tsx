import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { ModelError } from '../../engine/endpoints/runner';
import { btn, Busy, Drop, Icon, input, line, mono, Notice } from '../kit';
import type { Answerer } from '../../engine/endpoints/kinds';
import type { Bench } from '../../engine/endpoints/try';
import type { Turn } from '../../engine/endpoints/play';

/** Who really answers. It stands wherever an answer can appear. */
export function WhoAnswers({ kind }: { kind: Answerer['kind'] }): React.JSX.Element | null {
  if (kind === 'empty') return null;
  return (
    <p className='flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400'>
      {kind === 'played' ? (
        <>
          <SimMark provenance='simulated' />
          Played by Claude. The real model did not run.
        </>
      ) : (
        <>
          <span className='size-1.5 rounded-full bg-green-500' />
          Computed by its own weights, on this device.
        </>
      )}
    </p>
  );
}

/** The examples the real Hub offers when a card brings none. */
const EXAMPLES: Record<string, string[]> = {
  chat: [
    'Hi, what can you help me with?',
    'What is the capital of France?',
    'Write a short poem about the sea.'
  ],
  'text-generation': [
    'My name is Julien and I like to',
    'Once upon a time,',
    'I like traveling by train because'
  ],
  'text-classification': ['I like you. I love you', 'This was the worst film I have seen in years.'],
  'zero-shot-classification': [
    'I have a problem with my iphone that needs to be resolved asap!!',
    'Last week I upgraded my iOS version and ever since then my phone has been overheating.'
  ],
  summarization: [
    'The tower is 324 metres (1,063 ft) tall, about the same height as an 81-storey building, and the tallest structure in Paris. Its base is square, measuring 125 metres (410 ft) on each side. During its construction, the Eiffel Tower surpassed the Washington Monument to become the tallest man-made structure in the world, a title it held for 41 years until the Chrysler Building in New York City was finished in 1930.'
  ],
  translation: ['My name is Wolfgang and I live in Berlin', 'My name is Sarah and I live in London'],
  'question-answering': ['Where do I live?']
};
const CONTEXT = 'My name is Wolfgang and I live in Berlin';
const LABELS = 'mobile, website, billing, account access';

export interface PlaygroundProps {
  model: Answerer;
  /** Null: somebody has to sign in first, and `onBlocked` takes them there. */
  bench: Bench | null;
  onBlocked?: () => void;
  onProblem?: (text: string) => void;
  examples?: string[];
  tall?: boolean;
  /** Conversations survive a look at another page. */
  id: string;
}

interface Said extends Turn {
  failed?: boolean;
}
const talks = new Map<string, Said[]>();

const problemOf = (error: unknown): { status: number; text: string } => ({
  status: error instanceof ModelError ? error.status : 500,
  text: error instanceof Error ? error.message : String(error)
});

const Problem = ({ status, text }: { status: number; text: string }): React.JSX.Element => (
  <Notice
    tone={status === 402 || status === 503 ? 'yellow' : 'red'}
    className='mt-2 break-words whitespace-pre-wrap'
  >
    <span role='alert'>{text}</span>
  </Notice>
);

export function Playground(props: PlaygroundProps): React.JSX.Element {
  return props.model.chat ? <Chat {...props} /> : <Form {...props} />;
}

const ExamplesMenu = ({
  list,
  onPick
}: {
  list: string[];
  onPick: (text: string) => void;
}): React.JSX.Element => (
  <Drop
    label='Examples'
    align='end'
    className='max-w-72'
    items={list.map((text) => ({
      label: text.length > 70 ? `${text.slice(0, 68)}…` : text,
      onSelect: () => onPick(text)
    }))}
    trigger={
      <button
        type='button'
        className={cn(
          'flex h-7 cursor-pointer items-center rounded-lg border px-2.5 text-sm hover:shadow-inner',
          line
        )}
      >
        Examples
        <Icon name='caret' className='ml-2 text-xs text-gray-500' />
      </button>
    }
  />
);

/** The first answer takes as long as the device needs to start Python and read the weights. */
function Waited(): React.JSX.Element {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{`Loading the weights and computing…${seconds > 4 ? ` ${seconds} s` : ''}`}</>;
}

/** Real seconds, whatever the clock of this world does. */
const stopwatch = (): number => performance.now();

function Chat({
  model,
  bench,
  onBlocked,
  onProblem,
  examples,
  tall,
  id
}: PlaygroundProps): React.JSX.Element {
  const [turns, setTurns] = useState<Said[]>(talks.get(id) ?? []);
  const [draft, setDraft] = useState('');
  const [writing, setWriting] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ status: number; text: string } | null>(null);
  const [speed, setSpeed] = useState('');
  const stopper = useRef<AbortController>(null);
  const pane = useRef<HTMLDivElement>(null);

  useEffect(() => void talks.set(id, turns), [id, turns]);
  useEffect(() => () => stopper.current?.abort(), []);
  // New browsers return a promise here, which React would take for a clean-up.
  useEffect(() => void pane.current?.scrollTo(0, pane.current.scrollHeight), [turns, writing, problem]);

  const send = async (text: string): Promise<void> => {
    const said = text.trim();
    if (!said || writing !== null) return;
    if (!bench) return onBlocked?.();
    const next: Said[] = [...turns, { role: 'user', content: said }];
    setTurns(next);
    setDraft('');
    setProblem(null);
    setSpeed('');
    setWriting('');
    const control = new AbortController();
    stopper.current = control;
    const began = stopwatch();
    let got = '';
    try {
      const done = await bench.chat(
        next.map(({ role, content }) => ({ role, content })),
        {
          signal: control.signal,
          onText: (delta) => {
            got += delta;
            setWriting(got);
          }
        }
      );
      const seconds = (stopwatch() - began) / 1000;
      setTurns([...next, { role: 'assistant', content: done.text || got || '(empty answer)' }]);
      setSpeed(`${done.tokensOut} tokens in ${seconds.toFixed(1)} s`);
    } catch (error) {
      if (got) setTurns([...next, { role: 'assistant', content: got }]);
      else {
        setTurns(turns);
        setDraft(said);
      }
      if (!control.signal.aborted) {
        const said = problemOf(error);
        setProblem(said);
        onProblem?.(said.text);
      }
    } finally {
      setWriting(null);
    }
  };

  return (
    <div>
      <div
        className={cn(
          'flex flex-col overflow-hidden rounded-lg border bg-white shadow-xs dark:bg-[#0b0f19]',
          line
        )}
      >
        <div
          ref={pane}
          role='log'
          aria-label='Conversation'
          className={cn('flex flex-col gap-3 overflow-y-auto p-3', tall ? 'h-[min(60vh,560px)]' : 'h-56')}
        >
          {!turns.length && writing === null && (
            <div className='m-auto w-full max-w-sm space-y-1.5 text-center'>
              <p className='mb-2 text-sm text-gray-400'>{`Ask ${model.id.split('/').at(-1)} something`}</p>
              {(examples ?? EXAMPLES.chat).slice(0, 3).map((text) => (
                <button
                  key={text}
                  type='button'
                  onClick={() => void send(text)}
                  className={cn(
                    'block w-full cursor-pointer truncate rounded-lg border px-3 py-1.5 text-sm text-gray-600 hover:shadow-inner dark:text-gray-300',
                    line
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          {turns.map((turn, i) => (
            <Bubble key={i} turn={turn} />
          ))}
          {writing !== null &&
            (writing ? (
              <Bubble turn={{ role: 'assistant', content: writing }} />
            ) : (
              <span className='flex items-center gap-2 text-sm text-gray-400'>
                <Busy size={14} />
                {model.kind === 'computes' && <Waited />}
              </span>
            ))}
        </div>
        <form
          className={cn('flex items-end border-t', line)}
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <textarea
            aria-label='Your message'
            placeholder='Your sentence here...'
            value={draft}
            rows={Math.min(5, draft.split('\n').length)}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send(draft);
            }}
            className='min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none placeholder:text-gray-400 dark:placeholder:text-gray-600'
          />
          {writing === null ? (
            <button type='submit' disabled={!draft.trim()} className={cn(btn, 'm-1 h-8')}>
              Send
            </button>
          ) : (
            <button type='button' className={cn(btn, 'm-1 h-8')} onClick={() => stopper.current?.abort()}>
              Stop
            </button>
          )}
        </form>
      </div>
      {problem && <Problem {...problem} />}
      <div className='mt-2 flex min-h-5 items-center justify-between gap-3'>
        <WhoAnswers kind={model.kind} />
        <span className='flex shrink-0 items-center gap-3 text-xs text-gray-400'>
          {speed}
          {turns.length > 0 && writing === null && (
            <button
              type='button'
              className='cursor-pointer hover:text-gray-700 dark:hover:text-gray-200'
              onClick={() => {
                setTurns([]);
                setProblem(null);
                setSpeed('');
              }}
            >
              Reset
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

const Bubble = ({ turn }: { turn: Said }): React.JSX.Element =>
  turn.role === 'user' ? (
    <p className='ml-auto max-w-[85%] rounded-xl bg-blue-600 px-3 py-1.5 text-[.95rem] break-words whitespace-pre-wrap text-white'>
      {turn.content}
    </p>
  ) : (
    <div className='max-w-full min-w-0 rounded-xl bg-gray-100 px-3 py-1.5 text-[.95rem] break-words dark:bg-gray-800 [&_pre]:overflow-x-auto [&_pre]:text-xs'>
      <Markdown text={turn.content} />
    </div>
  );

type Score = { label: string; score: number };
const scoresIn = (value: unknown): Score[] | null => {
  const first: unknown = Array.isArray(value) && Array.isArray(value[0]) ? value[0] : value;
  // A handler of one's own often returns only the best label.
  const list = Array.isArray(first) ? (first as unknown[]) : [first];
  return list.length > 0 &&
    list.every((one) => typeof one === 'object' && one && 'score' in one && 'label' in one)
    ? (list as Score[])
    : null;
};
const textIn = (value: unknown): string | null => {
  const one: unknown = Array.isArray(value) ? value[0] : value;
  if (typeof one !== 'object' || !one) return null;
  const found = one as Record<string, unknown>;
  const text = found.generated_text ?? found.summary_text ?? found.translation_text ?? found.answer;
  return typeof text === 'string' ? text : null;
};

const asRequest = (text: string): string => JSON.stringify({ inputs: text }, null, 2);
const inputOf = (request: string): string => {
  try {
    const { inputs } = JSON.parse(request) as { inputs?: unknown };
    return typeof inputs === 'string' ? inputs : '';
  } catch {
    return '';
  }
};

/** A handler.py takes what its author decided. A card that shows a request knows best how one looks. */
const requestOf = (readme = ''): string | undefined =>
  [...readme.matchAll(/```json\s*\n([\s\S]*?)```/g)]
    .map(([, text]) => text.trim())
    .find((text) => /"inputs"/.test(text));

function Form({ model, bench, onBlocked, onProblem, examples, id }: PlaygroundProps): React.JSX.Element {
  const { task } = model;
  const list = examples ?? EXAMPLES[task] ?? EXAMPLES['text-generation'];
  // A handler.py may want anything. Where its card names a task with words, a sentence is most likely right.
  const [custom, setCustom] = useState(model.handler && !(task in EXAMPLES));
  const [text, setText] = useState(custom ? (requestOf(model.record?.readme) ?? asRequest('Hello')) : '');
  const [context, setContext] = useState(CONTEXT);
  const [labels, setLabels] = useState(LABELS);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ status: number; text: string } | null>(null);
  const [answer, setAnswer] = useState<unknown>();
  const [more, setMore] = useState('');
  const [took, setTook] = useState(0);
  const stopper = useRef<AbortController>(null);
  useEffect(() => () => stopper.current?.abort(), []);

  const ask = async (): Promise<void> => {
    if (busy) return;
    if (!bench) return onBlocked?.();
    setBusy(true);
    setProblem(null);
    setAnswer(undefined);
    setMore('');
    const control = new AbortController();
    stopper.current = control;
    const began = stopwatch();
    try {
      if (custom) {
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          throw new ModelError(422, 'This is not valid JSON.');
        }
        if (typeof body !== 'object' || !body)
          throw new ModelError(422, 'The request has to be a JSON object.');
        setAnswer(await bench.inputs(body as Record<string, unknown>, { signal: control.signal }));
      } else if (task === 'text-generation' && !model.handler) {
        let got = '';
        const done = await bench.complete(text, {
          signal: control.signal,
          onText: (delta) => {
            got += delta;
            setMore(got);
          }
        });
        // A small model often ends in nothing but empty lines.
        setText(text + (done.text || got).trimEnd());
        setMore('');
      } else
        setAnswer(
          await bench.inputs(
            task === 'question-answering'
              ? { inputs: { question: text, context } }
              : task === 'zero-shot-classification'
                ? {
                    inputs: text,
                    parameters: {
                      candidate_labels: labels
                        .split(',')
                        .map((one) => one.trim())
                        .filter(Boolean)
                    }
                  }
                : { inputs: text },
            { signal: control.signal }
          )
        );
      setTook(stopwatch() - began);
    } catch (error) {
      if (!control.signal.aborted) {
        const said = problemOf(error);
        setProblem(said);
        onProblem?.(said.text);
      }
    } finally {
      setBusy(false);
    }
  };
  const scores = scoresIn(answer);
  const said = textIn(answer);
  const area = cn(input, 'h-auto border py-2 leading-relaxed', custom && [mono, 'text-sm']);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void ask();
      }}
    >
      {!custom && (
        <div className='-mt-8 mb-2 flex justify-end'>
          <ExamplesMenu
            list={list}
            onPick={(picked) => (setText(picked), setAnswer(undefined), setProblem(null))}
          />
        </div>
      )}
      <textarea
        id={`play-${id}`}
        aria-label={task === 'question-answering' ? 'Question' : 'Input'}
        placeholder='Your prompt here...'
        value={more ? text + more : text}
        readOnly={busy}
        rows={custom ? 5 : more || text.length > 80 ? 6 : 2}
        onChange={(event) => setText(event.target.value)}
        className={area}
      />
      {task === 'question-answering' && (
        <textarea
          aria-label='Context'
          value={context}
          rows={3}
          onChange={(event) => setContext(event.target.value)}
          className={cn(area, 'mt-2')}
        />
      )}
      {task === 'zero-shot-classification' && (
        <input
          aria-label='Possible class names, separated by commas'
          value={labels}
          onChange={(event) => setLabels(event.target.value)}
          className={cn(input, 'mt-2 border')}
        />
      )}
      <div className='mt-3 flex items-center gap-3'>
        <button type='submit' disabled={busy || !text.trim()} className={cn(btn, 'h-10 px-4')}>
          {busy ? <Busy /> : custom ? 'Send request' : 'Generate'}
        </button>
        {model.handler && task in EXAMPLES && !busy && (
          <button
            type='button'
            onClick={() => {
              setCustom(!custom);
              setText(custom ? inputOf(text) : asRequest(text));
            }}
            className='cursor-pointer text-sm text-gray-500 underline'
          >
            {custom ? 'Write text' : 'Write JSON'}
          </button>
        )}
        {busy && model.kind === 'computes' && (
          <span className='text-sm text-gray-400'>
            <Waited />
          </span>
        )}
        {!busy && took > 0 && (answer !== undefined || task === 'text-generation') && (
          <span className='text-xs text-gray-400'>{`Computation time: ${(took / 1000).toFixed(took < 10_000 ? 2 : 0)} s`}</span>
        )}
      </div>
      {problem && <Problem {...problem} />}
      {scores && (
        <ul className='mt-3 space-y-2'>
          {scores.slice(0, 12).map(({ label, score }) => (
            <li key={label} className='text-sm'>
              <span
                className='mb-1 block h-1 rounded-sm bg-linear-to-r from-purple-400 to-purple-200 dark:from-purple-400 dark:to-purple-600'
                style={{ width: `${Math.max(1, score * 100)}%` }}
              />
              <span className='flex items-center justify-between'>
                <span className='truncate'>{label}</span>
                <span className={cn(mono, 'pl-2')}>{score.toFixed(3)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!scores && said !== null && (
        <p className='mt-3 rounded-lg bg-gray-50 px-3 py-2 break-words whitespace-pre-wrap dark:bg-gray-900'>
          {said || 'No answer was found in the text.'}
        </p>
      )}
      {answer !== undefined && !scores && said === null && (
        <pre
          className={cn(
            mono,
            'mt-3 max-h-72 overflow-auto rounded-lg bg-gray-50 p-3 text-xs dark:bg-gray-900'
          )}
        >
          {JSON.stringify(answer, null, 2)}
        </pre>
      )}
      <div className='mt-3'>
        <WhoAnswers kind={model.kind} />
      </div>
    </form>
  );
}
