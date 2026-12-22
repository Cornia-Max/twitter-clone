import { dropNotice, patchNotice } from '../engine/ask';
import { live } from '../engine/state';
import { Icon } from './icon';
import { Button, Tool } from './kit';
import type { Notice } from '../engine/state';

const LOOK = {
  info: ['info', 'text-(--v-link)'],
  warning: ['warning', 'text-(--v-warning)'],
  error: ['error', 'text-(--v-error)']
} as const;

function One({ notice }: { notice: Notice }): React.JSX.Element {
  const [icon, colour] = LOOK[notice.severity];
  return (
    <div
      role={notice.severity === 'error' ? 'alert' : 'status'}
      className='relative overflow-hidden rounded-lg border border-(--v-widget-line) bg-(--v-widget) p-2.5 text-[13px] shadow-[0_0_8px_2px_rgb(0_0_0/.25)]'
    >
      <div className='flex items-start gap-2'>
        <Icon name={icon} className={`mt-0.5 ${colour}`} />
        <p className='min-w-0 flex-1 leading-[1.4] [overflow-wrap:anywhere]'>{notice.text}</p>
        <Tool
          icon='close'
          label='Clear Notification'
          className='-mt-1'
          onClick={() => dropNotice(notice.id)}
        />
      </div>
      {(notice.source || notice.actions.length > 0) && (
        <div className='mt-2 flex flex-wrap items-center justify-end gap-2'>
          {notice.source && <span className='mr-auto text-xs text-(--v-dim)'>Source: {notice.source}</span>}
          {notice.actions.map((action) => (
            <Button
              key={action.label}
              onClick={() => {
                dropNotice(notice.id);
                action.run();
              }}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
      {notice.busy && (
        <span aria-hidden className='absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-(--v-accent)' />
      )}
    </div>
  );
}

/** Messages in the corner, or all of them when the bell was pressed. */
export function Notices({ all, onClose }: { all: boolean; onClose: () => void }): React.JSX.Element | null {
  const { notices } = live.use((s) => ({ notices: s.notices }));
  const shown = notices.filter(({ hidden }) => all || !hidden).slice(0, all ? 30 : 3);
  if (!shown.length && !all) return null;
  return (
    <div className='pointer-events-none absolute right-3 bottom-8 z-30 flex w-[min(450px,calc(100%-24px))] flex-col justify-end gap-2'>
      {all && (
        <div className='pointer-events-auto flex items-center rounded-lg border border-(--v-widget-line) bg-(--v-widget) py-1 pr-1 pl-3 text-xs uppercase'>
          <span className='flex-1'>{shown.length ? 'Notifications' : 'No new notifications'}</span>
          <Tool
            icon='clear-all'
            label='Clear All Notifications'
            disabled={!shown.length}
            onClick={() => live.set((s) => void (s.notices = []))}
          />
          <Tool
            icon='chevron-down'
            label='Hide Notifications'
            onClick={() => {
              for (const { id } of notices) patchNotice(id, (one) => void (one.hidden = true));
              onClose();
            }}
          />
        </div>
      )}
      <div className='thin-scrollbar pointer-events-auto flex max-h-[60cqh] flex-col gap-2 overflow-y-auto'>
        {shown.map((notice) => (
          <One key={notice.id} notice={notice} />
        ))}
      </div>
    </div>
  );
}
