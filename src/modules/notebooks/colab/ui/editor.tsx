import { useMemo, useRef } from 'react';
import { closeCompletion, completionStatus } from '@codemirror/autocomplete';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, hoverTooltip, keymap } from '@codemirror/view';
import { markActive } from '../engine/runtimes';
import { colab } from '../engine/store';
import { CodeEditor } from '@/ui/code-editor';
import { plainAnsi } from './outputs';
import { editorColours } from './theme';
import { useNotebook } from './context';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { Kernel } from '../engine/kernel';
import type { Cell } from '../engine/nbformat';

const TYPES: Record<string, string> = {
  function: 'function',
  instance: 'variable',
  statement: 'variable',
  module: 'namespace',
  class: 'class',
  keyword: 'keyword',
  param: 'property',
  property: 'property',
  magic: 'keyword',
  path: 'text'
};

const completionSource =
  (kernel: Kernel) =>
  async (context: CompletionContext): Promise<CompletionResult | null> => {
    if (!colab.get().settings.autoComplete && !context.explicit) return null;
    const word = context.matchBefore(/[\w.%!/~'"-]+/);
    if (!word && !context.explicit) return null;
    const { matches, start } = await kernel.complete(context.state.doc.toString(), context.pos);
    if (!matches.length || context.aborted) return null;
    return {
      from: start,
      options: matches.slice(0, 300).map(({ text, type }): Completion => ({
        label: text,
        type: TYPES[type] ?? type,
        detail: type || undefined
      })),
      validFor: /^\w*$/
    };
  };

const documentation = (kernel: Kernel): Extension =>
  hoverTooltip(
    async (view, pos) => {
      const word = view.state.wordAt(pos);
      if (!word) return null;
      const found = await kernel.inspect(view.state.doc.toString(), pos);
      const text = found?.data['text/plain'];
      if (!text) return null;
      return {
        pos: word.from,
        end: word.to,
        above: true,
        create: () => {
          const dom = document.createElement('div');
          dom.style.cssText =
            'max-width:min(560px,86cqw);max-height:240px;overflow:auto;padding:8px 12px;white-space:pre-wrap;font-size:12px;line-height:1.45';
          dom.textContent = plainAnsi(text).slice(0, 6000);
          return { dom };
        }
      };
    },
    { hoverTime: 700 }
  );

/** The editor compares the sources by identity: a new one for each look would start every search over. */
const always =
  <T,>(value: T) =>
  (): T =>
    value;

/** Suggestions that arrive after the cell was left would stay open over its output. */
const quietWhenLeft = EditorView.updateListener.of(({ view }) => {
  if (!view.hasFocus && completionStatus(view.state)) setTimeout(() => closeCompletion(view));
});

/** The code of a cell. Suggestions and help come from the running kernel. */
export function CellEditor({ cell, markdown }: { cell: Cell; markdown?: boolean }): React.JSX.Element {
  const { doc, view, kernel, theme } = useNotebook();
  const { fontSize, indent, lineNumbers } = colab.use((s) => s.settings);
  const id = useRef(cell.id);
  const extensions = useMemo(
    (): Extension[] =>
      markdown
        ? []
        : [
            EditorState.languageData.of(always([{ autocomplete: completionSource(kernel) }])),
            documentation(kernel),
            quietWhenLeft,
            // Moves on to the neighbour at the first and last line, like in the real one.
            Prec.high(
              keymap.of([
                {
                  key: 'ArrowDown',
                  run: (editor) => {
                    const { main } = editor.state.selection;
                    if (!main.empty || editor.state.doc.lineAt(main.head).number < editor.state.doc.lines)
                      return false;
                    if (editor.dom.querySelector('.cm-tooltip-autocomplete')) return false;
                    if (main.head !== editor.state.doc.length) return false;
                    return step(1);
                  }
                },
                {
                  key: 'ArrowUp',
                  run: (editor) => {
                    const { main } = editor.state.selection;
                    if (
                      !main.empty ||
                      main.head !== 0 ||
                      editor.dom.querySelector('.cm-tooltip-autocomplete')
                    )
                      return false;
                    return step(-1);
                  }
                }
              ])
            )
          ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the editor belongs to one cell for its whole life
    [markdown, kernel]
  );

  const step = (by: -1 | 1): boolean => {
    const cells = view.visible();
    const next = cells[cells.findIndex((item) => item.id === id.current) + by];
    if (!next) return false;
    view.select(next.id);
    if (next.type === 'code') view.edit(next.id);
    else {
      view.set({ editing: null });
      view.focusCell(next.id);
    }
    return true;
  };

  return (
    <CodeEditor
      value={cell.source}
      language={
        markdown
          ? 'markdown'
          : (/^\s*%%(html|javascript|js|bash|sh|css|markdown)/.exec(cell.source)?.[1] ?? 'python')
      }
      theme={theme}
      height='auto'
      fontSize={fontSize}
      tabSize={markdown ? 2 : indent}
      lineNumbers={!markdown && lineNumbers}
      wrap={markdown}
      label={markdown ? 'Text cell source' : 'Code'}
      placeholder={markdown ? '' : 'Start coding'}
      extensions={extensions}
      style={editorColours(theme)}
      onChange={(source) => {
        doc.setSource(cell.id, source);
        const runtime = kernel.get().runtime;
        if (runtime) markActive(runtime.id);
      }}
      onFocusChange={(focused) => {
        if (focused) view.set({ editing: cell.id, current: cell.id, selected: [cell.id] });
      }}
      onReady={(editor) => {
        view.editors.set(cell.id, editor);
        if (view.isEditing(cell.id)) editor.focus();
      }}
    />
  );
}
