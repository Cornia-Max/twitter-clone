import { Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType } from '@codemirror/view';
import { completionStatus } from '@codemirror/autocomplete';
import { complete } from '../../engine/copilot';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

class Grey extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: Grey): boolean {
    return other.text === this.text;
  }
  override toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.textContent = this.text;
    span.dataset.ghost = '';
    span.style.cssText = 'opacity:.45;font-style:italic;white-space:pre-wrap';
    return span;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

const show = StateEffect.define<{ at: number; text: string } | null>();
const ghost = StateField.define<{ at: number; text: string } | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(show)) return effect.value;
    if (!value || (!transaction.docChanged && !transaction.selection)) return value;
    // Typing what is suggested keeps the rest of it.
    let typed = '';
    transaction.changes.iterChanges((from, to, _, __, inserted) => {
      if (from === value.at && to === value.at) typed = inserted.toString();
    });
    return typed && value.text.startsWith(typed) && value.text.length > typed.length
      ? { at: value.at + typed.length, text: value.text.slice(typed.length) }
      : null;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value): DecorationSet =>
      value
        ? Decoration.set([Decoration.widget({ widget: new Grey(value.text), side: 1 }).range(value.at)])
        : Decoration.none
    )
});

const accept = (view: EditorView): boolean => {
  const value = view.state.field(ghost, false);
  if (!value) return false;
  view.dispatch({
    changes: { from: value.at, insert: value.text },
    selection: { anchor: value.at + value.text.length },
    effects: show.of(null),
    scrollIntoView: true
  });
  return true;
};

const PAUSE = 700;
const asker = (path: string): Extension =>
  ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | undefined;
      running: AbortController | undefined;
      constructor(readonly view: EditorView) {}
      update(update: ViewUpdate): void {
        if (!update.docChanged && !update.selectionSet) return;
        clearTimeout(this.timer);
        this.running?.abort();
        // Only after typing: a file that is merely read costs nothing.
        if (
          !update.transactions.some(
            (one) => one.isUserEvent('input.type') || one.isUserEvent('input.complete')
          )
        )
          return;
        if (update.state.field(ghost, false)) return;
        this.timer = setTimeout(() => void this.ask(), PAUSE);
      }
      async ask(): Promise<void> {
        const { state } = this.view;
        const { head, empty } = state.selection.main;
        if (!empty || !this.view.hasFocus || completionStatus(state) === 'active') return;
        if (state.sliceDoc(head, head + 1).match(/\w/)) return;
        this.running = new AbortController();
        const { signal } = this.running;
        const text = await complete(path, state.sliceDoc(0, head), state.sliceDoc(head), signal);
        if (text && !signal.aborted && this.view.state.selection.main.head === head)
          this.view.dispatch({ effects: show.of({ at: head, text }) });
      }
      destroy(): void {
        clearTimeout(this.timer);
        this.running?.abort();
      }
    }
  );

/** Copilot's grey text: Tab takes it, Escape and any other movement drop it. */
export const ghostText = (path: string): Extension => [
  ghost,
  asker(path),
  Prec.highest(
    keymap.of([
      { key: 'Tab', run: accept },
      {
        key: 'Escape',
        run: (view) => {
          if (!view.state.field(ghost, false)) return false;
          view.dispatch({ effects: show.of(null) });
          return true;
        }
      }
    ])
  )
];
