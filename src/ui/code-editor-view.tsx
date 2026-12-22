import { useEffect, useRef } from 'react';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from '@codemirror/language';
import { lintGutter, lintKeymap, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
  rectangularSelection,
  tooltips
} from '@codemirror/view';
import { loadLanguage, toLanguage } from './code-language';
import { codeSearch } from './code-search';
import { TOKENS } from './code-tags';
import { codeColour } from './code-theme';
import type { Diagnostic } from '@codemirror/lint';
import type { Extension, Text } from '@codemirror/state';
import type { CodeDiagnostic, CodeEditorProps } from './code-editor';

const External = Annotation.define<boolean>();
const highlighting = syntaxHighlighting(
  HighlightStyle.define(TOKENS.map(({ tag, style }) => ({ tag: tag as never, ...style })))
);

const look = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'transparent', color: codeColour('fg') },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.5', overflow: 'auto', scrollbarWidth: 'thin' },
  '.cm-content': { caretColor: codeColour('cursor'), padding: '4px 0' },
  '.cm-line': { padding: '0 12px 0 6px' },
  '.cm-cursor': { borderLeftColor: codeColour('cursor'), borderLeftWidth: '2px' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    background: codeColour('selection')
  },
  '.cm-selectionLayer': { zIndex: '-1 !important' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine': { boxShadow: `inset 0 0 0 1px ${codeColour('line')}` },
  '.cm-gutters': {
    backgroundColor: codeColour('bg'),
    color: codeColour('gutter'),
    border: 'none',
    userSelect: 'none'
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 16px', minWidth: '36px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: codeColour('gutter-active') },
  '.cm-foldGutter .cm-gutterElement': { width: '16px', textAlign: 'center', opacity: 0, cursor: 'pointer' },
  '.cm-gutters:hover .cm-foldGutter .cm-gutterElement': { opacity: 1 },
  '.cm-foldPlaceholder': {
    background: codeColour('selection'),
    border: 'none',
    color: 'inherit',
    padding: '0 4px',
    margin: '0 2px'
  },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    background: 'rgb(128 128 128 / 0.2)',
    outline: '1px solid rgb(136 136 136 / 0.7)'
  },
  '.cm-selectionMatch': { background: 'rgb(128 160 200 / 0.28)' },
  '.cm-searchMatch': { background: codeColour('match-other') },
  '.cm-searchMatch.cm-searchMatch-selected': { background: codeColour('match') },
  '.cm-placeholder': { color: codeColour('gutter') },
  '.cm-panels': { background: 'transparent', color: codeColour('fg'), border: 'none' },
  '.cm-tooltip': {
    background: codeColour('widget'),
    color: codeColour('fg'),
    border: `1px solid ${codeColour('widget-border')}`,
    borderRadius: '3px',
    boxShadow: '0 2px 8px rgb(0 0 0 / 0.35)'
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '15em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '2px 6px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { background: codeColour('accent'), color: '#ffffff' },
  '.cm-diagnostic': { padding: '4px 10px', fontFamily: 'inherit', whiteSpace: 'pre-wrap' },
  '.cm-diagnostic-error': { borderLeft: '3px solid #f14c4c' },
  '.cm-diagnostic-warning': { borderLeft: '3px solid #cca700' },
  '.cm-diagnostic-info': { borderLeft: '3px solid #3794ff' },
  '.cm-gutter-lint': { width: '14px' },
  '.cm-gutter-lint .cm-gutterElement': { padding: '0 0 0 3px' },
  '.cm-lint-marker': { width: '9px', height: '9px', marginTop: '5px', content: 'none', borderRadius: '50%' },
  '.cm-lint-marker-error': { background: '#f14c4c' },
  '.cm-lint-marker-warning': { background: '#cca700' },
  '.cm-lint-marker-info': { background: '#3794ff' }
});

function offset(doc: Text, line: number, column: number): number {
  const at = doc.line(Math.max(1, Math.min(doc.lines, line)));
  return Math.min(at.to, at.from + Math.max(0, column - 1));
}

function toLint(doc: Text, items: CodeDiagnostic[]): Diagnostic[] {
  return items
    .map((item) => {
      const from = offset(doc, item.line, item.column ?? 1);
      const line = doc.lineAt(from);
      const wanted =
        item.endColumn || item.endLine
          ? offset(doc, item.endLine ?? item.line, item.endColumn ?? Number.MAX_SAFE_INTEGER)
          : item.column
            ? from + (/^\w+/.exec(doc.sliceString(from, line.to))?.[0].length ?? 1)
            : line.to;
      return {
        from,
        to: Math.min(doc.length, Math.max(wanted, from)),
        severity: item.severity,
        message: item.message,
        source: item.source
      };
    })
    .sort((a, b) => a.from - b.from);
}

export default function CodeEditorView(props: CodeEditorProps): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const slots =
    useRef<Record<'language' | 'readOnly' | 'wrap' | 'theme' | 'numbers' | 'extra', Compartment>>(null);
  const {
    value,
    language,
    theme,
    readOnly = false,
    wrap = false,
    diagnostics,
    extensions,
    height = 'fill',
    maxHeight,
    lineNumbers: numbers = true
  } = props;

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!host.current) return;
    const slot = (slots.current ??= {
      language: new Compartment(),
      readOnly: new Compartment(),
      wrap: new Compartment(),
      theme: new Compartment(),
      numbers: new Compartment(),
      extra: new Compartment()
    });
    const first = latest.current;
    const run =
      (how: 'shift' | 'mod') =>
      (target: EditorView): boolean => {
        if (!latest.current.onRun) return false;
        latest.current.onRun(target.state.doc.toString(), target, how);
        return true;
      };
    const setup: Extension[] = [
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: (target) => {
            latest.current.onSave?.(target.state.doc.toString());
            return true;
          }
        },
        { key: 'Shift-Enter', run: run('shift') },
        { key: 'Mod-Enter', run: run('mod') }
      ]),
      slot.numbers.of([]),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorState.tabSize.of(first.tabSize ?? 4),
      indentUnit.of(
        ' '.repeat(
          first.tabSize ??
            (/^(python|rust|go|java|c|cpp|csharp|dockerfile)$/.test(toLanguage(first.language)) ? 4 : 2)
        )
      ),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ icons: false }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      codeSearch(),
      tooltips({
        position: 'absolute',
        // Growing cells may let the list hang out over the page; fixed ones clip it, so it has to flip inside.
        tooltipSpace: (target) =>
          (
            (first.height === 'auto' && target.dom.closest('[data-surface]')) ||
            target.dom
          ).getBoundingClientRect()
      }),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab
      ]),
      highlighting,
      look,
      EditorView.contentAttributes.of({ 'aria-label': first.label ?? 'Code editor' }),
      first.placeholder ? placeholder(first.placeholder) : [],
      slot.language.of([]),
      slot.readOnly.of([]),
      slot.wrap.of([]),
      slot.theme.of([]),
      slot.extra.of([]),
      EditorView.updateListener.of((update) => {
        const { onChange, onCursor, onFocusChange } = latest.current;
        if (update.docChanged && !update.transactions.some((tr) => tr.annotation(External)))
          onChange?.(update.state.doc.toString());
        if (update.focusChanged) onFocusChange?.(update.view.hasFocus);
        if (onCursor && (update.selectionSet || update.docChanged || update.focusChanged)) {
          const { main } = update.state.selection;
          const line = update.state.doc.lineAt(main.head);
          onCursor({ line: line.number, column: main.head - line.from + 1, selected: main.to - main.from });
        }
      })
    ];
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: first.value, extensions: setup })
    });
    view.current = editor;
    if (first.autoFocus) editor.focus();
    first.onReady?.(editor);
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void loadLanguage(toLanguage(language)).then((support) => {
      const target = view.current;
      if (alive && target && slots.current)
        target.dispatch({ effects: slots.current.language.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [language]);

  useEffect(() => {
    const slot = slots.current;
    if (!slot) return;
    view.current?.dispatch({
      effects: [
        slot.theme.reconfigure(EditorView.darkTheme.of(theme === 'dark')),
        slot.readOnly.reconfigure(
          readOnly
            ? [
                EditorState.readOnly.of(true),
                EditorView.editable.of(false),
                EditorView.contentAttributes.of({ tabindex: '0' })
              ]
            : []
        ),
        slot.wrap.reconfigure(wrap ? EditorView.lineWrapping : []),
        slot.numbers.reconfigure(
          numbers
            ? [lineNumbers(), highlightActiveLineGutter(), foldGutter({ openText: '⌄', closedText: '›' })]
            : []
        ),
        slot.extra.reconfigure([diagnostics ? lintGutter() : [], ...(extensions ?? [])])
      ]
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `diagnostics` only decides whether its gutter exists
  }, [theme, readOnly, wrap, numbers, extensions, Boolean(diagnostics)]);

  useEffect(() => {
    const target = view.current;
    if (!target) return;
    const old = target.state.doc.toString();
    if (old === value) return;
    // Replace only what differs, so the caret and scroll position survive an outside change.
    let start = 0;
    const limit = Math.min(old.length, value.length);
    while (start < limit && old[start] === value[start]) start++;
    let end = 0;
    while (end < limit - start && old[old.length - 1 - end] === value[value.length - 1 - end]) end++;
    target.dispatch({
      changes: { from: start, to: old.length - end, insert: value.slice(start, value.length - end) },
      annotations: External.of(true)
    });
  }, [value]);

  useEffect(() => {
    const target = view.current;
    if (target && diagnostics)
      target.dispatch(setDiagnostics(target.state, toLint(target.state.doc, diagnostics)));
  }, [diagnostics, value]);

  return (
    <div
      ref={host}
      className={height === 'fill' || typeof height === 'number' ? 'h-full' : undefined}
      style={height === 'auto' && maxHeight ? { maxHeight, display: 'grid' } : undefined}
      // Keys typed into the editor must not trigger the host page's shortcuts.
      onKeyDown={(event) => event.key !== 'Escape' && event.stopPropagation()}
    />
  );
}
