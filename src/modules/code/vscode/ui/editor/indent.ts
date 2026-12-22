import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';

const cache = new Map<string, Decoration>();
/** Thin lines at every indentation step, drawn as the background of the line. */
const guide = (steps: number, unit: number): Decoration => {
  const key = `${steps} ${unit}`;
  let found = cache.get(key);
  if (!found) {
    const line = 'linear-gradient(var(--v-guide),var(--v-guide))';
    const all = Array.from(
      { length: steps },
      (_, i) => `calc(6px + ${i * unit}ch) 0/1px 100% no-repeat ${line}`
    );
    found = Decoration.line({
      attributes: {
        style: `background:${all.map((one) => one.replace(/^(.*?) no-repeat (.*)$/, '$2 $1 no-repeat')).join(',')}`
      }
    });
    cache.set(key, found);
  }
  return found;
};

function build(view: EditorView): DecorationSet {
  const set = new RangeSetBuilder<Decoration>();
  const unit = view.state.tabSize;
  for (const { from, to } of view.visibleRanges) {
    let last = 0;
    for (let at = from; at <= to;) {
      const line = view.state.doc.lineAt(at);
      const space = /^\s*/.exec(line.text)?.[0] ?? '';
      // Blank lines go on with the guides of the line above.
      const width = line.text.trim() ? space.replace(/\t/g, ' '.repeat(unit)).length : last;
      last = width;
      const steps = Math.min(12, Math.ceil(width / unit));
      if (steps) set.add(line.from, line.from, guide(steps, unit));
      at = line.to + 1;
    }
  }
  return set.finish();
}

export const indentationMarkers = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) this.decorations = build(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations }
);
