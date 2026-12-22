import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The CodeMirror views on the screen, by path, for commands that act on the editor in front. */
const open = new Map<string, Set<EditorView>>();
let last: EditorView | null = null;
let wanted: { path: string; line: number; column: number; endColumn?: number } | null = null;

function go(
  view: EditorView,
  { line, column, endColumn }: { line: number; column: number; endColumn?: number }
): void {
  const at = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
  const from = Math.min(at.to, at.from + column - 1);
  const to = endColumn ? Math.min(at.to, at.from + endColumn - 1) : from;
  view.dispatch({
    selection: EditorSelection.single(from, to),
    effects: EditorView.scrollIntoView(from, { y: 'center' })
  });
  view.focus();
}

export const views = {
  add(path: string, view: EditorView): () => void {
    const set = open.get(path) ?? new Set();
    open.set(path, set.add(view));
    last ??= view;
    return () => {
      set.delete(view);
      if (!set.size) open.delete(path);
      if (last === view) last = null;
    };
  },
  /** It is on the screen now, with its text: a jump that was asked for before can happen. */
  shown(path: string, view: EditorView): void {
    if (wanted?.path !== path) return;
    const target = wanted;
    wanted = null;
    requestAnimationFrame(() => go(view, target));
  },
  focused(view: EditorView): void {
    last = view;
  },
  /** The editor that had the focus last and is still visible. */
  active(path?: string | null): EditorView | null {
    if (path) {
      const set = open.get(path);
      if (set?.size) return last && set.has(last) ? last : ([...set][0] ?? null);
      return null;
    }
    return last;
  },
  reveal(path: string, line: number, column: number, endColumn?: number): void {
    const view = views.active(path);
    if (view?.dom.offsetParent) go(view, { line, column, endColumn });
    else wanted = { path, line, column, endColumn };
  }
};
