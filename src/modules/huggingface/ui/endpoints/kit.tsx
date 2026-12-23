import cn from 'clsx';
import { openUrl } from '@/os/api';
import { useNav } from '../kit';
import type { AnchorHTMLAttributes } from 'react';
import type { Endpoint, Stage } from '../../engine/endpoints/state';

/** A link of this site ('/new'), or a full address anywhere else. */
export function Go({
  to,
  children,
  ...rest
}: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>): React.JSX.Element {
  const go = useGo();
  return (
    <a
      {...rest}
      href={to.startsWith('/') ? `https://endpoints.huggingface.co${to}` : to}
      onClick={(event) => {
        event.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
export function useGo(): (to: string) => void {
  const { navigate } = useNav();
  return (to) => (to.startsWith('/') ? navigate(to) : openUrl(to));
}
export const pathOf = ({ owner, name }: Pick<Endpoint, 'owner' | 'name'>, tab = ''): string =>
  `/${owner}/endpoints/${name}${tab && `/${tab}`}`;

const STAGES: Record<Stage, [label: string, look: string, dot: string]> = {
  pending: [
    'Pending',
    'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
    'bg-gray-400 animate-pulse'
  ],
  initializing: [
    'Initializing',
    'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300',
    'bg-blue-500 animate-pulse'
  ],
  running: [
    'Running',
    'border-green-200 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950/60 dark:text-green-300',
    'bg-green-500'
  ],
  paused: [
    'Paused',
    'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
    'bg-gray-400'
  ],
  scaledToZero: [
    'Scaled to Zero',
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300',
    'bg-indigo-400'
  ],
  failed: [
    'Failed',
    'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300',
    'bg-red-500'
  ]
};
export function StageBadge({ stage }: { stage: Stage }): React.JSX.Element {
  const [label, look, dot] = STAGES[stage];
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium',
        look
      )}
    >
      <span className={cn('size-1.5 rounded-full', dot)} />
      {label}
    </span>
  );
}
export const blue =
  'inline-flex cursor-pointer items-center justify-center rounded-lg bg-linear-to-b from-blue-500 to-blue-600 px-4 font-medium whitespace-nowrap text-white hover:to-blue-700 disabled:cursor-default disabled:opacity-50';
export const sheet = 'rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-[#0b0f19]';
