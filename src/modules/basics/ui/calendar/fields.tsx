import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { findActor } from '@/world/actors';
import { Dialog } from '@/ui/dialog';
import { calendar, COLORS, EVENT_COLORS } from '../../engine/calendar/calendar';
import { describeRule, weekdayInMonth } from '../../engine/calendar/recurrence';
import { actorBehind, findContacts, useContacts } from '../../engine/contacts';
import {
  addMonths,
  dayText,
  deviceZone,
  minutesAt,
  minutesText,
  momentOf,
  offsetText,
  partsOfDay,
  weekdayOf,
  zoneName,
  dayAt,
  addDays
} from '../../engine/time';
import { CITIES } from '../clock/cities';
import { Btn, Check, choose, Empty, Face, Icon, IconBtn, SearchField, Switch, TAP, usePalette } from '../kit';
import { pickDate, pickTime } from '../pickers';
import { ask } from '../root';
import { colorName, reminderText, setAllDay, startAt } from './form';
import { shortDay } from './look';
import type { Guest } from '../../engine/calendar/calendar';
import type { Rule } from '../../engine/calendar/recurrence';
import type { IconName } from '../kit';
import type { Form } from './form';

const PANEL = 'flex max-h-[84%] w-[22rem] flex-col rounded-[28px] bg-(--surface) dark:bg-(--high)';

export interface FieldsProps {
  form: Form;
  set: (form: Form) => void;
}

export function Line({
  icon,
  children,
  className,
  onClick,
  label
}: {
  icon?: IconName;
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  label?: string;
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={label}
      className={cn(
        'flex min-h-13 w-full items-center gap-5 px-5 text-left text-base',
        onClick && TAP,
        className
      )}
    >
      <span className='w-6 shrink-0 text-(--sub)'>{icon && <Icon name={icon} />}</span>
      {children}
    </Tag>
  );
}

/** Dates, times, time zone and repeats. */
export function When({ form, set }: FieldsProps): React.JSX.Element {
  const { hour24 } = calendar.use();
  const task = form.kind === 'task';
  const time = (minutes: number): string => minutesText(minutes, { hour24 });
  const cell = cn('h-11 rounded-lg px-1', TAP);
  const wrong = form.endDay < form.day || (!form.allDay && form.endDay === form.day && form.end < form.start);
  const away = form.zone !== deviceZone();
  return (
    <>
      <Line icon='schedule'>
        <span className='flex-1'>All day</span>
        <Switch label='All day' on={form.allDay} onChange={(on) => set(setAllDay(form, on))} />
      </Line>
      <div className='flex items-center justify-between pr-4 pl-15'>
        <button
          type='button'
          aria-label='Start date'
          className={cell}
          onClick={() =>
            void pickDate(form.day, { title: 'Start date' }).then(
              (day) => day && set(startAt(form, day, form.start))
            )
          }
        >
          {shortDay(form.day)}
        </button>
        {!form.allDay && (
          <button
            type='button'
            aria-label='Start time'
            className={cell}
            onClick={() =>
              void pickTime(form.start, 'Start time').then(
                (start) => start !== undefined && set(startAt(form, form.day, start))
              )
            }
          >
            {time(form.start)}
          </button>
        )}
      </div>
      {!task && (
        <div className={cn('flex items-center justify-between pr-4 pl-15', wrong && 'text-(--error)')}>
          <button
            type='button'
            aria-label='End date'
            className={cell}
            onClick={() =>
              void pickDate(form.endDay, { title: 'End date' }).then(
                (endDay) => endDay && set({ ...form, endDay })
              )
            }
          >
            {shortDay(form.endDay)}
          </button>
          {!form.allDay && (
            <button
              type='button'
              aria-label='End time'
              className={cell}
              onClick={() =>
                void pickTime(form.end, 'End time').then(
                  (end) =>
                    end !== undefined &&
                    set({
                      ...form,
                      end,
                      endDay:
                        end < form.start && form.endDay === form.day ? addDays(form.day, 1) : form.endDay
                    })
                )
              }
            >
              {time(form.end)}
            </button>
          )}
        </div>
      )}
      {!form.allDay && (
        <Line
          icon='public'
          onClick={() => void pickZone(form.zone).then((zone) => zone && set({ ...form, zone }))}
          label='Time zone'
        >
          <span className='min-w-0 py-2'>
            <span className='block truncate'>{zoneName(clock.now(), form.zone)}</span>
            {away && (
              <span className='block text-sm text-(--sub)'>
                {(() => {
                  const at = momentOf(form.day, form.start, form.zone);
                  return `${shortDay(dayAt(at, deviceZone()))}, ${time(minutesAt(at, deviceZone()))} where you are`;
                })()}
              </span>
            )}
          </span>
        </Line>
      )}
      <Line
        icon='repeat'
        onClick={() => void pickRule(form).then((picked) => picked && set({ ...form, rule: picked.rule }))}
        label='Repeat'
      >
        <span className='py-2'>{form.rule ? describeRule(form.rule, form.day) : 'Does not repeat'}</span>
      </Line>
    </>
  );
}

export async function pickZone(value: string): Promise<string | undefined> {
  return ask<string>((close) => <Zones value={value} close={close} />);
}
function Zones({ value, close }: { value: string; close: (zone?: string) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const now = clock.now();
  const wanted = text.trim().toLowerCase();
  const list = wanted
    ? CITIES.filter(
        (c) =>
          `${c.name} ${c.place} ${c.zone}`.toLowerCase().includes(wanted) ||
          zoneName(now, c.zone).toLowerCase().includes(wanted)
      ).slice(0, 60)
    : [
        ...new Set([
          deviceZone(),
          value,
          'America/New_York',
          'America/Los_Angeles',
          'Europe/London',
          'Europe/Berlin',
          'Asia/Kolkata',
          'Asia/Shanghai',
          'Asia/Tokyo'
        ])
      ].map((zone) => ({
        key: zone,
        name: zoneName(now, zone),
        place: zone.split('/').at(-1)?.replace(/_/g, ' ') ?? '',
        zone
      }));
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Time zone'
      className={cn(usePalette(), PANEL, 'h-[34rem] overflow-hidden')}
    >
      <SearchField
        value={text}
        onChange={setText}
        onClose={() => close()}
        placeholder='Search for a city or time zone'
        className='border-b border-(--line)'
      />
      <div className='min-h-0 flex-1 overflow-y-auto py-2'>
        {list.map((c) => (
          <button
            key={c.key}
            type='button'
            onClick={() => close(c.zone)}
            className={cn('flex min-h-14 w-full items-center gap-3 px-6 text-left', TAP)}
          >
            <span className='min-w-0 flex-1'>
              <span className='block truncate'>{c.name}</span>
              <span className='block truncate text-sm text-(--sub)'>
                {offsetText(now, c.zone)} {c.place}
              </span>
            </span>
            {c.zone === value && <Icon name='check' className='text-(--primary)' />}
          </button>
        ))}
        {!list.length && <Empty icon='public' title='No matches' />}
      </div>
    </Dialog>
  );
}

async function pickRule(form: Form): Promise<{ rule?: Rule } | undefined> {
  const { day, rule } = form;
  const weekday = weekdayOf(day);
  const simple: Rule[] = [
    { freq: 'day', every: 1 },
    { freq: 'week', every: 1, days: [weekday] },
    { freq: 'month', every: 1 },
    { freq: 'month', every: 1, byWeekday: true },
    { freq: 'year', every: 1 },
    { freq: 'week', every: 1, days: [1, 2, 3, 4, 5] }
  ];
  const same = (a: Rule, b?: Rule): boolean => !!b && describeRule(a, day) === describeRule(b, day);
  const at = simple.findIndex((r) => same(r, rule));
  const chosen = await choose<number>({
    title: 'Repeat',
    value: rule ? (at < 0 ? 99 : at) : -1,
    options: [
      { label: 'Does not repeat', value: -1 },
      ...simple.map((r, value) => ({ label: describeRule(r, day), value })),
      ...(rule && at < 0 ? [{ label: describeRule(rule, day), value: 99 }] : []),
      { label: 'Custom…', value: 100 }
    ]
  });
  if (chosen === undefined || chosen === 99) return;
  if (chosen === 100) {
    const custom = await ask<Rule>((close) => (
      <CustomRule first={rule ?? simple[1]} day={day} close={close} />
    ));
    return custom && { rule: custom };
  }
  return { rule: chosen < 0 ? undefined : simple[chosen] };
}

function CustomRule({
  first,
  day,
  close
}: {
  first: Rule;
  day: string;
  close: (rule?: Rule) => void;
}): React.JSX.Element {
  const [rule, setRule] = useState<Rule>({ days: [weekdayOf(day)], ...first });
  const [every, setEvery] = useState(String(first.every));
  const [ends, setEnds] = useState<'never' | 'on' | 'after'>(
    first.until ? 'on' : first.count ? 'after' : 'never'
  );
  const [until, setUntil] = useState(first.until ?? addMonths(day, 3));
  const [count, setCount] = useState(String(first.count ?? 13));
  const n = Number(every);
  const times = Number(count);
  const valid =
    n >= 1 &&
    n <= 99 &&
    (ends !== 'after' || (times >= 1 && times <= 730)) &&
    (ends !== 'on' || until >= day);
  const box = 'h-10 rounded-lg bg-(--highest) px-3 outline-none focus:ring-2 focus:ring-(--primary)';
  const days = rule.days ?? [];
  const radio = (value: typeof ends, label: string, children?: React.ReactNode): React.JSX.Element => (
    <div className='flex h-13 items-center gap-3'>
      <button
        type='button'
        role='radio'
        aria-checked={ends === value}
        onClick={() => setEnds(value)}
        className={cn('flex h-11 items-center gap-3 rounded-lg pr-2', TAP)}
      >
        <Check round on={ends === value} /> {label}
      </button>
      {children}
    </div>
  );
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Custom recurrence'
      className={cn(usePalette(), PANEL, 'overflow-y-auto p-6')}
    >
      <h2 className='text-xl'>Custom recurrence</h2>
      <div className='mt-5 flex items-center gap-3'>
        Repeat every
        <input
          inputMode='numeric'
          value={every}
          onChange={(event) => setEvery(event.target.value.replace(/\D/g, '').slice(0, 2))}
          aria-label='Number'
          className={cn(box, 'w-14 text-center')}
        />
        <select
          value={rule.freq}
          onChange={(event) => setRule({ ...rule, freq: event.target.value as Rule['freq'] })}
          aria-label='Unit'
          className={cn(box, 'w-auto border-0 pr-8 text-base')}
        >
          {(['day', 'week', 'month', 'year'] as const).map((unit) => (
            <option key={unit} value={unit}>
              {unit}
              {n === 1 ? '' : 's'}
            </option>
          ))}
        </select>
      </div>
      {rule.freq === 'week' && (
        <>
          <p className='mt-5 text-sm text-(--sub)'>Repeats on</p>
          <div className='mt-2 flex justify-between'>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, d) => {
              const on = days.includes(d);
              return (
                <button
                  key={d}
                  type='button'
                  aria-label={dayText(addDays('2023-01-01', d), { weekday: 'long' })}
                  aria-pressed={on}
                  onClick={() =>
                    (!on || days.length > 1) &&
                    setRule({ ...rule, days: on ? days.filter((x) => x !== d) : [...days, d] })
                  }
                  className={cn(
                    'size-9 rounded-full text-sm',
                    on ? 'bg-(--primary) text-(--on-primary)' : 'bg-(--highest)',
                    TAP
                  )}
                >
                  {letter}
                </button>
              );
            })}
          </div>
        </>
      )}
      {rule.freq === 'month' && (
        <select
          value={rule.byWeekday ? 'weekday' : 'date'}
          onChange={(event) => setRule({ ...rule, byWeekday: event.target.value === 'weekday' })}
          aria-label='Day of the month'
          className={cn(box, 'mt-4 w-full border-0 text-base')}
        >
          <option value='date'>Monthly on day {partsOfDay(day)[2]}</option>
          <option value='weekday'>Monthly {weekdayInMonth(day)}</option>
        </select>
      )}
      <p className='mt-5 text-sm text-(--sub)'>Ends</p>
      <div role='radiogroup' aria-label='Ends'>
        {radio('never', 'Never')}
        {radio(
          'on',
          'On',
          <button
            type='button'
            disabled={ends !== 'on'}
            onClick={() => void pickDate(until, { title: 'Ends on', min: day }).then((d) => d && setUntil(d))}
            className={cn(box, 'ml-auto disabled:opacity-50')}
          >
            {dayText(until, { month: 'short', day: 'numeric', year: 'numeric' })}
          </button>
        )}
        {radio(
          'after',
          'After',
          <span className={cn('ml-auto flex items-center gap-2', ends !== 'after' && 'opacity-50')}>
            <input
              inputMode='numeric'
              disabled={ends !== 'after'}
              value={count}
              onChange={(event) => setCount(event.target.value.replace(/\D/g, '').slice(0, 3))}
              aria-label='Occurrences'
              className={cn(box, 'w-16 text-center')}
            />
            {times === 1 ? 'occurrence' : 'occurrences'}
          </span>
        )}
      </div>
      <div className='mt-4 flex justify-end gap-1'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn
          disabled={!valid}
          onClick={() =>
            close({
              freq: rule.freq,
              every: n,
              ...(rule.freq === 'week' && { days: [...days].sort() }),
              ...(rule.freq === 'month' && rule.byWeekday && { byWeekday: true }),
              ...(ends === 'on' && { until }),
              ...(ends === 'after' && { count: times })
            })
          }
        >
          Done
        </Btn>
      </div>
    </Dialog>
  );
}

export function Reminders({ form, set }: FieldsProps): React.JSX.Element {
  const add = async (): Promise<void> => {
    const usual = form.allDay ? [-540, 900, 2340, 9540] : [0, 5, 10, 15, 30, 60, 1440];
    const chosen = await choose<number>({
      title: 'Add notification',
      options: [
        ...usual
          .filter((r) => !form.reminders.includes(r))
          .map((value) => ({ label: reminderText(value, form.allDay), value })),
        { label: 'Custom…', value: NaN }
      ]
    });
    if (chosen === undefined) return;
    const value = Number.isNaN(chosen)
      ? await ask<number>((close) => <CustomReminder allDay={form.allDay} close={close} />)
      : chosen;
    if (value !== undefined)
      set({ ...form, reminders: [...new Set([...form.reminders, value])].sort((a, b) => a - b) });
  };
  return (
    <>
      {form.reminders.map((value, i) => (
        <Line key={value} icon={i ? undefined : 'notifications'} className='pr-2'>
          <span className='flex-1'>{reminderText(value, form.allDay)}</span>
          <IconBtn
            icon='close'
            label='Remove notification'
            size={40}
            iconSize={20}
            onClick={() => set({ ...form, reminders: form.reminders.filter((r) => r !== value) })}
          />
        </Line>
      ))}
      {form.reminders.length < 5 && (
        <Line icon={form.reminders.length ? undefined : 'notifications'} onClick={() => void add()}>
          <span className='text-(--sub)'>Add notification</span>
        </Line>
      )}
    </>
  );
}

const UNITS = { minutes: 1, hours: 60, days: 1440, weeks: 10080 };
function CustomReminder({
  allDay,
  close
}: {
  allDay: boolean;
  close: (minutes?: number) => void;
}): React.JSX.Element {
  const [text, setText] = useState(allDay ? '1' : '45');
  const [unit, setUnit] = useState<keyof typeof UNITS>(allDay ? 'days' : 'minutes');
  const [time, setTime] = useState(540);
  const minutes = Number(text) * UNITS[unit] - (allDay ? time : 0);
  const units = (Object.keys(UNITS) as (keyof typeof UNITS)[]).slice(allDay ? 2 : 0);
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Custom notification'
      className={cn(usePalette(), PANEL, 'p-6')}
    >
      <h2 className='text-xl'>Custom notification</h2>
      <input
        autoFocus
        inputMode='numeric'
        value={text}
        onChange={(event) => setText(event.target.value.replace(/\D/g, '').slice(0, 4))}
        aria-label='How long before'
        className='mt-4 h-12 border-b-2 border-(--primary) bg-transparent text-xl outline-none'
      />
      <div role='radiogroup' className='mt-3'>
        {units.map((name) => (
          <button
            key={name}
            type='button'
            role='radio'
            aria-checked={unit === name}
            onClick={() => setUnit(name)}
            className={cn('flex h-12 w-full items-center gap-4 rounded-lg', TAP)}
          >
            <Check round on={unit === name} /> {name[0].toUpperCase() + name.slice(1)} before
          </button>
        ))}
      </div>
      {allDay && (
        <button
          type='button'
          onClick={() => void pickTime(time, 'Time').then((t) => t !== undefined && setTime(t))}
          className={cn('flex h-12 items-center rounded-lg text-left', TAP)}
        >
          At {minutesText(time, { hour24: calendar.get().hour24 })}
        </button>
      )}
      <div className='mt-3 flex justify-end'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn disabled={!text || minutes > 40320} onClick={() => close(minutes)}>
          Done
        </Btn>
      </div>
    </Dialog>
  );
}

export function ColorLine({ form, set }: FieldsProps): React.JSX.Element {
  const { colors } = calendar.use();
  const usual = form.kind === 'task' ? colors.tasks : colors.events;
  const color = form.color ?? usual;
  return (
    <Line
      onClick={() =>
        void pickColor(color, usual, EVENT_COLORS).then(
          (picked) => picked && set({ ...form, color: picked === usual ? undefined : picked })
        )
      }
      label='Color'
    >
      <span className='-ml-11 grid size-6 place-items-center'>
        <span className='size-5 rounded-full' style={{ backgroundColor: color }} />
      </span>
      <span>{form.color ? colorName(color) : 'Default color'}</span>
    </Line>
  );
}
export const pickColor = (
  value: string,
  usual: string | undefined,
  colors = COLORS
): Promise<string | undefined> =>
  choose<string>({
    title: 'Color',
    value,
    options: [
      ...colors.filter(([, hex]) => hex !== usual),
      ...(usual ? [['Default color', usual] as [string, string]] : [])
    ].map(([label, hex]) => ({ label, value: hex, color: hex }))
  });

/** Everyone who comes, and a search for more. */
export function Guests({ form, set, onDone }: FieldsProps & { onDone?: () => void }): React.JSX.Element {
  const contacts = useContacts();
  const [text, setText] = useState('');
  const wanted = text.trim();
  const taken = new Set(form.guests.map(({ email }) => email.toLowerCase()));
  const found = wanted
    ? findContacts(contacts, wanted)
        .filter((c) => c.emails[0] && !taken.has(c.emails[0].value.toLowerCase()))
        .slice(0, 6)
    : [];
  const isMail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(wanted) && !taken.has(wanted.toLowerCase());
  const add = (guest: Omit<Guest, 'response'>): void => {
    set({ ...form, guests: [...form.guests, { ...guest, response: 'pending' }] });
    setText('');
  };
  const addTyped = (): void => {
    const actor = findActor('email', wanted);
    add({ email: wanted, name: actor?.name, actorId: actor?.id });
  };
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div className='flex h-14 shrink-0 items-center gap-3 border-b border-(--line) px-5'>
        <Icon name='person_search' className='text-(--sub)' />
        <input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const [first] = found;
            if (first) add({ email: first.emails[0].value, name: first.name, actorId: actorBehind(first) });
            else if (isMail) addTyped();
            else if (!wanted) onDone?.();
          }}
          placeholder='Add people'
          aria-label='Add people'
          className='h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--sub)'
        />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto py-2'>
        {found.map((c) => (
          <button
            key={c.id}
            type='button'
            onClick={() => add({ email: c.emails[0].value, name: c.name, actorId: actorBehind(c) })}
            className={cn('flex min-h-15 w-full items-center gap-4 px-5 text-left', TAP)}
          >
            <Face name={c.name} src={c.photo} size={36} />
            <span className='min-w-0'>
              <span className='block truncate'>{c.name}</span>
              <span className='block truncate text-sm text-(--sub)'>{c.emails[0].value}</span>
            </span>
          </button>
        ))}
        {isMail && !found.length && (
          <button
            type='button'
            onClick={addTyped}
            className={cn('flex min-h-15 w-full items-center gap-4 px-5 text-left', TAP)}
          >
            <Face name={wanted} size={36} />
            <span className='min-w-0'>
              <span className='block truncate'>{wanted}</span>
              <span className='block text-sm text-(--sub)'>
                Not in your contacts: this phone sends them nothing
              </span>
            </span>
          </button>
        )}
        {wanted && !found.length && !isMail && (
          <p className='px-5 py-4 text-sm text-(--sub)'>
            No contact with an email address matches. You can type a whole address.
          </p>
        )}
        {!wanted &&
          form.guests.map((guest) => (
            <div key={guest.email} className='flex min-h-15 items-center gap-4 pr-2 pl-5'>
              <Face
                name={guest.name ?? guest.email}
                src={contacts.find((c) => c.actorId === guest.actorId)?.photo}
                size={36}
              />
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{guest.name ?? guest.email}</span>
                {guest.name && <span className='block truncate text-sm text-(--sub)'>{guest.email}</span>}
              </span>
              <IconBtn
                icon='close'
                label={`Remove ${guest.name ?? guest.email}`}
                size={40}
                iconSize={20}
                onClick={() => set({ ...form, guests: form.guests.filter((g) => g !== guest) })}
              />
            </div>
          ))}
        {!wanted && !form.guests.length && (
          <p className='px-5 py-4 text-sm text-(--sub)'>Invited people answer when they see it.</p>
        )}
      </div>
    </div>
  );
}
export const editGuests = (form: Form): Promise<Guest[] | undefined> =>
  ask<Guest[]>((close) => <GuestDialog form={form} close={close} />);
function GuestDialog({
  form: first,
  close
}: {
  form: Form;
  close: (guests?: Guest[]) => void;
}): React.JSX.Element {
  const [form, set] = useState(first);
  return (
    <Dialog
      open
      onClose={() => close(form.guests)}
      label='Guests'
      fullScreenOnNarrow
      className={cn(
        usePalette(),
        'flex h-[34rem] w-[28rem] flex-col rounded-[28px] bg-(--surface) dark:bg-(--high)'
      )}
    >
      <header className='flex h-16 shrink-0 items-center gap-2 pr-4 pl-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={() => close(form.guests)} />
        <h2 className='flex-1 text-xl'>Guests</h2>
        <Btn look='filled' onClick={() => close(form.guests)}>
          Done
        </Btn>
      </header>
      <Guests form={form} set={set} onDone={() => close(form.guests)} />
    </Dialog>
  );
}

export function KindChips({ form, set }: FieldsProps): React.JSX.Element {
  return (
    <div role='radiogroup' aria-label='Type' className='flex gap-2'>
      {(['event', 'task'] as const).map((kind) => (
        <button
          key={kind}
          type='button'
          role='radio'
          aria-checked={form.kind === kind}
          onClick={() =>
            set({
              ...form,
              kind,
              ...(kind === 'task'
                ? { guests: [], reminders: [] }
                : { reminders: calendar.get().reminder === null ? [] : [calendar.get().reminder as number] })
            })
          }
          className={cn(
            'h-9 rounded-lg px-4 text-sm font-medium',
            form.kind === kind ? 'bg-(--active) text-(--on-active)' : 'text-(--sub)',
            TAP
          )}
        >
          {kind === 'event' ? 'Event' : 'Task'}
        </button>
      ))}
    </div>
  );
}
