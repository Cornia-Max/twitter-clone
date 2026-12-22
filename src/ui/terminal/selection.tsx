import { useEffect, useRef } from 'react';
import type { ScreenSelection, TerminalScreen } from './screen';

export interface SelectionAction {
  label: string;
  /** Gets the selected text; the selection is gone by then. */
  onSelect: (text: string) => void;
}

const EDGE = 28;

/** The drop hangs beside the point it moves, so close to the edge the point runs ahead of the finger to reach it. */
function reaching(x: number, dx: number, box: DOMRect): number {
  const room = dx < 0 ? x - box.left : box.right - x;
  return x - dx * (1 - 2 * Math.max(0, 1 - Math.max(0, room) / EDGE));
}

/** The drop hanging from one end of a selection. Follows the finger, or the mouse. */
function Handle({
  end,
  left,
  top,
  room,
  screen
}: {
  end: 'start' | 'end';
  left: number;
  top: number;
  /** Width of the terminal: at its edge the drop hangs to the inside. */
  room: number;
  screen: TerminalScreen;
}): React.JSX.Element {
  const before = end === 'start' ? left >= 22 : left > room - 22;
  const grip = useRef<{ dx: number; dy: number } | null>(null);
  return (
    <span
      role='slider'
      aria-label={end === 'start' ? 'Start of selection' : 'End of selection'}
      aria-valuenow={0}
      tabIndex={-1}
      data-handle={end}
      className='absolute z-10 h-8 w-8 touch-none'
      style={{ left: before ? left - 32 : left, top }}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const box = event.currentTarget.getBoundingClientRect();
        grip.current = {
          // The finger is on the drop, the point it moves is the corner above it.
          dx: event.clientX - (before ? box.right : box.left) - (end === 'start' ? 1 : -1),
          dy: event.clientY - box.top + 6
        };
      }}
      onPointerMove={(event) => {
        if (!grip.current) return;
        const { dx, dy } = grip.current;
        screen.moveSelection(end, reaching(event.clientX, dx, screen.bounds), event.clientY - dy);
      }}
      onPointerUp={() => (grip.current = null)}
      onPointerCancel={() => (grip.current = null)}
    >
      <svg
        viewBox='0 0 22 22'
        width={22}
        height={22}
        aria-hidden
        className='absolute top-0'
        style={before ? { right: 0 } : { left: 0, transform: 'scaleX(-1)' }}
      >
        <path fill='#2196f3' d='M11 0h11v11A11 11 0 1 1 11 0z' />
      </svg>
    </span>
  );
}

/** Android's selection: blue drops at both ends and a floating bar with what can be done. */
export function SelectionLayer({
  screen,
  selection,
  actions,
  width,
  height
}: {
  screen: TerminalScreen;
  selection: ScreenSelection;
  actions: SelectionAction[];
  width: number;
  height: number;
}): React.JSX.Element {
  const bar = useRef<HTMLDivElement>(null);
  const { cell, term } = screen;
  const firstRow = term.buffer.active.viewportY;
  const { start, end } = selection;
  const top = (start.y - firstRow) * cell.height;
  const bottom = (end.y - firstRow + 1) * cell.height;
  const seen = (y: number): boolean => y > -1 && y < height + 1;
  const startX = start.x * cell.width;
  const endX = end.x * cell.width;
  const middle = start.y === end.y ? (startX + endX) / 2 : width / 2;
  const above = top >= 60;
  const barTop = above ? top - 56 : Math.min(height - 52, Math.max(4, bottom + 28));

  // Placed after its own width is known, so that it never leaves the window.
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const own = element.offsetWidth;
    element.style.left = `${Math.max(8, Math.min(width - own - 8, middle - own / 2))}px`;
    element.style.visibility = 'visible';
  });

  const run = ({ onSelect }: SelectionAction): void => {
    const { text } = selection;
    term.clearSelection();
    onSelect(text);
  };
  return (
    <>
      {seen(top + cell.height) && (
        <Handle end='start' left={startX} top={top + cell.height} room={width} screen={screen} />
      )}
      {seen(bottom) && <Handle end='end' left={endX} top={bottom} room={width} screen={screen} />}
      <div
        ref={bar}
        role='toolbar'
        aria-label='Selection'
        className='absolute z-20 flex h-12 items-center overflow-hidden rounded-full bg-[#f3edf7] px-1 font-google text-[14px] font-medium text-[#1d1b20] shadow-[0_2px_8px_rgb(0_0_0/0.4)] dark:bg-[#2b2930] dark:text-[#e6e0e9]'
        style={{ top: barTop, visibility: 'hidden' }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type='button'
            className='h-full px-4 whitespace-nowrap hover:bg-black/8 active:bg-black/12 dark:hover:bg-white/8 dark:active:bg-white/14'
            // Keeps the terminal's field focused, so the on-screen keyboard stays.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(action)}
          >
            {action.label}
          </button>
        ))}
      </div>
    </>
  );
}
