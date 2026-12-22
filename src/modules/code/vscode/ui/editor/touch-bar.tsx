import { indentMore, redo, undo, cursorCharLeft, cursorCharRight } from '@codemirror/commands';
import { Icon } from '../icon';
import type { EditorView } from '@codemirror/view';
import type { CodiconName } from '../icon';

const KEYS = ['(', ')', '[', ']', '{', '}', '"', "'", ':', '=', '_', '-', '/', '<', '>', '#', '.', ';'];
const MOVES: [CodiconName, string, (view: EditorView) => unknown][] = [
  ['discard', 'Undo', undo],
  ['redo', 'Redo', redo],
  ['arrow-left', 'Left', cursorCharLeft],
  ['arrow-right', 'Right', cursorCharRight]
];

/** Keys a phone keyboard hides, right above it. */
export function TouchBar({ view }: { view: EditorView }): React.JSX.Element {
  // Keeps the focus, and with it the keyboard, in the editor.
  const hold = (event: React.PointerEvent): void => event.preventDefault();
  const button =
    'grid h-10 min-w-10 shrink-0 place-items-center rounded font-mono text-base active:bg-(--v-select)';
  return (
    <div
      onPointerDown={hold}
      onMouseDown={(event) => event.preventDefault()}
      className='flex shrink-0 overflow-x-auto border-t border-(--v-line) bg-(--v-chrome) [scrollbar-width:none]'
    >
      <button type='button' className={`${button} px-2 font-sans text-xs`} onClick={() => indentMore(view)}>
        Tab
      </button>
      {MOVES.map(([icon, label, move]) => (
        <button key={label} type='button' aria-label={label} className={button} onClick={() => move(view)}>
          <Icon name={icon} />
        </button>
      ))}
      {KEYS.map((key) => (
        <button
          key={key}
          type='button'
          className={button}
          onClick={() => view.dispatch(view.state.replaceSelection(key), { userEvent: 'input.type' })}
        >
          {key}
        </button>
      ))}
    </div>
  );
}
