import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import {
  between,
  calendar,
  homeCountry,
  restoreEvent,
  toggleDone,
  whenOf
} from '../../engine/calendar/calendar';
import { countryName } from '../../engine/calendar/holidays';
import { addDays, cityOf, dayAt, dayText, deviceZone, offsetText } from '../../engine/time';
import { Btn, Check, choose, Empty, Icon, IconBtn, SearchField, Setting, Switch, TAP } from '../kit';
import { DayHead } from './grid';
import { pickColor, pickZone } from './fields';
import { colorName, reminderText } from './form';
import { longDay, timeText, today } from './look';
import { Row } from './schedule';
import type { Layer, Occurrence } from '../../engine/calendar/calendar';
import type { Point } from './grid';

type Open = (o: Occurrence, point: Point) => void;

export function Search({ onOpen, back }: { onOpen: Open; back: () => void }): React.JSX.Element {
  calendar.use();
  const [text, setText] = useState('');
  const wanted = text.trim().toLowerCase();
  const now = today();
  const found = wanted
    ? between(addDays(now, -400), addDays(now, 400)).filter(({ title, event }) =>
        [title, event.location, event.notes, ...(event.guests ?? []).flatMap((g) => [g.name, g.email])].some(
          (t) => t?.toLowerCase().includes(wanted)
        )
      )
    : [];
  const coming = found.filter((o) => o.lastDay >= now).slice(0, 60);
  const past = found
    .filter((o) => o.lastDay < now)
    .reverse()
    .slice(0, 60);
  const list = (events: Occurrence[]): React.JSX.Element[] =>
    events.map((o) => (
      <div key={o.key} className='flex items-start gap-1 pr-3 pb-3'>
        <div className='w-16 shrink-0 text-center'>
          <DayHead day={o.day} today={now} />
          <span className='text-[10px] text-(--sub)'>
            {dayText(o.day, {
              month: 'short',
              ...(o.day.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' })
            })}
          </span>
        </div>
        <div className='min-w-0 flex-1 pt-1'>
          <Row o={o} day={o.day} onOpen={(point) => onOpen(o, point)} />
        </div>
      </div>
    ));
  return (
    <div className='flex h-full flex-col bg-(--grid)'>
      <SearchField
        value={text}
        onChange={setText}
        onClose={back}
        placeholder='Search in Calendar'
        className='h-16 border-b border-(--rule)'
      />
      <div className='mx-auto min-h-0 w-full max-w-[46rem] flex-1 overflow-y-auto pt-3'>
        {list(coming)}
        {!!past.length && <h2 className='px-5 pt-2 pb-3 text-sm font-medium text-(--sub)'>Earlier</h2>}
        {list(past)}
        {!found.length && (
          <Empty
            icon='search'
            title={wanted ? 'No results' : 'Search for events'}
            text={
              wanted
                ? 'Try a title, a place or a person.'
                : 'Titles, places, people and notes of a year back and a year ahead.'
            }
          />
        )}
      </div>
    </div>
  );
}

export function Tasks({
  onOpen,
  onNew,
  back
}: {
  onOpen: Open;
  onNew: () => void;
  back: () => void;
}): React.JSX.Element {
  const { events } = calendar.use();
  const [done, setDone] = useState(false);
  const now = today();
  const all = Object.values(events).filter((e) => e.kind === 'task').length
    ? between(addDays(now, -120), addDays(now, 60)).filter((o) => o.kind === 'task')
    : [];
  // Of a repeating task only the next one is waiting.
  const seen = new Set<string>();
  const open = all.filter((o) => {
    if (o.done || (o.event.rule && (o.day < now || seen.has(o.event.id)))) return false;
    seen.add(o.event.id);
    return true;
  });
  const finished = all.filter((o) => o.done).reverse();
  const row = (o: Occurrence): React.JSX.Element => (
    <div key={o.key} className='flex items-center pl-2'>
      <button
        type='button'
        role='checkbox'
        aria-checked={!!o.done}
        aria-label={o.title}
        onClick={() => toggleDone(o.event.id, o.ruleDay)}
        className={cn('grid size-12 shrink-0 place-items-center rounded-full', TAP)}
      >
        <Check round on={!!o.done} />
      </button>
      <button
        type='button'
        onClick={(event) => onOpen(o, event.currentTarget)}
        className={cn('min-h-16 min-w-0 flex-1 py-2 pr-5 text-left', TAP)}
      >
        <span className={cn('block truncate text-base', o.done && 'text-(--sub) line-through')}>
          {o.title}
        </span>
        <span className={cn('block text-sm', !o.done && o.day < now ? 'text-(--error)' : 'text-(--sub)')}>
          {longDay(o.day, true)}
          {!o.allDay && `, ${timeText(o.startsAt)}`}
        </span>
      </button>
    </div>
  );
  return (
    <div className='flex h-full flex-col bg-(--grid)'>
      <header className='flex h-16 shrink-0 items-center gap-2 px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='flex-1 text-[22px]'>Tasks</h1>
        <IconBtn icon='add_task' label='Add task' onClick={onNew} />
      </header>
      <div className='mx-auto min-h-0 w-full max-w-[46rem] flex-1 overflow-y-auto pb-10'>
        {open.map(row)}
        {!open.length && (
          <Empty
            icon='task_alt'
            title={finished.length ? 'All tasks completed' : 'No tasks yet'}
            text={finished.length ? 'Nice work!' : 'Add your to-dos and see them in your calendar.'}
          />
        )}
        {!!finished.length && (
          <button
            type='button'
            aria-expanded={done}
            onClick={() => setDone(!done)}
            className={cn('mt-4 flex h-14 w-full items-center px-5 text-left', TAP)}
          >
            <span className='flex-1'>Completed ({finished.length})</span>
            <Icon name={done ? 'expand_less' : 'expand_more'} />
          </button>
        )}
        {done && finished.map(row)}
      </div>
    </div>
  );
}

export const LAYERS = (): [Layer, string][] => [
  ['events', 'Events'],
  ['tasks', 'Tasks'],
  ['birthdays', 'Birthdays'],
  ['holidays', `Holidays in ${countryName(homeCountry())}`]
];

export function Settings({ back }: { back: () => void }): React.JSX.Element {
  const s = calendar.use();
  const now = clock.now();
  const trash = s.trash.filter(({ at }) => now - at < 30 * DAY);
  const flag = (
    title: string,
    key: 'weekNumbers' | 'hour24' | 'showDeclined' | 'observances',
    text?: string
  ): React.JSX.Element => (
    <Setting title={title} text={text}>
      <Switch label={title} on={s[key]} onChange={(on) => calendar.set((d) => void (d[key] = on))} />
    </Setting>
  );
  const group = 'mx-3 space-y-0.5 overflow-hidden rounded-3xl *:bg-(--grid)';
  const head = 'px-7 pt-6 pb-2 text-sm font-medium text-(--primary)';
  const week =
    s.weekStart === null ? 'Local default' : ['Sunday', 'Monday', '', '', '', '', 'Saturday'][s.weekStart];
  const reminder = async (key: 'reminder' | 'allDayReminder'): Promise<void> => {
    const allDay = key === 'allDayReminder';
    const value = await choose<number | 'none'>({
      title: 'Default notification',
      value: s[key] ?? 'none',
      options: [
        { label: 'No notification', value: 'none' },
        ...(allDay ? [-540, 900, 2340] : [0, 10, 30, 60, 1440]).map((v) => ({
          label: reminderText(v, allDay),
          value: v
        }))
      ]
    });
    if (value !== undefined) calendar.set((d) => void (d[key] = value === 'none' ? null : value));
  };
  return (
    <div className='flex h-full flex-col'>
      <header className='flex h-16 shrink-0 items-center gap-2 px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='text-[22px]'>Settings</h1>
      </header>
      <div className='mx-auto min-h-0 w-full max-w-[46rem] flex-1 overflow-y-auto pb-10'>
        <h2 className={head}>General</h2>
        <div className={group}>
          <Setting
            title='Start of the week'
            text={week}
            onClick={() =>
              void choose<number>({
                title: 'Start of the week',
                value: s.weekStart ?? -1,
                options: [
                  { label: 'Local default', value: -1 },
                  { label: 'Saturday', value: 6 },
                  { label: 'Sunday', value: 0 },
                  { label: 'Monday', value: 1 }
                ]
              }).then(
                (day) => day !== undefined && calendar.set((d) => void (d.weekStart = day < 0 ? null : day))
              )
            }
          />
          {flag('Use 24-hour format', 'hour24')}
          {flag('Show week number', 'weekNumbers')}
          {flag('Show declined events', 'showDeclined')}
          <Setting
            title='Secondary time zone'
            text={
              s.secondZone
                ? `${offsetText(now, s.secondZone)} ${cityOf(s.secondZone)}`
                : 'Shown beside the hours on wide screens'
            }
            onClick={() =>
              s.secondZone
                ? calendar.set((d) => void (d.secondZone = null))
                : void pickZone('').then((zone) => zone && calendar.set((d) => void (d.secondZone = zone)))
            }
          >
            {s.secondZone && <span className='text-sm font-medium text-(--primary)'>Remove</span>}
          </Setting>
          <Setting
            title='Default event duration'
            text={`${s.duration} minutes`}
            onClick={() =>
              void choose<number>({
                title: 'Default event duration',
                value: s.duration,
                options: [15, 30, 60, 90, 120].map((value) => ({ label: `${value} minutes`, value }))
              }).then((value) => value && calendar.set((d) => void (d.duration = value)))
            }
          />
        </div>
        <h2 className={head}>Notifications</h2>
        <div className={group}>
          <Setting
            title='Events'
            text={s.reminder === null ? 'No notification' : reminderText(s.reminder, false)}
            onClick={() => void reminder('reminder')}
          />
          <Setting
            title='All-day events'
            text={s.allDayReminder === null ? 'No notification' : reminderText(s.allDayReminder, true)}
            onClick={() => void reminder('allDayReminder')}
          />
        </div>
        <h2 className={head}>Calendars</h2>
        <div className={group}>
          {LAYERS().map(([layer, name]) => (
            <Setting
              key={layer}
              title={name}
              text={colorName(s.colors[layer])}
              onClick={() =>
                void pickColor(s.colors[layer], undefined).then(
                  (color) => color && calendar.set((d) => void (d.colors[layer] = color))
                )
              }
            >
              <span className='size-6 rounded-full' style={{ backgroundColor: s.colors[layer] }} />
            </Setting>
          ))}
          {flag('Observances', 'observances', 'Days people celebrate that are not days off')}
        </div>
        <h2 className={head}>Trash</h2>
        <div className={group}>
          {trash.map(({ event, at }) => (
            <Setting
              key={event.id}
              title={event.title || '(No title)'}
              text={`${whenOf(event)} · deleted ${longDay(dayAt(at, deviceZone()), true).replace(/^(Today|Yesterday)/, (word) => word.toLowerCase())}`}
            >
              <Btn onClick={() => restoreEvent(event.id)}>Restore</Btn>
            </Setting>
          ))}
          {!trash.length && <Setting title='Trash is empty' text='Deleted events stay here for 30 days.' />}
        </div>
      </div>
    </div>
  );
}
