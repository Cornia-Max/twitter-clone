import { RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import { conflictsIn, resolved } from '../../engine/conflicts';
import type { Conflict, Keep } from '../../engine/conflicts';

const CHOICES: { keep: Keep; label: string }[] = [
  { keep: 'current', label: 'Accept Current Change' },
  { keep: 'incoming', label: 'Accept Incoming Change' },
  { keep: 'both', label: 'Accept Both Changes' }
];

/** "Accept Current Change | Accept Incoming Change | Accept Both Changes", above a conflict. */
class Choices extends WidgetType {
  constructor(readonly start: number) {
    super();
  }
  eq(other: Choices): boolean {
    return other.start === this.start;
  }
  toDOM(view: EditorView): HTMLElement {
    const row = document.createElement('div');
    row.className = 'cm-conflict-choices';
    for (const { keep, label } of CHOICES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        const text = view.state.doc.toString();
        const conflict = conflictsIn(text).find(({ start }) => start === this.start);
        if (!conflict || view.state.readOnly) return;
        const { from } = view.state.doc.line(conflict.start);
        const { to } = view.state.doc.line(conflict.end);
        view.dispatch({
          changes: {
            from,
            to: Math.min(to + 1, view.state.doc.length),
            insert: resolved(text, conflict, keep)
          },
          userEvent: 'input'
        });
        view.focus();
      };
      row.append(button);
    }
    return row;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const set = new RangeSetBuilder<Decoration>();
  const paint = (from: number, to: number, className: string): void => {
    for (let n = from; n <= to; n++) {
      const { from: at } = state.doc.line(n);
      set.add(at, at, Decoration.line({ class: className }));
    }
  };
  // A quick look first: this runs on every key press.
  const conflicts: Conflict[] = state.doc.length < 1e6 ? conflictsIn(state.doc.toString()) : [];
  for (const { start, base, middle, end } of conflicts) {
    const { from } = state.doc.line(start);
    set.add(from, from, Decoration.widget({ widget: new Choices(start), block: true, side: -1 }));
    paint(start, start, 'cm-conflict-current-head');
    paint(start + 1, (base ?? middle) - 1, 'cm-conflict-current');
    paint(middle + 1, end - 1, 'cm-conflict-incoming');
    paint(end, end, 'cm-conflict-incoming-head');
  }
  return set.finish();
}

const field = StateField.define<DecorationSet>({
  create: build,
  update: (now, transaction) => (transaction.docChanged ? build(transaction.state) : now),
  provide: (self) => EditorView.decorations.from(self)
});

const look = EditorView.baseTheme({
  '.cm-conflict-choices': { padding: '0 6px', color: 'var(--v-dim)', fontSize: '0.85em' },
  '.cm-conflict-choices button': { padding: '1px 0' },
  '.cm-conflict-choices button:hover': { color: 'var(--v-link)' },
  '.cm-conflict-choices button + button::before': { content: '"|"', padding: '0 6px', opacity: 0.6 },
  '.cm-line.cm-conflict-current-head': { backgroundColor: '#40c8ae80' },
  '.cm-line.cm-conflict-current': { backgroundColor: '#40c8ae33' },
  '.cm-line.cm-conflict-incoming-head': { backgroundColor: '#40a6ff80' },
  '.cm-line.cm-conflict-incoming': { backgroundColor: '#40a6ff33' },
  '@media (pointer: coarse)': { '.cm-conflict-choices button': { padding: '8px 0' } }
});

export const conflictLens = [field, look];
