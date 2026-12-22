import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { stage } from '../stage';

export interface MenuItem {
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

/** Android's long-press popup: next to what was pressed, inside the display, usable with arrow keys. */
export function IconMenu({
  anchor,
  items,
  label,
  onClose
}: {
  /** In logical px of the display. */
  anchor: { x: number; y: number; w: number; h: number };
  items: MenuItem[];
  label: string;
  onClose: () => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = anchor.y - h - 12 < 50;
    setPlace({
      left: Math.max(12, Math.min(stage.width - w - 12, anchor.x + anchor.w / 2 - w / 2)),
      top: below ? Math.min(stage.height - h - 12, anchor.y + anchor.h + 10) : anchor.y - h - 10,
      below
    });
  }, [anchor]);
  const placed = Boolean(place);
  useEffect(() => {
    if (!placed) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [placed]);

  return (
    <div
      className='absolute inset-0 z-[54] font-google'
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClose}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={ref}
        role='menu'
        aria-label={label}
        className={cn(
          'absolute flex min-w-[196px] flex-col gap-0.5 drop-shadow-[0_6px_18px_rgb(0_0_0/.35)] transition-[scale,opacity] duration-150 starting:scale-75 starting:opacity-0',
          place?.below ? 'origin-top' : 'origin-bottom'
        )}
        style={place ? { left: place.left, top: place.top } : { visibility: 'hidden' }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          const all = [...(ref.current?.querySelectorAll('button') ?? [])];
          const at = all.indexOf(document.activeElement as HTMLButtonElement);
          const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
          if (event.key === 'Escape' || event.key === 'Tab') onClose();
          if (to === undefined) return;
          event.preventDefault();
          all[(to + all.length) % all.length]?.focus();
        }}
      >
        {items.map(({ label: text, icon, onSelect }) => (
          <button
            key={text}
            role='menuitem'
            className='flex h-[52px] items-center gap-4 rounded-[6px] bg-[#f3f3f8] px-4 text-left text-[14px] font-medium text-neutral-900 outline-none first:rounded-t-[22px] last:rounded-b-[22px] hover:bg-[#e6e6ee] focus-visible:bg-[#dfe0ea] dark:bg-[#26282e] dark:text-neutral-100 dark:hover:bg-[#30333a] dark:focus-visible:bg-[#393c45]'
            onClick={() => {
              onClose();
              onSelect();
            }}
          >
            <span className='text-[#0b57d0] dark:text-[var(--accent)]'>{icon}</span>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
