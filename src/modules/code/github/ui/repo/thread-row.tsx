import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { A } from '../context';
import { Icon } from '../icon';
import { LabelChip, When } from '../kit';
import type { ThreadRow } from './thread-list';

export function StateIcon({
  row,
  size = 16
}: {
  row: Pick<ThreadRow, 'kind' | 'state' | 'draft' | 'notPlanned'>;
  size?: number;
}): React.JSX.Element {
  if (row.state === 'merged')
    return <Icon name='git-merge' size={size} label='Merged' className='text-(--c-done)' />;
  if (row.kind === 'pull')
    return row.state === 'open' ? (
      <Icon
        name={row.draft ? 'git-pull-request-draft' : 'git-pull-request'}
        size={size}
        label={row.draft ? 'Draft' : 'Open'}
        className={row.draft ? 'text-(--c-fg2)' : 'text-(--c-open)'}
      />
    ) : (
      <Icon name='git-pull-request-closed' size={size} label='Closed' className='text-(--c-danger)' />
    );
  if (row.state === 'open')
    return <Icon name='issue-opened' size={size} label='Open' className='text-(--c-open)' />;
  return (
    <Icon
      name={row.notPlanned ? 'skip' : 'issue-closed'}
      size={size}
      label='Closed'
      className={row.notPlanned ? 'text-(--c-fg2)' : 'text-(--c-done)'}
    />
  );
}

/** `code` inside titles. */
export const Title = ({ text }: { text: string }): React.JSX.Element => (
  <>
    {text.split(/(`[^`]+`)/g).map((part, i) =>
      /^`[^`]+`$/.test(part) ? (
        <code key={i} className='rounded-md bg-(--c-pill) px-1 py-0.5 font-mono text-[0.9em]'>
          {part.slice(1, -1)}
        </code>
      ) : (
        part
      )
    )}
  </>
);

export function ThreadLine({
  row,
  repo,
  full
}: {
  row: ThreadRow;
  repo: string;
  full?: boolean;
}): React.JSX.Element {
  return (
    <li className='flex gap-2 border-t border-(--c-line-soft) px-4 py-3 first:border-t-0 hover:bg-(--c-muted)'>
      <span className='pt-1'>
        <StateIcon row={row} />
      </span>
      <div className='min-w-0 flex-1'>
        <p className='text-base leading-6 font-medium break-words'>
          <A
            to={`/${repo}/${row.kind === 'pull' ? 'pull' : 'issues'}/${row.num}`}
            className='hover:text-(--c-link) hover:underline'
          >
            <Title text={row.title} />
          </A>
          {row.labels.map((label) => (
            <span key={label.name} className='ml-1.5'>
              <LabelChip {...label} />
            </span>
          ))}
        </p>
        <p className='mt-1 text-xs text-(--c-fg2)'>
          {full && `${repo} `}#{row.num} · {row.author.login}{' '}
          <SimMark provenance={row.author.provenance} className='mx-0.5' />{' '}
          {row.state === 'open' ? 'opened' : row.state === 'merged' ? 'merged' : 'closed'}{' '}
          <When at={row.at} />
        </p>
      </div>
      {row.comments > 0 && (
        <span className={cn('flex shrink-0 items-center gap-1 self-center text-xs text-(--c-fg2)')}>
          <Icon name='comment' /> {row.comments}
        </span>
      )}
    </li>
  );
}
