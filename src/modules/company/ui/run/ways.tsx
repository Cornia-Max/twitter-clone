import cn from 'clsx';
import { FOCUS } from '../look';

const WAYS = [
  { path: '/new', label: 'Start your own' },
  { path: '/run', label: 'Run one that exists' }
] as const;

/** The two ways to a company, side by side at the top of both. */
export function Ways({
  at,
  go,
  className
}: {
  at: (typeof WAYS)[number]['path'];
  go: (path: string) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <nav
      aria-label='How to begin'
      className={cn('flex rounded-full bg-black/7 p-1 dark:bg-white/10', className)}
    >
      {WAYS.map(({ path, label }) => (
        <button
          key={path}
          type='button'
          aria-current={path === at ? 'page' : undefined}
          onClick={() => path !== at && go(path)}
          className={cn(
            'h-10 min-w-0 flex-1 truncate rounded-full px-3 text-[14px] font-semibold transition-colors',
            FOCUS,
            path === at
              ? 'bg-white text-[#15181d] shadow-sm dark:bg-[#343943] dark:text-[#eceef2]'
              : 'opacity-75'
          )}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
