import { useRef } from 'react';
import cn from 'clsx';

/** Pixel-style thick slider: the whole track is the control. Click, drag, arrow keys. */
export function Slider({
  label,
  value,
  min = 0,
  onChange,
  onRelease,
  vertical,
  icon,
  className
}: {
  label: string;
  /** 0..1 */
  value: number;
  min?: number;
  onChange: (value: number) => void;
  onRelease?: () => void;
  vertical?: boolean;
  icon: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const share = (value - min) / (1 - min);
  const set = (part: number): void => onChange(min + Math.max(0, Math.min(1, part)) * (1 - min));
  const read = (event: React.PointerEvent): void => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    set(vertical ? 1 - (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width);
  };
  return (
    <div
      ref={ref}
      role='slider'
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      className={cn(
        'relative cursor-pointer touch-none overflow-hidden bg-neutral-900/10 outline-[var(--accent)] select-none focus-visible:outline-2 focus-visible:outline-offset-2 dark:bg-white/15',
        className
      )}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        read(event);
      }}
      onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && read(event)}
      onPointerUp={onRelease}
      onKeyDown={(event) => {
        const step = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[event.key];
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        set(share + step);
        onRelease?.();
      }}
    >
      <div
        className='absolute bottom-0 left-0 rounded-[inherit] bg-[var(--accent)]'
        style={
          vertical
            ? { width: '100%', height: `max(${share * 100}%, 44px)` }
            : { height: '100%', width: `max(${share * 100}%, 48px)` }
        }
      />
      <span
        className={cn(
          'pointer-events-none absolute grid place-items-center text-[var(--on-accent)]',
          vertical ? 'inset-x-0 bottom-0 h-11' : 'inset-y-0 left-0 w-12'
        )}
      >
        {icon}
      </span>
    </div>
  );
}
