import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { law } from '../../engine/state';
import { courtTime } from '../route';
import { Card, due, openTasks, SOFT, weekday } from './parts';
import type { Engagement, MatterTask } from '../../engine/state';

type Go = (to: string) => void;

/** Tasks that are about a paper open it; the others are ticked off. */
export function TaskRow({
  matter,
  task,
  now,
  go
}: {
  matter: Engagement;
  task: MatterTask;
  now: number;
  go: Go;
}): React.JSX.Element {
  const doc =
    matter.documents.find(({ id }) => id === task.id) ??
    (matter.status === 'proposed' ? matter.documents.find(({ kind }) => kind === 'engagement') : undefined);
  const when = task.dueAt ? due(task.dueAt, now) : null;
  return (
    <div className='relative flex items-start gap-3 border-t border-[#e7ecf0] py-3 pr-4 pl-5 first:border-t-0'>
      <span
        className={cn(
          'absolute inset-y-1.5 left-1.5 w-[3px] rounded-full',
          task.doneAt ? 'bg-[#1a8245]' : when?.late ? 'bg-[#c20e2b]' : 'bg-[#f0a02c]'
        )}
      />
      <input
        type='checkbox'
        aria-label={`Done: ${task.what}`}
        className='mt-0.5 size-[18px] accent-[#006cd8]'
        checked={!!task.doneAt}
        disabled={!!doc}
        onChange={() =>
          law.set((s) => {
            const mine = s.engagements[matter.id].tasks.find(({ id }) => id === task.id);
            if (!mine) return;
            if (mine.doneAt) delete mine.doneAt;
            else mine.doneAt = now;
          })
        }
      />
      <button
        className='min-w-0 flex-1 text-left disabled:cursor-default'
        disabled={!doc}
        onClick={() => doc && go(`documents/${doc.id}`)}
      >
        <span className={cn('block', task.doneAt && 'line-through opacity-60')}>{task.what}</span>
        {when && !task.doneAt && (
          <span className={cn('text-[13px]', when.late ? 'text-[#c20e2b]' : SOFT)}>{when.text}</span>
        )}
      </button>
    </div>
  );
}

export function Tasks({ matter, go }: { matter: Engagement; go: Go }): React.JSX.Element {
  const now = useNow(60_000);
  const open = openTasks(matter);
  const done = matter.tasks.filter(({ doneAt }) => doneAt).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  return (
    <div className='mx-auto max-w-[720px] space-y-4 p-3 @2xl:p-5'>
      <h2 className='text-[20px] font-semibold'>Tasks</h2>
      {open.length ? (
        <Card className='overflow-hidden p-0'>
          {open.map((task) => (
            <TaskRow key={task.id} matter={matter} task={task} now={now} go={go} />
          ))}
        </Card>
      ) : (
        <p className={SOFT}>You have no open tasks.</p>
      )}
      {done.length > 0 && (
        <>
          <h3 className='font-semibold'>Completed</h3>
          <Card className='overflow-hidden p-0'>
            {done.map((task) => (
              <TaskRow key={task.id} matter={matter} task={task} now={now} go={go} />
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

/** What the case itself has set: hearings and dates to keep. */
export function Events({ matter }: { matter: Engagement }): React.JSX.Element {
  const now = useNow(60_000);
  const file = law.use((s) => s.cases)[matter.caseId ?? ''];
  const events = file
    ? [
        ...(file.hearingAt
          ? [{ id: 'hearing', at: file.hearingAt, what: `Hearing: ${file.title}`, where: file.court }]
          : []),
        ...file.deadlines
          .filter(({ metAt, missedAt }) => !metAt && !missedAt)
          .map((d) => ({ id: d.id, at: d.dueAt, what: d.what, where: `Deadline for ${file[d.side].name}` }))
      ].sort((a, b) => a.at - b.at)
    : [];
  const coming = events.filter(({ at }) => at > now);
  return (
    <div className='mx-auto max-w-[720px] space-y-4 p-3 @2xl:p-5'>
      <h2 className='text-[20px] font-semibold'>Events</h2>
      {coming.length ? (
        coming.map((event) => (
          <Card key={event.id} className='flex gap-4 p-4'>
            <span className='w-24 shrink-0 font-medium text-[#0a4a9c]'>{weekday(event.at)}</span>
            <span className='min-w-0'>
              <span className='block font-medium'>{event.what}</span>
              <span className={cn(SOFT, 'text-[14px]')}>
                {event.where}
                {event.id === 'hearing' && `, ${courtTime(event.at)}`}
              </span>
            </span>
          </Card>
        ))
      ) : (
        <p className={SOFT}>Nothing is scheduled.</p>
      )}
    </div>
  );
}
