/** Circle that fills while typing, warns 20 characters before the end and counts below zero. */
export function LengthRing({ used, limit }: { used: number; limit: number }): React.JSX.Element | null {
  if (!used) return null;
  const left = limit - used;
  const near = left <= 20;
  const size = near ? 30 : 20;
  const radius = near ? 14 : 9;
  const around = 2 * Math.PI * radius;
  const color = left <= 0 ? 'var(--x-danger)' : near ? '#ffd400' : 'var(--x-accent)';
  return (
    <span
      className='relative grid size-[30px] shrink-0 place-items-center'
      role='progressbar'
      aria-label='Characters used'
      aria-valuenow={used}
      aria-valuemax={limit}
    >
      {left > -10 && (
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className='overflow-visible'
          aria-hidden
        >
          <circle cx={size / 2} cy={size / 2} r={radius} fill='none' strokeWidth={2} stroke='var(--x-line)' />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill='none'
            strokeWidth={2}
            stroke={color}
            strokeLinecap='round'
            strokeDasharray={around}
            strokeDashoffset={around * (1 - Math.min(1, used / limit))}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
      )}
      {near && (
        <span className={`absolute text-[13px] ${left <= 0 ? 'text-(--x-danger)' : 'text-(--x-dim)'}`}>
          {left}
        </span>
      )}
    </span>
  );
}
