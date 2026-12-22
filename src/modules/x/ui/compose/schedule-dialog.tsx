import { useState } from 'react';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { Icon } from '../core/icons';
import { XButton } from '../parts/button';
import { DialogHeader, XDialog } from '../parts/dialog';
import { LabelledSelect, numbers } from './attached';
import { sendTime } from './send-time';
import type { Ms } from '@/contracts/common';

const MONTHS = Array.from({ length: 12 }, (_, value) => ({
  value,
  label: new Date(2026, value, 1).toLocaleString('en-US', { month: 'long' })
}));
const MAX_AHEAD = 548 * DAY;

export function ScheduleDialog({
  value,
  onChange,
  onClose
}: {
  value?: Ms;
  onChange: (at: Ms | undefined) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [now] = useState(() => clock.now());
  const [date, setDate] = useState(() => {
    const start = new Date(value ?? now + DAY + HOUR);
    if (!value) start.setMinutes(0, 0, 0);
    return start;
  });
  const [year, month, hour] = [date.getFullYear(), date.getMonth(), date.getHours()];
  const days = new Date(year, month + 1, 0).getDate();
  const set = (part: {
    year?: number;
    month?: number;
    day?: number;
    hour?: number;
    minute?: number;
  }): void => {
    const y = part.year ?? year;
    const m = part.month ?? month;
    const day = Math.min(part.day ?? date.getDate(), new Date(y, m + 1, 0).getDate());
    setDate(new Date(y, m, day, part.hour ?? hour, part.minute ?? date.getMinutes()));
  };
  const at = date.getTime();
  const wrong =
    at <= now
      ? 'You can’t schedule a post to send in the past.'
      : at > now + MAX_AHEAD
        ? 'You can’t schedule a post more than 18 months in the future.'
        : '';
  const pm = hour >= 12;
  const thisYear = new Date(now).getFullYear();
  return (
    <XDialog open onClose={onClose} label='Schedule'>
      <DialogHeader title='Schedule' onClose={onClose}>
        {value !== undefined && (
          <XButton
            look='text'
            size='sm'
            onClick={() => {
              onChange(undefined);
              onClose();
            }}
          >
            Clear
          </XButton>
        )}
        <XButton
          size='sm'
          disabled={!!wrong}
          onClick={() => {
            onChange(at);
            onClose();
          }}
        >
          {value === undefined ? 'Confirm' : 'Update'}
        </XButton>
      </DialogHeader>
      <div className='px-4 pb-4'>
        <p className='mt-2 flex items-center gap-2 text-(--x-dim)' aria-live='polite'>
          <Icon name='schedule' size={18} /> Will send on {sendTime(at)}
        </p>
        <h3 className='mt-4 text-(--x-dim)'>Date</h3>
        <div className='mt-1 flex gap-3'>
          <LabelledSelect
            label='Month'
            value={month}
            options={MONTHS}
            onChange={(value) => set({ month: value })}
            className='flex-2'
          />
          <LabelledSelect
            label='Day'
            value={date.getDate()}
            options={numbers(1, days)}
            onChange={(day) => set({ day })}
            className='flex-1'
          />
          <LabelledSelect
            label='Year'
            value={year}
            options={numbers(thisYear, thisYear + 2)}
            onChange={(value) => set({ year: value })}
            className='flex-1'
          />
        </div>
        {wrong && <p className='mt-1 text-[13px] text-(--x-danger)'>{wrong}</p>}
        <h3 className='mt-4 text-(--x-dim)'>Time</h3>
        <div className='mt-1 flex gap-3'>
          <LabelledSelect
            label='Hour'
            value={hour % 12 || 12}
            options={numbers(1, 12)}
            onChange={(value) => set({ hour: (value % 12) + (pm ? 12 : 0) })}
            className='flex-1'
          />
          <LabelledSelect
            label='Minute'
            value={date.getMinutes()}
            options={numbers(0, 59).map((o) => ({ ...o, label: o.label.padStart(2, '0') }))}
            onChange={(minute) => set({ minute })}
            className='flex-1'
          />
          <LabelledSelect
            label='AM/PM'
            value={pm ? 'PM' : 'AM'}
            options={[
              { value: 'AM', label: 'AM' },
              { value: 'PM', label: 'PM' }
            ]}
            onChange={(half) => set({ hour: (hour % 12) + (half === 'PM' ? 12 : 0) })}
            className='flex-1'
          />
        </div>
        <h3 className='mt-4 text-(--x-dim)'>Time zone</h3>
        <p className='text-xl'>{Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}</p>
      </div>
      <div className='border-t border-(--x-line) p-1'>
        <XButton look='text' className='px-3 py-2' onClick={() => navigate(to.scheduled)}>
          Scheduled posts
        </XButton>
      </div>
    </XDialog>
  );
}
