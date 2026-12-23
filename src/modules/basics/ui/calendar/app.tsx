import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useNow, MINUTE } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { useSize, useSwipe } from '@/ui/gestures';
import { Popover } from '@/ui/popover';
import { useAccount } from '@/world/accounts';
import { useContacts } from '../../engine/contacts';
import { between, calendar, weekStartsOn } from '../../engine/calendar/calendar';
import {
  addDays,
  addMonths,
  dayAt,
  dayText,
  deviceZone,
  monthGrid,
  monthStart,
  partsOfDay,
  startOfWeek
} from '../../engine/time';
import { Check, Empty, Face, Fab, Icon, IconBtn, More, routeOf, TAP, usePalette } from '../kit';
import { MonthDays } from '../pickers';
import { Root } from '../root';
import { moveTo } from './actions';
import { Editor, QuickCreate } from './editor';
import { EventView, lookUp } from './event';
import { blank, formFrom, formOf, setAllDay } from './form';
import { daysFrom, Grid } from './grid';
import { CAL } from './look';
import { Month, Year } from './month';
import { LAYERS, Search, Settings, Tasks } from './pages';
import { Schedule } from './schedule';
import type { SurfaceProps } from '@/contracts/module';
import type { Occurrence, View } from '../../engine/calendar/calendar';
import type { Day } from '../../engine/time';
import type { IconName } from '../kit';
import type { Form } from './form';
import type { Point } from './grid';

const VIEWS: { id: View; name: string; icon: IconName; key: string; wide?: boolean }[] = [
  { id: 'schedule', name: 'Schedule', icon: 'view_agenda', key: 'a' },
  { id: 'day', name: 'Day', icon: 'calendar_view_day', key: 'd' },
  { id: '3day', name: '3 Day', icon: 'view_column', key: 'x' },
  { id: 'week', name: 'Week', icon: 'calendar_view_week', key: 'w' },
  { id: 'month', name: 'Month', icon: 'calendar_view_month', key: 'm' },
  { id: 'year', name: 'Year', icon: 'view_comfy', key: 'y', wide: true }
];

export default function Calendar({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page = '', id, onDay] = parts;
  const { view: stored } = calendar.use();
  useContacts();
  const now = useNow(MINUTE);
  const today = dayAt(now, deviceZone());
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const wide = width >= 900;
  const view = stored === 'year' && !wide ? 'month' : stored;
  const [anchor, setAnchor] = useState(today);
  /** Goes up with every jump to a day, also to the one that is shown already. */
  const [jump, setJump] = useState(0);
  const [seen, setSeen] = useState(today);
  const [menu, setMenu] = useState(false);
  const [mini, setMini] = useState(false);
  const [side, setSide] = useState(true);
  const [miniMonth, setMiniMonth] = useState(monthStart(today));
  const [draft, setDraft] = useState<Form | null>(null);
  const [point, setPoint] = useState<Point | null>(null);

  const go = (day: Day): void => {
    setAnchor(day);
    setSeen(day);
    setMiniMonth(monthStart(day));
    setJump((n) => n + 1);
  };
  const setView = (to: View): void => calendar.set((s) => void (s.view = to));
  const step = (direction: 1 | -1): void => {
    if (view === 'month') go(addMonths(monthStart(anchor), direction));
    else if (view === 'year') go(addMonths(anchor, 12 * direction));
    else if (view === 'schedule') go(addMonths(monthStart(seen), direction));
    else go(addDays(anchor, direction * { day: 1, '3day': 3, week: 7 }[view]));
  };

  // `/week/2026-10-08` and the like open that view at that day.
  const known = VIEWS.find((v) => v.id === page)?.id;
  const [asked, setAsked] = useState('');
  if (known && asked !== path) {
    setAsked(path);
    if (/^\d{4}-\d\d-\d\d$/.test(id ?? '')) go(id);
  }
  if (!known && asked) setAsked('');
  useEffect(() => {
    if (!known) return;
    calendar.set((s) => void (s.view = known));
    navigate('/', { replace: true });
  }, [known, navigate]);

  const open = (o: Occurrence, at: Point): void => {
    setPoint(at);
    navigate(`/event/${encodeURIComponent(o.event.id)}/${o.ruleDay}`);
  };
  const start = (form: Form, at: Point | null): void => {
    setPoint(at);
    setDraft(form);
  };
  const create = (kind: Form['kind'] = 'event'): void => {
    const day =
      view === 'schedule' || (visible[0] <= today && visible[visible.length - 1] >= today)
        ? undefined
        : anchor;
    setDraft(null);
    navigate(
      `/new${kind === 'task' || day ? '?' : ''}${new URLSearchParams({ ...(day && { date: day }), ...(kind === 'task' && { kind }) })}`
    );
  };

  const first = view === 'week' ? startOfWeek(anchor, weekStartsOn()) : anchor;
  const visible =
    view === 'month'
      ? monthGrid(anchor, weekStartsOn()).flat()
      : daysFrom(first, view === 'week' ? 7 : view === '3day' ? 3 : 1);
  const shown = view === 'schedule' ? seen : view === 'week' ? visible[3] : anchor;
  const titleOf = (): string => {
    const year = partsOfDay(shown)[0];
    if (!wide)
      return dayText(shown, { month: 'long', ...(year !== partsOfDay(today)[0] && { year: 'numeric' }) });
    if (view === 'year') return String(year);
    if (view === 'day') return dayText(shown, { month: 'long', day: 'numeric', year: 'numeric' });
    const last = visible[visible.length - 1];
    if ((view === 'week' || view === '3day') && first.slice(0, 7) !== last.slice(0, 7))
      return `${dayText(first, { month: 'short', ...(first.slice(0, 4) !== last.slice(0, 4) && { year: 'numeric' }) })} – ${dayText(last, { month: 'short', year: 'numeric' })}`;
    return dayText(shown, { month: 'long', year: 'numeric' });
  };

  const event = page === 'event' || page === 'edit' ? lookUp(id ?? '', onDay) : undefined;
  const closeForm = (): void => {
    setDraft(null);
    back();
  };
  const copy = (o: Occurrence): void => {
    setDraft({
      ...formOf(o),
      rule: undefined,
      guests: (o.event.guests ?? []).map((g) => ({ ...g, response: 'pending', note: undefined }))
    });
    navigate('/new', { replace: true });
  };
  const full =
    page === 'search' ? (
      <Search onOpen={open} back={back} />
    ) : page === 'tasks' ? (
      <Tasks onOpen={open} onNew={() => create('task')} back={back} />
    ) : page === 'settings' ? (
      <Settings back={back} />
    ) : page === 'new' ? (
      <Editor key={path} first={draft ?? formFrom(query)} onClose={closeForm} />
    ) : page === 'edit' && event ? (
      <Editor key={path} first={formOf(event)} o={event} onClose={() => (back(), back())} />
    ) : (page === 'event' || page === 'edit') && !event ? (
      <div className='flex h-full flex-col bg-(--grid)'>
        <IconBtn icon='close' label='Close' className='m-2' onClick={back} />
        <Empty
          icon='event_busy'
          title='This event is gone'
          text='It was deleted or moved. Deleted events are in Settings for 30 days.'
        />
      </div>
    ) : page === 'event' && event && !wide ? (
      <EventView
        o={event}
        onClose={back}
        onEdit={() => navigate(`/edit/${encodeURIComponent(id)}/${event.ruleDay}`)}
        onCopy={() => copy(event)}
      />
    ) : null;

  const palette = usePaletteOf();
  const card = cn(
    palette,
    'w-[28rem] rounded-[28px] bg-[#F0F4F9]! shadow-[0_8px_12px_6px_rgb(0_0_0/0.15),0_4px_4px_rgb(0_0_0/0.3)] dark:bg-(--high)!'
  );
  const marks = mini
    ? new Set(between(addDays(miniMonth, -7), addDays(miniMonth, 40)).map((o) => o.day))
    : undefined;
  const miniSwipe = useSwipe({
    onLeft: () => setMiniMonth(addMonths(miniMonth, 1)),
    onRight: () => setMiniMonth(addMonths(miniMonth, -1))
  });
  const monthSwipe = useSwipe({
    onLeft: () => step(1),
    onRight: () => step(-1),
    disabled: view !== 'month' || wide
  });

  const small = (
    <div className='pb-2'>
      <div className='flex h-10 items-center pr-1 pl-4 text-sm font-medium'>
        <span className='flex-1'>{dayText(miniMonth, { month: 'long', year: 'numeric' })}</span>
        <IconBtn
          icon='chevron_left'
          label='Previous month'
          size={32}
          iconSize={18}
          onClick={() => setMiniMonth(addMonths(miniMonth, -1))}
        />
        <IconBtn
          icon='chevron_right'
          label='Next month'
          size={32}
          iconSize={18}
          onClick={() => setMiniMonth(addMonths(miniMonth, 1))}
        />
      </div>
      <MonthDays
        month={miniMonth}
        selected={anchor === today ? undefined : anchor}
        today={today}
        onPick={go}
        size={29}
      />
    </div>
  );

  return (
    <Root palette={CAL} className='bg-(--page)'>
      <div
        ref={box}
        className='flex h-full w-full flex-col outline-none'
        tabIndex={-1}
        onKeyDown={(e) => {
          if (
            e.metaKey ||
            e.ctrlKey ||
            e.altKey ||
            full ||
            draft ||
            (e.target as Element).closest('input,textarea,select')
          )
            return;
          const to = VIEWS.find((v) => v.key === e.key);
          if (to) setView(to.id);
          else if (e.key === 't') go(today);
          else if (e.key === 'c') create();
          else if (e.key === '/') navigate('/search');
          else if (e.key === 'j' || e.key === 'n') step(1);
          else if (e.key === 'k' || e.key === 'p') step(-1);
          else return;
          e.preventDefault();
        }}
      >
        {full && <div className='h-full min-h-0'>{full}</div>}
        <header className={cn('flex h-16 shrink-0 items-center px-1', full && 'hidden')}>
          <IconBtn icon='menu' label='Main menu' onClick={() => (wide ? setSide(!side) : setMenu(true))} />
          {wide ? (
            <>
              <BrandLogo brand='calendar' size={36} className='ml-2' />
              <span className='mr-12 ml-2 text-[22px] text-(--sub)'>Calendar</span>
              <button
                type='button'
                onClick={() => go(today)}
                title={dayText(today, { weekday: 'long', month: 'long', day: 'numeric' })}
                className={cn(
                  'mr-3 h-10 rounded-full border border-[#747775] px-5.5 text-sm font-medium dark:border-[#8E918F]',
                  TAP
                )}
              >
                Today
              </button>
              <IconBtn icon='chevron_left' label='Back in time' size={36} onClick={() => step(-1)} />
              <IconBtn icon='chevron_right' label='Forward in time' size={36} onClick={() => step(1)} />
              <h1 className='flex-1 truncate pl-3 text-[22px]'>{titleOf()}</h1>
              <IconBtn icon='search' label='Search' onClick={() => navigate('/search')} />
              <IconBtn icon='settings' label='Settings' onClick={() => navigate('/settings')} />
              <More
                trigger={
                  <button
                    type='button'
                    className={cn(
                      'mx-2 flex h-10 items-center gap-2 rounded-full border border-[#747775] pr-3 pl-5 text-sm font-medium dark:border-[#8E918F]',
                      TAP
                    )}
                  >
                    {VIEWS.find((v) => v.id === view)?.name} <Icon name='arrow_drop_down' size={18} />
                  </button>
                }
                items={VIEWS.map((v) => ({
                  label: v.name,
                  hint: v.key.toUpperCase(),
                  checked: v.id === view,
                  onSelect: () => setView(v.id)
                }))}
              />
              <IconBtn icon='task_alt' label='Tasks' onClick={() => navigate('/tasks')} />
            </>
          ) : (
            <>
              <button
                type='button'
                aria-expanded={mini}
                onClick={() => (setMini(!mini), setMiniMonth(monthStart(shown)))}
                className={cn('mr-auto flex h-10 min-w-0 items-center rounded-lg pl-2 text-xl', TAP)}
              >
                <span className='truncate'>{titleOf()}</span>
                <Icon name='arrow_drop_down' className={cn('transition-transform', mini && 'rotate-180')} />
              </button>
              <IconBtn icon='search' label='Search' size={44} onClick={() => navigate('/search')} />
              <button
                type='button'
                aria-label='Jump to today'
                onClick={() => go(today)}
                className={cn('grid size-11 place-items-center rounded-full', TAP)}
              >
                <span className='grid size-[18px] place-items-center rounded-[3px] border-2 border-t-4 border-current text-[9px] leading-none font-bold'>
                  {partsOfDay(today)[2]}
                </span>
              </button>
              <IconBtn icon='task_alt' label='Tasks' size={44} onClick={() => navigate('/tasks')} />
            </>
          )}
          <Account />
        </header>
        {mini && !wide && !full && (
          <div {...miniSwipe} className='shrink-0 px-4 pb-3'>
            {partsOfDay(miniMonth).slice(0, 2).join() !== partsOfDay(shown).slice(0, 2).join() && (
              <p className='pb-1 text-center text-sm font-medium'>
                {dayText(miniMonth, { month: 'long', year: 'numeric' })}
              </p>
            )}
            <MonthDays
              month={miniMonth}
              selected={anchor}
              today={today}
              marks={marks}
              onPick={(day) => {
                setMini(false);
                go(day);
              }}
              size={36}
            />
          </div>
        )}
        <main className={cn('flex min-h-0 flex-1', full && 'hidden')}>
          {wide && side && (
            <aside className='w-64 shrink-0 overflow-y-auto pl-3'>
              <More
                align='start'
                trigger={
                  <button
                    type='button'
                    className={cn(
                      'mt-1 mb-4 ml-1 flex h-14 items-center gap-3 rounded-2xl bg-(--surface) pr-4 pl-4 text-sm font-medium shadow-[0_1px_3px_rgb(0_0_0/0.3),0_4px_8px_3px_rgb(0_0_0/0.1)] dark:bg-(--highest)',
                      TAP
                    )}
                  >
                    <Icon name='add' /> Create <Icon name='arrow_drop_down' size={18} />
                  </button>
                }
                items={[
                  { label: 'Event', onSelect: () => create() },
                  { label: 'Task', onSelect: () => create('task') }
                ]}
              />
              {small}
              <h2 className='px-4 pt-4 pb-1 text-sm font-medium'>My calendars</h2>
              <Layers dense />
            </aside>
          )}
          <div
            {...monthSwipe}
            className={cn(
              'relative min-w-0 flex-1',
              wide && 'mr-4 mb-4 overflow-hidden rounded-[28px] bg-(--grid)'
            )}
          >
            {!width ? null : view === 'schedule' ? (
              <Schedule
                key={jump}
                from={anchor}
                jump={jump}
                onOpen={open}
                onMonth={(day) => day !== seen && setSeen(day)}
                onEmpty={(day) => (setDraft(null), navigate(`/new?date=${day}`))}
              />
            ) : view === 'month' ? (
              <Month
                month={anchor}
                wide={wide}
                onOpen={open}
                onDay={(day) => {
                  go(day);
                  setView('day');
                }}
                onEmpty={(day, at) => start(setAllDay(blank(day), true), at)}
              />
            ) : view === 'year' ? (
              <Year
                year={partsOfDay(anchor)[0]}
                onDay={(day) => (go(day), setView('day'))}
                onMonth={(month) => (go(month), setView('month'))}
              />
            ) : (
              <Grid
                key={view}
                days={visible}
                draft={draft}
                wide={wide}
                onOpen={open}
                onStep={step}
                onDay={view === 'day' ? undefined : (day) => (go(day), setView('day'))}
                onDraft={({ day, start: from, end, allDay }, at) => {
                  const form = {
                    ...blank(day, from, end),
                    ...(draft && {
                      title: draft.title,
                      guests: draft.guests,
                      location: draft.location,
                      kind: draft.kind
                    })
                  };
                  start(allDay ? setAllDay(form, true) : form, at);
                }}
                onMoved={(o, day, from, length) => void moveTo(o, day, from, length)}
              />
            )}
          </div>
        </main>
        {!full && !draft && !wide && (
          <Fab
            icon='add'
            label='Create'
            onClick={() => create()}
            className='absolute right-4 bottom-4 z-30'
          />
        )}
        {draft && !wide && !full && (
          <div className='absolute inset-x-0 bottom-0 z-40'>
            <QuickCreate
              form={draft}
              set={setDraft}
              onMore={() => navigate('/new')}
              onClose={() => setDraft(null)}
            />
          </div>
        )}
      </div>
      {wide && (
        <>
          <Popover
            style={{ width: 448 }}
            open={!!draft && page !== 'new'}
            anchor={point}
            onClose={() => setDraft(null)}
            role='dialog'
            label='New event'
            side='right'
            className={card}
          >
            {draft && (
              <QuickCreate
                card
                form={draft}
                set={setDraft}
                onMore={() => navigate('/new')}
                onClose={() => setDraft(null)}
              />
            )}
          </Popover>
          {page === 'event' &&
            event &&
            (point ? (
              <Popover
                style={{ width: 448 }}
                open
                anchor={point}
                onClose={back}
                role='dialog'
                label={event.title}
                side='right'
                className={card}
              >
                <EventView
                  card
                  o={event}
                  onClose={back}
                  onEdit={() => navigate(`/edit/${encodeURIComponent(id)}/${event.ruleDay}`)}
                  onCopy={() => copy(event)}
                />
              </Popover>
            ) : (
              <Dialog open onClose={back} label={event.title} className={card}>
                <EventView
                  card
                  o={event}
                  onClose={back}
                  onEdit={() => navigate(`/edit/${encodeURIComponent(id)}/${event.ruleDay}`)}
                  onCopy={() => copy(event)}
                />
              </Dialog>
            ))}
        </>
      )}
      <Dialog
        open={menu}
        onClose={() => setMenu(false)}
        label='Main menu'
        placement='left'
        className='w-[19rem] overflow-y-auto'
      >
        <nav className={cn(palette, 'min-h-full bg-(--surface) pb-6')}>
          <p className='px-5 pt-6 pb-3 text-[22px]'>
            <span className='font-medium'>
              {[...'Google'].map((letter, i) => (
                <span
                  key={i}
                  style={{ color: ['#4285F4', '#EA4335', '#FBBC04', '#4285F4', '#34A853', '#EA4335'][i] }}
                >
                  {letter}
                </span>
              ))}
            </span>{' '}
            Calendar
          </p>
          {VIEWS.filter((v) => !v.wide).map((v) => (
            <button
              key={v.id}
              type='button'
              aria-current={v.id === view ? 'page' : undefined}
              onClick={() => (setView(v.id), setMenu(false))}
              className={cn(
                'flex h-13 w-full items-center gap-6 rounded-r-full pl-5 text-sm font-medium',
                v.id === view && 'bg-(--active) text-(--on-active)',
                TAP
              )}
            >
              <Icon name={v.icon} /> {v.name}
            </button>
          ))}
          <div className='my-2 border-t border-(--rule)' />
          <MenuAccount />
          <Layers />
          <div className='my-2 border-t border-(--rule)' />
          <button
            type='button'
            onClick={() => (setMenu(false), navigate('/settings'))}
            className={cn('flex h-13 w-full items-center gap-6 pl-5 text-sm font-medium', TAP)}
          >
            <Icon name='settings' /> Settings
          </button>
        </nav>
      </Dialog>
    </Root>
  );
}

const usePaletteOf = (): string => cn(usePalette(), CAL);

function Account(): React.JSX.Element {
  const google = useAccount('google');
  return (
    <button
      type='button'
      aria-label='Google Account'
      onClick={() => openApp('settings', '/')}
      className={cn('mr-2 rounded-full p-1', TAP)}
    >
      <Face name={google?.displayName ?? 'You'} src={google?.avatarUrl} own size={32} unknown={!google} />
    </button>
  );
}
function MenuAccount(): React.JSX.Element | null {
  const google = useAccount('google');
  if (!google) return null;
  return (
    <p className='flex h-13 items-center gap-5 px-5 text-sm'>
      <Face name={google.displayName} src={google.avatarUrl} own size={26} />{' '}
      <span className='truncate'>{google.email}</span>
    </p>
  );
}

function Layers({ dense }: { dense?: boolean }): React.JSX.Element {
  const { hidden, colors } = calendar.use();
  return (
    <>
      {LAYERS().map(([layer, name]) => {
        const on = !hidden.includes(layer);
        return (
          <button
            key={layer}
            type='button'
            role='checkbox'
            aria-checked={on}
            onClick={() =>
              calendar.set(
                (s) => void (s.hidden = on ? [...s.hidden, layer] : s.hidden.filter((h) => h !== layer))
              )
            }
            className={cn(
              'flex w-full items-center text-left text-sm',
              dense ? 'h-8 gap-3 rounded-full pr-2 pl-4' : 'h-13 gap-6 px-5 font-medium',
              TAP
            )}
            style={{ '--primary': colors[layer], '--on-primary': '#fff' } as React.CSSProperties}
          >
            <Check on={on} size={dense ? 20 : 24} /> <span className='truncate'>{name}</span>
          </button>
        );
      })}
    </>
  );
}
