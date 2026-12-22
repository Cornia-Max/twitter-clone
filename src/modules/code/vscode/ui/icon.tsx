import cn from 'clsx';
import { CODICONS } from './codicon-paths';

/** Three that the set draws with shapes instead of paths. */
const DRAWN = {
  terminal:
    'M2 2.5h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H2zm1.6 2.1.7-.7L7 7.6v.8l-2.7 2.7-.7-.7L6 8 3.6 5.6zM8 10h4v1H8v-1z',
  'list-tree': 'M1 3h9v1H1V3zm4 3.5h9v1H5v-1zM5 10h9v1H5v-1zM2.5 5h1v5.500H4v1H2.500V5z',
  'list-flat': 'M1 3h13v1H1V3zm0 3.500h13v1H1v-1zM1 10h13v1H1v-1z'
} as const;

export type CodiconName = keyof typeof CODICONS | keyof typeof DRAWN;

export function Icon({
  name,
  size = 16,
  className,
  spin
}: {
  name: CodiconName;
  size?: number;
  className?: string;
  spin?: boolean;
}): React.JSX.Element {
  const path: string =
    name in DRAWN ? DRAWN[name as keyof typeof DRAWN] : CODICONS[name as keyof typeof CODICONS];
  const large = path.startsWith('24 ');
  return (
    <svg
      viewBox={large ? '0 0 24 24' : '0 0 16 16'}
      width={size}
      height={size}
      fill='currentColor'
      fillRule='evenodd'
      clipRule='evenodd'
      aria-hidden
      className={cn('shrink-0', spin && 'animate-spin', className)}
    >
      <path d={large ? path.slice(3) : path} />
    </svg>
  );
}
