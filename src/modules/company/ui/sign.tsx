import { useRef } from 'react';
import cn from 'clsx';
import { PenLine, RotateCcw } from 'lucide-react';
import { playerName } from '@/world/player';
import { FILL, FOCUS, QUIET, SIGNATURE } from './look';
import { Link } from './parts';

/** Typed, or drawn with the finger. `strokes` is null while they type and '' while the pad is still empty. */
export function Sign({
  value,
  strokes,
  wanted,
  onType,
  onDraw
}: {
  value: string;
  strokes: string | null;
  /** The button was pressed without a signature. */
  wanted: boolean;
  onType: (value: string) => void;
  onDraw: (strokes: string | null) => void;
}): React.JSX.Element {
  const pad = useRef<SVGSVGElement>(null);
  const down = useRef(false);
  const point = (event: React.PointerEvent): string => {
    const rect = pad.current!.getBoundingClientRect();
    const scale = Math.max(300 / rect.width, 60 / rect.height);
    return `${((event.clientX - rect.left) * scale).toFixed(1)} ${((event.clientY - rect.top) * scale).toFixed(1)}`;
  };
  const name = playerName();
  const drawing = strokes !== null;
  return (
    <div>
      <div className='mb-1.5 flex items-center justify-between'>
        <span className='text-[15px] font-semibold'>Your signature</span>
        <Link className='flex items-center gap-1.5' onClick={() => onDraw(drawing ? null : '')}>
          {drawing ? 'Type it' : 'Draw it'}
        </Link>
      </div>
      <div
        className={cn(
          'relative h-[76px] overflow-hidden rounded-[20px]',
          FILL,
          wanted && 'ring-2 ring-[#c02b2b] dark:ring-[#ff9a92]'
        )}
      >
        {drawing ? (
          <>
            <svg
              ref={pad}
              aria-label='Draw your signature here'
              role='img'
              className='absolute inset-0 size-full cursor-crosshair touch-none'
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                down.current = true;
                onDraw(`${strokes.slice(-6000)}M${point(event)}`);
              }}
              onPointerMove={(event) => down.current && onDraw(`${strokes}L${point(event)}`)}
              onPointerUp={() => (down.current = false)}
              onPointerCancel={() => (down.current = false)}
              viewBox='0 0 300 60'
              preserveAspectRatio='xMinYMin meet'
            >
              <path
                d={strokes}
                fill='none'
                stroke='currentColor'
                strokeWidth={2.4}
                strokeLinecap='round'
                strokeLinejoin='round'
              />
            </svg>
            {!strokes && (
              <span
                className={cn(
                  'pointer-events-none absolute inset-0 grid place-items-center text-[15px]',
                  QUIET
                )}
              >
                Sign here with your finger
              </span>
            )}
            {strokes && (
              <button
                type='button'
                aria-label='Start again'
                onClick={() => onDraw('')}
                className={cn(
                  'absolute top-1/2 right-2 grid size-11 -translate-y-1/2 place-items-center rounded-full',
                  QUIET,
                  FOCUS
                )}
              >
                <RotateCcw size={18} aria-hidden />
              </button>
            )}
          </>
        ) : (
          <>
            <input
              aria-label='Type your name to sign'
              value={value}
              maxLength={60}
              autoComplete='off'
              spellCheck={false}
              onChange={(event) => onType(event.target.value)}
              className={cn('size-full bg-transparent px-5 text-[31px] outline-none', !value && 'text-[0px]')}
              style={{ fontFamily: SIGNATURE }}
            />
            {!value && (
              <button
                type='button'
                onClick={() => onType(name)}
                className={cn(
                  'absolute inset-1 flex items-center justify-center gap-2.5 rounded-[16px] text-[16px] font-medium',
                  FOCUS
                )}
              >
                <PenLine size={19} aria-hidden className='text-(--co-text)' /> Tap to sign as {name}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
