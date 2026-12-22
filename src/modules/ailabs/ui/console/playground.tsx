import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Code, Play, Plus, RotateCcw, Square, Trash2 } from 'lucide-react';
import { openApp, openUrl, toast } from '@/os/api';
import { CodeBlock } from '@/ui/code-block';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { count } from '@/ui/format';
import { modelsOf } from '../../engine/dev/answer';
import { race } from '../../engine/race/state';
import { IconButton, Main, Outline, TextLink } from '../chat/kit';
import { codeFor, LANGUAGES } from './code';
import { drafts, explain, priceOf, problemOf, run, setDraft } from './draft';
import { ConsoleMenu, Modal, Problem, useConsole } from './kit';
import { NAMES, STATUS } from './vendor';
import type { Language } from './code';
import type { Draft, Outcome } from './draft';
import type { Refusal } from '../../engine/dev/answer';

const AREA =
  'block w-full resize-none bg-transparent text-[15px] leading-6 text-(--ink) outline-none placeholder:text-(--faint)';

/** A field that is as tall as what is in it. */
function Writing({
  value,
  onChange,
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  'aria-label': string;
  placeholder: string;
  autoFocus?: boolean;
  onRun?: () => void;
}): React.JSX.Element {
  const { onRun, ...rest } = props;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = '0';
    area.style.height = `${Math.min(area.scrollHeight, 360)}px`;
  }, [value]);
  return (
    <textarea
      {...rest}
      ref={field}
      rows={1}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onRun?.();
      }}
      className={AREA}
    />
  );
}

function CodeDialog({ draft, onClose }: { draft: Draft; onClose: () => void }): React.JSX.Element {
  const { vendor, go } = useConsole();
  const [language, setLanguage] = useState<Language>('python');
  const model = modelsOf(vendor).find(({ id }) => id === draft.modelId) ?? modelsOf(vendor)[0];
  return (
    <Modal title='Get code' onClose={onClose} wide>
      <div role='tablist' aria-label='Language' className='mb-3 flex gap-1'>
        {LANGUAGES.map(([id, name]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={language === id}
            onClick={() => setLanguage(id)}
            className={cn(
              'h-8 cursor-pointer rounded-md px-3',
              language === id ? 'bg-(--select) font-medium' : 'text-(--soft) hover:bg-(--hover)'
            )}
          >
            {name}
          </button>
        ))}
      </div>
      <CodeBlock
        code={codeFor(vendor, language, { ...draft, model })}
        language={language === 'curl' ? 'bash' : language}
      />
      <p className='mt-3 text-(--soft)'>
        It runs in the terminal of this phone with a key of yours.{' '}
        <TextLink onClick={() => go('keys')}>API keys</TextLink>
      </p>
    </Modal>
  );
}

export function Playground(): React.JSX.Element {
  const { org, vendor, go } = useConsole();
  race.use((s) => s.sims);
  const models = modelsOf(vendor).sort((a, b) => b.releasedAt - a.releasedAt);
  const blank: Draft = {
    modelId: models[0]?.id ?? '',
    system: '',
    turns: [{ role: 'user', content: '' }],
    maxTokens: 4096
  };
  const draft = drafts.use((s) => s.byOrg[org.id]) ?? blank;
  const model = models.find(({ id }) => id === draft.modelId) ?? models[0];
  const change = (part: Partial<Draft>): void => setDraft(org.id, blank, part);
  const [live, setLive] = useState<string | null>(null);
  const [done, setDone] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [showCode, setShowCode] = useState(false);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const last = draft.turns.at(-1);
  const ready = Boolean(model && live === null && last?.role === 'user' && last.content.trim());

  const start = async (): Promise<void> => {
    if (!ready || !model) return;
    const abort = new AbortController();
    control.current = abort;
    setLive('');
    setDone(null);
    setProblem(null);
    let text = '';
    try {
      const outcome = await run(org, model, draft, (part) => setLive((text += part)), abort.signal);
      setDone(outcome);
    } catch (error) {
      if (abort.signal.aborted) {
        if (text) setDone({ text, tokensIn: 0, tokensOut: 0, ms: 0 });
      } else setProblem(problemOf(error));
    }
    setLive(null);
  };
  const keep = (): void => {
    if (!done) return;
    change({
      turns: [...draft.turns, { role: 'assistant', content: done.text }, { role: 'user', content: '' }]
    });
    setDone(null);
  };
  const why = problem && explain(problem);
  const answer = live ?? done?.text;
  if (!model)
    return (
      <div className='grid flex-1 place-items-center p-6 text-(--soft)'>
        The list of models cannot be reached right now. Try again in a minute.
      </div>
    );
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <header className='flex min-h-13 shrink-0 flex-wrap items-center gap-1.5 border-b border-(--line) px-3 py-2'>
        <h1 className='mr-1 hidden text-[15px] font-medium @3xl/app:block'>{NAMES[vendor].playground}</h1>
        <ConsoleMenu
          label='Model'
          trigger={
            <Outline className='h-9 max-w-60 px-3!'>
              <span className='truncate'>{model.name}</span> <SimMark provenance={model.provenance} />{' '}
              <ChevronDown size={14} className='shrink-0' />
            </Outline>
          }
          items={models.map((entry) => ({
            label: (
              <span className='inline-flex items-center gap-2'>
                {entry.name} <SimMark provenance={entry.provenance} />
              </span>
            ),
            description: priceOf(entry),
            checked: entry.id === model.id,
            onSelect: () => change({ modelId: entry.id })
          }))}
        />
        <label className='flex items-center gap-2 text-[13px] text-(--soft)'>
          <span className='hidden @2xl/app:inline'>Max tokens</span>
          <input
            type='number'
            aria-label='Max tokens'
            min={1}
            max={64000}
            value={draft.maxTokens}
            onChange={(event) =>
              change({
                maxTokens: Math.max(1, Math.min(64_000, Math.round(Number(event.target.value)) || 1))
              })
            }
            className='h-9 w-17 rounded-lg border border-(--box-line) bg-(--box) px-2 text-[14px] text-(--ink) tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-(--link)/60'
          />
        </label>
        <span className='flex-1' />
        <IconButton
          label='Start over'
          onClick={() => {
            control.current?.abort();
            setDone(null);
            setProblem(null);
            change({ system: '', turns: blank.turns });
          }}
        >
          <RotateCcw size={16} />
        </IconButton>
        <Outline className='px-2.5!' aria-label='Get code' onClick={() => setShowCode(true)}>
          <Code size={16} /> <span className='hidden @2xl/app:inline'>Get code</span>
        </Outline>
        {live === null ? (
          <Main aria-label='Run' disabled={!ready} onClick={() => void start()}>
            <Play size={14} fill='currentColor' /> <span className='hidden @2xl/app:inline'>Run</span>
          </Main>
        ) : (
          <Main onClick={() => control.current?.abort()}>
            <Square size={12} fill='currentColor' /> Stop
          </Main>
        )}
      </header>
      <div className='thin-scrollbar grid min-h-0 flex-1 auto-rows-max grid-cols-[minmax(0,1fr)] gap-0 overflow-y-auto @4xl/app:auto-rows-fr @4xl/app:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @4xl/app:overflow-hidden'>
        <div className='thin-scrollbar grid content-start gap-3 p-4 @4xl/app:overflow-y-auto @4xl/app:border-r @4xl/app:border-(--line)'>
          <div className='rounded-xl border border-(--line) bg-(--box) px-4 py-3'>
            <p className='mb-1 text-[13px] font-medium text-(--soft)'>
              {vendor === 'google'
                ? 'System instructions'
                : vendor === 'openai'
                  ? 'Developer message'
                  : 'System prompt'}
            </p>
            <Writing
              aria-label='System prompt'
              placeholder='Define a role, tone or context (optional)'
              value={draft.system}
              onChange={(system) => change({ system })}
              onRun={() => void start()}
            />
          </div>
          {draft.turns.map((turn, i) => (
            <div key={i} className='rounded-xl border border-(--line) bg-(--box) px-4 py-3'>
              <div className='mb-1 flex h-6 items-center justify-between'>
                <button
                  type='button'
                  title='Change who says this'
                  className='cursor-pointer text-[13px] font-medium text-(--soft) hover:text-(--ink)'
                  onClick={() =>
                    change({
                      turns: draft.turns.map((entry, at) =>
                        at === i ? { ...entry, role: entry.role === 'user' ? 'assistant' : 'user' } : entry
                      )
                    })
                  }
                >
                  {turn.role === 'user' ? 'User' : 'Assistant'}
                </button>
                {draft.turns.length > 1 && (
                  <IconButton
                    label='Remove message'
                    className='size-7!'
                    onClick={() => change({ turns: draft.turns.filter((_, at) => at !== i) })}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                )}
              </div>
              <Writing
                aria-label={turn.role === 'user' ? 'User message' : 'Assistant message'}
                placeholder={turn.role === 'user' ? 'Enter a message…' : 'What the model said…'}
                value={turn.content}
                onChange={(content) =>
                  change({
                    turns: draft.turns.map((entry, at) => (at === i ? { ...entry, content } : entry))
                  })
                }
                onRun={() => void start()}
              />
            </div>
          ))}
          <Outline
            className='justify-self-start'
            onClick={() =>
              change({
                turns: [...draft.turns, { role: last?.role === 'user' ? 'assistant' : 'user', content: '' }]
              })
            }
          >
            <Plus size={15} /> Add message
          </Outline>
        </div>
        <div
          aria-live='polite'
          className='thin-scrollbar min-w-0 border-t border-(--line) p-4 @4xl/app:overflow-y-auto @4xl/app:border-t-0'
        >
          <p className='mb-2 text-[13px] font-medium text-(--soft)'>Response</p>
          {why && (
            <div className='grid justify-items-start gap-3'>
              <Problem>{why.text}</Problem>
              {why.page && (
                <Outline
                  onClick={() => {
                    if (why.page === 'phone') openApp('settings', '/claude');
                    else if (why.page === 'status') openUrl(STATUS[vendor]);
                    else if (why.page) go(why.page);
                  }}
                >
                  {
                    {
                      billing: 'Go to billing',
                      limits: 'See limits',
                      status: 'Check the status page',
                      phone: 'Open Settings'
                    }[why.page]
                  }
                </Outline>
              )}
            </div>
          )}
          {answer !== undefined && !why && (
            <div className='text-[15px] leading-6'>
              {answer ? (
                <Markdown text={answer} />
              ) : (
                <p className='text-(--faint)'>Waiting for the first token…</p>
              )}
            </div>
          )}
          {answer === undefined && !why && (
            <p className='text-(--faint)'>
              Write a user message and press Run. It is billed like any API request.
            </p>
          )}
          {done && (
            <div className='mt-4 flex flex-wrap items-center gap-3 border-t border-(--line) pt-3 text-[13px] text-(--soft)'>
              {done.tokensOut > 0 && (
                <span className='tabular-nums'>
                  {count(done.tokensIn)} in · {count(done.tokensOut)} out · {(done.ms / 1000).toFixed(1)} s
                </span>
              )}
              <Outline
                className='h-8!'
                onClick={() => {
                  keep();
                  toast('Added to the conversation');
                }}
              >
                Add to conversation
              </Outline>
            </div>
          )}
        </div>
      </div>
      <p className='shrink-0 border-t border-(--line) px-4 py-2 text-center text-xs text-(--faint)'>
        {vendor === 'anthropic'
          ? 'Answers come from a Claude model with the API key of this game.'
          : `Simulated by Claude, not a real ${vendor === 'openai' ? 'OpenAI' : 'Google'} model.`}
      </p>
      {showCode && <CodeDialog draft={draft} onClose={() => setShowCode(false)} />}
    </div>
  );
}
