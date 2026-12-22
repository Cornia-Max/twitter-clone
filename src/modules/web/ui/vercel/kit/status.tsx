import cn from 'clsx';
import { clock, useNow } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { css } from './theme';
import type { Deployment } from '@/contracts/web';

export type StatusName = 'Ready' | 'Error' | 'Building' | 'Queued' | 'Canceled';

const COLOUR: Record<StatusName, string> = {
  Ready: 'var(--good)',
  Error: '#ee0000',
  Building: '#f5a623',
  Queued: 'var(--faint)',
  Canceled: 'var(--faint)'
};

export function statusOf(deployment: Deployment): StatusName {
  if (deployment.status === 'error') return deployment.error === 'Canceled' ? 'Canceled' : 'Error';
  if (deployment.status === 'building') return 'Building';
  return deployment.status === 'queued' ? 'Queued' : 'Ready';
}

export const Dot = ({ status }: { status: StatusName }): React.JSX.Element => (
  <span
    aria-hidden
    className={cn('size-2.5 shrink-0 rounded-full', status === 'Building' && css.live)}
    style={{ background: COLOUR[status] }}
  />
);

export const Status = ({ deployment }: { deployment: Deployment }): React.JSX.Element => {
  const status = statusOf(deployment);
  return (
    <span className='inline-flex items-center gap-2 text-sm whitespace-nowrap'>
      <Dot status={status} />
      {status}
    </span>
  );
};

/** '23s' or '1m 4s'. */
export function buildTime(deployment: Deployment, now = clock.now()): string {
  const begin = deployment.log[0]?.at ?? deployment.createdAt;
  const end =
    deployment.readyAt ??
    (deployment.status === 'error' ? (deployment.log.at(-1)?.at ?? begin) : Math.max(begin, now));
  const seconds = Math.max(0, Math.round((end - begin) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function BuildTime({ deployment }: { deployment: Deployment }): React.JSX.Element {
  const now = useNow(1000);
  return <span className='tabular-nums'>{buildTime(deployment, now)}</span>;
}

/** The short id in the address of a deployment page. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz123456789';

/** What the dashboard calls a deployment: nine letters and digits, in lists and in addresses. */
export function shortId(id: string): string {
  let name = '';
  for (const part of ['a', 'b'])
    for (let rest = hash(part + id), i = 0; i < 5; i++, rest = Math.floor(rest / LETTERS.length))
      name += LETTERS[rest % LETTERS.length];
  return name.slice(0, 9);
}

/** 'Dec 22, 2027' */
export const longDay = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
