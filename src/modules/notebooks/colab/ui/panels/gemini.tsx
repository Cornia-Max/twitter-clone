import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { askGemini, codeOf, geminiAvailable } from '../../engine/gemini';
import { useNotebook, useView } from '../context';
import { Icon } from '../icons';
import { FOCUS, IconButton, Note, PanelTitle, Pill } from '../parts';
import type { NotebookDocument } from '../../engine/document';
import type { GeminiTurn } from '../../engine/gemini';

/** The conversation about a notebook lasts as long as the page, like the notebook's session. */
const chats = new WeakMap<NotebookDocument, GeminiTurn[]>();

export function GeminiPanel(): React.JSX.Element {
  const { doc, view, theme } = useNotebook();
  const [turns, setTurns] = useState<GeminiTurn[]>(() => chats.get(doc) ?? []);
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const ask = useView((s) => s.ask);
  const current = useView((s) => s.current);
  const stop = useRef<AbortController>(null);
  const end = useRef<HTMLDivElement>(null);
  const available = geminiAvailable();

  const send = async (question: GeminiTurn): Promise<void> => {
    if (pending !== null) return;
    const before = chats.get(doc) ?? [];
    const keep = (next: GeminiTurn[]): void => {
      chats.set(doc, next);
      setTurns(next);
    };
    keep([...before, question]);
    setPending('');
    const controller = new AbortController();
    stop.current = controller;
    try {
      let text = '';
      const answer = await askGemini(doc, before, question, {
        signal: controller.signal,
        onDelta: (delta) => setPending((text += delta))
      });
      keep([...before, question, { role: 'assistant', text: answer, cellId: question.cellId }]);
    } catch (error) {
      if (!controller.signal.aborted)
        keep([
          ...before,
          question,
          {
            role: 'assistant',
            failed: true,
            text: error instanceof Error ? error.message : 'Something went wrong.'
          }
        ]);
      else keep([...before, question, { role: 'assistant', failed: true, text: 'Stopped.' }]);
    } finally {
      setPending(null);
    }
  };

  useEffect(() => {
    if (!ask || !view.get().ask || pending !== null) return;
    view.set({ ask: null });
    if (available) void send({ role: 'user', ...ask });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one question from a cell is asked once
  }, [ask]);
  // In braces: newer browsers return a promise from scrollIntoView.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns, pending]);

  const apply = (turn: GeminiTurn, how: 'replace' | 'add'): void => {
    const code = codeOf(turn.text);
    if (!code) return;
    if (how === 'replace' && turn.cellId && doc.cell(turn.cellId)) {
      doc.replaceSources(new Map([[turn.cellId, code]]));
      view.reveal(turn.cellId);
      view.snack('Cell updated', { label: 'Undo', run: () => doc.undo() });
    } else {
      if (turn.cellId && doc.cell(turn.cellId)) view.select(turn.cellId);
      view.add('code', 'below', code, false);
    }
  };

  return (
    <>
      <PanelTitle onClose={() => view.set({ right: null })}>
        <span className='flex items-center gap-2'>
          <Icon name='spark' size={18} className='text-(--c-link)' /> Gemini{' '}
          <SimMark provenance='simulated' />
        </span>
      </PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-4'>
        <Note className='text-xs'>
          The answers here are written by Claude, not by Google’s Gemini. Check code before you run it.
        </Note>
        {!available && (
          <div className='mt-4 rounded-lg bg-(--c-bar) p-4'>
            <Note>
              The assistant needs a Claude API key. Everything else in the notebook works without one.
            </Note>
            <Pill tone='tonal' className='mt-3 h-9' onClick={() => openApp('settings')}>
              Open settings
            </Pill>
          </div>
        )}
        {available && !turns.length && pending === null && (
          <div className='mt-4 flex flex-col items-start gap-2'>
            {[
              'Explain what this cell does',
              'How can I make this cell faster?',
              'What should I check before I trust this result?'
            ].map((text) => (
              <button
                key={text}
                type='button'
                onClick={() => void send({ role: 'user', text, cellId: current ?? undefined })}
                className={cn(
                  'rounded-2xl border border-(--c-line) px-3 py-2 text-left text-sm hover:bg-(--c-hover)',
                  FOCUS
                )}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        <div className='mt-4 flex flex-col gap-4 text-sm leading-6'>
          {turns.map((turn, i) =>
            turn.role === 'user' ? (
              <p
                key={i}
                className='ml-6 self-end rounded-2xl bg-(--c-bar) px-4 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]'
              >
                {turn.text}
              </p>
            ) : turn.failed ? (
              <p key={i} role='alert' className='text-(--c-error)'>
                {turn.text}
              </p>
            ) : (
              <div key={i} className='min-w-0'>
                <Markdown text={turn.text} codeTheme={theme} />
                {codeOf(turn.text) && (
                  <div className='mt-2 flex flex-wrap gap-2'>
                    {turn.cellId && doc.cell(turn.cellId)?.type === 'code' && (
                      <Pill tone='tonal' className='h-8 px-4' onClick={() => apply(turn, 'replace')}>
                        Replace cell
                      </Pill>
                    )}
                    <Pill tone='outline' className='h-8 px-4' onClick={() => apply(turn, 'add')}>
                      Add code cell
                    </Pill>
                  </div>
                )}
              </div>
            )
          )}
          {pending !== null &&
            (pending ? (
              <Markdown text={pending} codeTheme={theme} />
            ) : (
              <Spinner size={18} label='Thinking' />
            ))}
        </div>
        <div ref={end} />
      </div>
      <form
        className='m-3 flex items-end gap-1 rounded-3xl bg-(--c-bar) py-1 pr-1 pl-4'
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (!text || pending !== null) return;
          setDraft('');
          void send({ role: 'user', text, cellId: current ?? undefined });
        }}
      >
        <textarea
          rows={1}
          aria-label='Ask Gemini'
          placeholder='What can I help you build?'
          value={draft}
          disabled={!available}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          className='field-sizing-content max-h-32 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-sm outline-none placeholder:text-(--c-quiet)'
        />
        {pending !== null ? (
          <IconButton icon='stop' label='Stop' box={40} onClick={() => stop.current?.abort()} />
        ) : (
          <IconButton
            icon='send'
            label='Send'
            box={40}
            type='submit'
            disabled={!draft.trim() || !available}
          />
        )}
      </form>
    </>
  );
}
