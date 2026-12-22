import { useState } from 'react';
import cn from 'clsx';
import { confirmThat, Btn, Icon, IconBtn, Switch, TAP, useAutoGrow } from '../kit';
import { save } from './actions';
import { ColorLine, editGuests, KindChips, Line, Reminders, When } from './fields';
import { momentsOf } from './form';
import { longDay, rangeText } from './look';
import type { Occurrence } from '../../engine/calendar/calendar';
import type { Form } from './form';

const fine = (form: Form): boolean => {
  const { startsAt, endsAt } = momentsOf(form);
  return endsAt >= startsAt;
};

/** One line that wraps when it gets long; Enter saves. */
function Title({
  value,
  onChange,
  onEscape,
  className,
  autoFocus
}: {
  value: string;
  onChange: (title: string) => void;
  onEscape?: () => void;
  className: string;
  autoFocus: boolean;
}): React.JSX.Element {
  const field = useAutoGrow(value, 160);
  return (
    <textarea
      ref={field}
      rows={1}
      autoFocus={autoFocus}
      enterKeyHint='done'
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onEscape) {
          event.stopPropagation();
          onEscape();
        }
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
      placeholder='Add title'
      aria-label='Title'
      className={cn(
        'block w-full resize-none bg-transparent outline-none placeholder:text-(--sub)',
        className
      )}
    />
  );
}

const GuestNames = ({ form }: { form: Form }): React.JSX.Element => (
  <span className='flex min-w-0 flex-wrap gap-1.5 py-2'>
    {form.guests.map((g) => (
      <span
        key={g.email}
        className='max-w-44 truncate rounded-md border-b-2 border-[#039BE5] bg-(--high) px-1.5 text-sm leading-6'
      >
        {g.name ?? g.email}
      </span>
    ))}
  </span>
);

/** The whole form. */
export function Editor({
  first,
  o,
  onClose
}: {
  first: Form;
  o?: Occurrence;
  onClose: () => void;
}): React.JSX.Element {
  const [form, set] = useState(first);
  const [busy, setBusy] = useState(false);
  const notes = useAutoGrow(form.notes, 320);
  const close = async (): Promise<void> => {
    if (
      JSON.stringify(form) === JSON.stringify(first) ||
      (await confirmThat({ title: 'Discard your changes?', yes: 'Discard', no: 'Keep editing' }))
    )
      onClose();
  };
  const store = async (): Promise<void> => {
    setBusy(true);
    if (await save(form, o)) onClose();
    else setBusy(false);
  };
  const input = 'w-full bg-transparent outline-none placeholder:text-(--sub)';
  const event = form.kind === 'event';
  return (
    <form
      aria-label={o ? 'Edit event' : 'New event'}
      onSubmit={(e) => (e.preventDefault(), fine(form) && void store())}
      className='flex h-full flex-col bg-(--grid)'
    >
      <header className='mx-auto flex h-16 w-full max-w-[46rem] shrink-0 items-center px-1 pr-4'>
        <IconBtn icon='close' label='Close' onClick={() => void close()} />
        <span className='flex-1' />
        <Btn look='filled' type='submit' disabled={busy || !fine(form)}>
          Save
        </Btn>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[46rem] pb-10 *:border-(--rule)'>
          <div className='border-b pr-5 pb-4 pl-16'>
            <Title
              autoFocus={!o}
              value={form.title}
              onChange={(title) => set({ ...form, title })}
              className='min-h-14 py-3 text-[26px] leading-8'
            />
            {!o && <KindChips form={form} set={set} />}
          </div>
          <div className='border-b py-1'>
            <When form={form} set={set} />
          </div>
          {event && (
            <div className='border-b'>
              <Line
                icon='group'
                onClick={() => void editGuests(form).then((guests) => guests && set({ ...form, guests }))}
                label='Add people'
              >
                {form.guests.length ? (
                  <GuestNames form={form} />
                ) : (
                  <span className='text-(--sub)'>Add people</span>
                )}
              </Line>
            </div>
          )}
          {event && (
            <div className='border-b'>
              <Line icon='videocam'>
                <input
                  value={form.link}
                  onChange={(e) => set({ ...form, link: e.target.value })}
                  type='url'
                  placeholder='Add video call or other link'
                  aria-label='Link'
                  className={cn(input, 'h-13')}
                />
              </Line>
            </div>
          )}
          {event && (
            <div className='border-b'>
              <Line icon='location_on'>
                <input
                  value={form.location}
                  onChange={(e) => set({ ...form, location: e.target.value })}
                  placeholder='Add location'
                  aria-label='Location'
                  className={cn(input, 'h-13')}
                />
              </Line>
            </div>
          )}
          <div className='border-b py-1'>
            <Reminders form={form} set={set} />
          </div>
          <div className='border-b'>
            <ColorLine form={form} set={set} />
          </div>
          <div className='flex gap-5 border-b px-5 py-4'>
            <Icon name='notes' className='text-(--sub)' />
            <textarea
              ref={notes}
              rows={1}
              value={form.notes}
              onChange={(e) => set({ ...form, notes: e.target.value })}
              placeholder={event ? 'Add description' : 'Add details'}
              aria-label='Description'
              className={cn(input, 'resize-none leading-6')}
            />
          </div>
          {event && (
            <Line icon='work'>
              <span className='flex-1'>Show me as busy</span>
              <Switch label='Show me as busy' on={form.busy} onChange={(on) => set({ ...form, busy: on })} />
            </Line>
          )}
        </div>
      </div>
    </form>
  );
}

/** The short form beside the new event's outline. */
export function QuickCreate({
  form,
  set,
  card,
  onMore,
  onClose
}: {
  form: Form;
  set: (form: Form) => void;
  card?: boolean;
  onMore: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const { startsAt, endsAt } = momentsOf(form);
  const close = async (): Promise<void> => {
    if (
      !form.title.trim() ||
      (await confirmThat({ title: 'Discard this event?', yes: 'Discard', no: 'Keep editing' }))
    )
      onClose();
  };
  return (
    <form
      aria-label='New event'
      onSubmit={(event) => {
        event.preventDefault();
        void save(form).then((saved) => saved && onClose());
      }}
      className={cn(
        'flex flex-col',
        !card && 'rounded-t-[28px] bg-(--high) pb-3 shadow-[0_-2px_10px_rgb(0_0_0/0.2)]'
      )}
    >
      {!card && (
        <button type='button' aria-label='Show all options' onClick={onMore} className='mx-auto h-5 w-20'>
          <span className='mx-auto block h-1 w-8 rounded-full bg-(--sub)/50' />
        </button>
      )}
      <header className='flex h-12 items-center justify-between pr-5 pl-2'>
        <IconBtn icon='close' label='Close' onClick={() => void close()} />
        {!card && (
          <Btn look='filled' type='submit'>
            Save
          </Btn>
        )}
      </header>
      <div className='pr-5 pl-15'>
        <Title
          autoFocus
          value={form.title}
          onChange={(title) => set({ ...form, title })}
          onEscape={() => void close()}
          className='min-h-13 border-b border-transparent py-2.5 text-[22px] leading-8 focus:border-(--primary)'
        />
        <div className='py-2'>
          <KindChips form={form} set={set} />
        </div>
      </div>
      <Line icon='schedule' onClick={onMore} label='Date and time'>
        <span className='text-sm'>
          {longDay(form.day, !card)}
          {!form.allDay && ` · ${rangeText(startsAt, endsAt)}`}
          <span className='block text-(--sub)'>{form.allDay ? 'All day' : 'Does not repeat'}</span>
        </span>
      </Line>
      {form.kind === 'event' && (
        <>
          <Line
            icon='group'
            onClick={() => void editGuests(form).then((guests) => guests && set({ ...form, guests }))}
            label='Add people'
          >
            {form.guests.length ? (
              <GuestNames form={form} />
            ) : (
              <span className='text-sm text-(--sub)'>Add people</span>
            )}
          </Line>
          <Line icon='location_on'>
            <input
              value={form.location}
              onChange={(event) => set({ ...form, location: event.target.value })}
              placeholder='Add location'
              aria-label='Location'
              className='h-13 w-full bg-transparent text-sm outline-none placeholder:text-(--sub)'
            />
          </Line>
        </>
      )}
      {card && (
        <footer className='flex justify-end gap-1 px-5 pt-3 pb-5'>
          <button
            type='button'
            onClick={onMore}
            className={cn('h-10 rounded-full px-4 text-sm font-medium text-(--primary)', TAP)}
          >
            More options
          </button>
          <Btn look='filled' type='submit'>
            Save
          </Btn>
        </footer>
      )}
    </form>
  );
}
