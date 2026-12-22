import cn from 'clsx';

interface SpinnerProps {
  size?: number;
  /** Any CSS colour; the text colour by default. */
  color?: string;
  /** `arc` most of the web, `ring` an arc on a pale track (X, Stripe), `android` Material's growing arc. */
  variant?: 'arc' | 'ring' | 'android';
  strokeWidth?: number;
  label?: string;
  className?: string;
}

/** Indeterminate progress. */
export function Spinner({
  size = 24,
  color = 'currentColor',
  variant = 'ring',
  strokeWidth = 3,
  label = 'Loading',
  className
}: SpinnerProps): React.JSX.Element {
  const r = 12 - strokeWidth / 2;
  const around = 2 * Math.PI * r;
  return (
    <span
      role='progressbar'
      aria-label={label}
      className={cn('inline-block shrink-0 leading-none', className)}
    >
      <svg
        viewBox='0 0 24 24'
        width={size}
        height={size}
        fill='none'
        stroke={color}
        strokeWidth={strokeWidth}
        aria-hidden
      >
        {variant === 'ring' && <circle cx={12} cy={12} r={r} opacity={0.22} />}
        <circle
          cx={12}
          cy={12}
          r={r}
          strokeLinecap={variant === 'android' ? 'round' : 'butt'}
          strokeDasharray={`${around * 0.27} ${around}`}
        >
          <animateTransform
            attributeName='transform'
            type='rotate'
            from='0 12 12'
            to='360 12 12'
            dur={variant === 'android' ? '1.6s' : '0.75s'}
            repeatCount='indefinite'
          />
          {variant === 'android' && (
            <>
              <animate
                attributeName='stroke-dasharray'
                values={`1 ${around};${around * 0.75} ${around};${around * 0.75} ${around}`}
                dur='1.4s'
                repeatCount='indefinite'
              />
              <animate
                attributeName='stroke-dashoffset'
                values={`0;${-around * 0.2};${-around * 0.98}`}
                dur='1.4s'
                repeatCount='indefinite'
              />
            </>
          )}
        </circle>
      </svg>
    </span>
  );
}
