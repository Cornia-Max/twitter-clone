import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { share, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { pickFiles } from '@/ui/file-picker';
import { Media } from '@/ui/media';
import {
  addLabel,
  changeNote,
  copyOf,
  erase,
  newItem,
  notes as state,
  plainText,
  remindAt,
  restore,
  toChecklist,
  toggleItem,
  toText,
  trash
} from '../../engine/notes/notes';
import {
  addDays,
  clockText,
  dayAt,
  dayText,
  deviceZone,
  minutesAt,
  momentOf,
  weekdayOf
} from '../../engine/time';
import { Btn, Check, choose, confirmThat, Icon, IconBtn, More, TAP, useAutoGrow, usePalette } from '../kit';
import { pickDate, pickTime } from '../pickers';
import { ask } from '../root';
import { Tags, useDark, whenText } from './card';
import { draw } from './drawing';
import { Palette as Colours, paperStyle, Scene } from './paper';
import type { SurfaceProps } from '@/contracts/module';
import type { CheckItem, Note } from '../../engine/notes/notes';

type Words = Pick<Note, 'title' | 'text' | 'items'>;

/** Later today, tomorrow, next week, or any other time. */
async function pickReminder(note: Note): Promise<void> {
  const zone = deviceZone();
  const now = clock.now();
  const today = dayAt(now, zone);
  const monday = addDays(today, (8 - weekdayOf(today)) % 7 || 7);
  const at = (day: string, minutes: number): { value: number; description: string } => {
    const value = momentOf(day, minutes, zone);
    return { value, description: clockText(value, zone) };
  };
  const evening = at(today, 18 * 60);
  const chosen = await choose<number>({
    title: 'Remind me',
    options: [
      ...(evening.value > now + HOUR / 2 ? [{ label: 'Later today', ...evening }] : []),
      { label: 'Tomorrow morning', ...at(addDays(today, 1), 8 * 60) },
      {
        label: 'Monday morning',
        value: momentOf(monday, 8 * 60, zone),
        description: `${dayText(monday, { month: 'short', day: 'numeric' })}, ${clockText(momentOf(monday, 8 * 60, zone), zone)}`
      },
      { label: 'Choose a date & time', value: 0 },
      ...(note.remindAt === undefined ? [] : [{ label: 'Delete reminder', value: -1 }])
    ]
  });
  if (chosen === undefined) return;
  if (chosen === -1) return remindAt(note.id, null);
  if (chosen) return remindAt(note.id, chosen);
  const first = note.remindAt && note.remindAt > now ? note.remindAt : now + HOUR;
  const day = await pickDate(dayAt(first, zone), { min: today });
  if (!day) return;
  const minutes = await pickTime(minutesAt(first, zone));
  if (minutes === undefined) return;
  const moment = momentOf(day, minutes, zone);
  if (moment <= clock.now()) return void toast('This time has passed');
  remindAt(note.id, moment);
}

export function Editor({
  note,
  add,
  navigate,
  back,
  web
}: {
  note: Note;
  /** What the note was made for. */ add: string | null;
  navigate: SurfaceProps['navigate'];
  back: () => void;
  web: boolean;
}): React.JSX.Element {
  const palette = usePalette();
  const dark = useDark();
  const { checkedLast, addAtTop } = state.use();
  const [colouring, setColouring] = useState(false);
  const [focus, setFocus] = useState<string | null>(note.items && !note.items.length ? 'new' : null);
  const [showDone, setShowDone] = useState(true);
  const [past, setPast] = useState<Words[]>([]);
  const [future, setFuture] = useState<Words[]>([]);
  const typing = useRef(0);
  const [fresh] = useState(!note.title && !note.text && !note.items && !note.images.length);
  const deleted = note.deletedAt !== undefined;
  const { id, items } = note;
  const words = (): Words => ({ title: note.title, text: note.text, items: note.items });

  /** One step back per pause in typing. */
  const edit = (change: Partial<Words>, whole = false): void => {
    if (whole || clock.now() - typing.current > 900) setPast((p) => [...p.slice(-99), words()]);
    typing.current = whole ? 0 : clock.now();
    setFuture([]);
    changeNote(id, (n) => void Object.assign(n, change));
  };
  const travel = (from: Words[], setFrom: typeof setPast, setTo: typeof setPast): void => {
    const to = from.at(-1);
    if (!to) return;
    setFrom(from.slice(0, -1));
    setTo((t) => [...t, words()]);
    typing.current = 0;
    changeNote(id, (n) => void Object.assign(n, to));
  };
  const undo = (): void => travel(past, setPast, setFuture);
  const redo = (): void => travel(future, setFuture, setPast);

  const addImages = async (): Promise<void> => {
    const files = await pickFiles({ accept: 'image/*', multiple: true, title: 'Add images' });
    if (!files.length) return;
    changeNote(id, (n) => {
      n.images.push(
        ...files.map((f) => ({
          id: newId('media'),
          kind: 'image' as const,
          url: f.url,
          name: f.name,
          provenance: 'player' as const
        }))
      );
    });
  };
  const addDrawing = async (): Promise<void> => {
    const drawing = await draw();
    if (drawing) changeNote(id, (n) => void n.images.push(drawing));
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (add === 'image') void addImages();
    if (add === 'drawing') void addDrawing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setItems = (next: CheckItem[], whole = true): void => edit({ items: next }, whole);
  const waiting = items?.filter((i) => !i.done || !checkedLast) ?? [];
  const done = checkedLast ? (items?.filter((i) => i.done) ?? []) : [];
  const addItem = (after?: string, text = ''): void => {
    if (!items) return;
    const item = newItem(text);
    const at = after ? items.findIndex((i) => i.id === after) + 1 : addAtTop ? 0 : items.length;
    if (after) item.indent = items[at - 1]?.indent;
    setItems([...items.slice(0, at), item, ...items.slice(at)]);
    setFocus(item.id);
  };

  const discard = (): void => {
    trash(id);
    back();
    toast('Note moved to trash', { label: 'Undo', run: () => restore(id) });
  };
  const archive = (): void => {
    const to = !note.archived;
    changeNote(id, (n) => void Object.assign(n, { archived: to, ...(to && { pinned: false }) }), true);
    back();
    toast(to ? 'Note archived' : 'Note unarchived', {
      label: 'Undo',
      run: () => changeNote(id, (n) => void (n.archived = !to), true)
    });
  };
  const square = 'rounded-xl bg-black/6 dark:bg-white/10';
  const textArea = useAutoGrow(note.text);
  const titleArea = useAutoGrow(note.title);

  const row = (item: CheckItem): React.JSX.Element => (
    <ItemRow
      key={item.id}
      item={item}
      readOnly={deleted}
      focused={focus === item.id}
      onToggle={() => setItems(toggleItem(items ?? [], item.id))}
      onText={(text) => {
        const [first, ...more] = text.split('\n');
        const list = items ?? [];
        const at = list.findIndex((i) => i.id === item.id);
        if (!more.length)
          return setItems(
            list.map((i) => (i.id === item.id ? { ...i, text } : i)),
            false
          );
        const added = more.map((line) => ({ ...newItem(line), indent: item.indent }));
        setItems([...list.slice(0, at), { ...item, text: first }, ...added, ...list.slice(at + 1)]);
        setFocus(added.at(-1)?.id ?? null);
      }}
      onRemove={(before) => {
        const list = items ?? [];
        const at = waiting.findIndex((i) => i.id === item.id);
        if (before) setFocus(waiting[at - 1]?.id ?? null);
        setItems(list.filter((i) => i.id !== item.id));
      }}
      onIndent={(indent) =>
        items?.[0].id !== item.id &&
        setItems((items ?? []).map((i) => (i.id === item.id ? { ...i, indent } : i)))
      }
      onMove={(over) => {
        const list = [...(items ?? [])];
        const from = list.findIndex((i) => i.id === item.id);
        const to = list.findIndex((i) => i.id === over);
        if (from < 0 || to < 0) return;
        list.splice(to, 0, ...list.splice(from, 1));
        setItems(list, false);
      }}
    />
  );

  return (
    <section
      aria-label='Edit note'
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }}
      className={cn(
        palette,
        'relative flex h-full min-h-0 flex-1 flex-col bg-(--page) transition-colors',
        web && 'bg-(--surface)'
      )}
      style={paperStyle(note, dark)}
    >
      <Scene name={note.background} dark={dark} />
      <header className='relative flex h-16 shrink-0 items-center gap-2 pr-4 pl-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <span className='flex-1' />
        {!deleted && (
          <>
            <IconBtn
              size={42}
              iconSize={22}
              icon={note.pinned ? 'push_pin_fill' : 'push_pin'}
              label={note.pinned ? 'Unpin' : 'Pin'}
              pressed={note.pinned}
              className={square}
              onClick={() =>
                changeNote(id, (n) => void Object.assign(n, { pinned: !n.pinned, archived: false }), true)
              }
            />
            <IconBtn
              size={42}
              iconSize={22}
              icon='add_alert'
              label='Remind me'
              className={square}
              onClick={() => void pickReminder(note)}
            />
            <IconBtn
              size={42}
              iconSize={22}
              icon={note.archived ? 'unarchive' : 'archive'}
              label={note.archived ? 'Unarchive' : 'Archive'}
              className={square}
              onClick={archive}
            />
          </>
        )}
      </header>
      <div className='relative min-h-0 flex-1 overflow-y-auto px-5 pb-6'>
        {!!note.images.length && (
          <div className={cn('mb-4 grid gap-1.5', note.images.length > 1 && 'grid-cols-2')}>
            {note.images.map((image) => (
              <div key={image.id} className='group relative overflow-hidden rounded-[22px]'>
                <Media item={image} className='block max-h-[60cqh] w-full object-cover' />
                {!deleted && (
                  <IconBtn
                    icon='delete'
                    label='Remove image'
                    size={40}
                    iconSize={20}
                    onClick={() =>
                      changeNote(id, (n) => void (n.images = n.images.filter((i) => i.id !== image.id)))
                    }
                    className='absolute! right-2 bottom-2 bg-black/55 text-white'
                  />
                )}
              </div>
            ))}
          </div>
        )}
        <div className='flex items-start gap-2'>
          <textarea
            ref={titleArea}
            rows={1}
            readOnly={deleted}
            value={note.title}
            onChange={(event) => edit({ title: event.target.value.replace(/\n/g, ' ') })}
            placeholder='Title'
            aria-label='Title'
            className='min-w-0 flex-1 resize-none bg-transparent py-1 text-2xl leading-8 outline-none placeholder:text-(--sub)'
          />
          {items && !deleted && (
            <More
              className={square}
              size={40}
              label='List options'
              items={[
                {
                  label: 'Hide checkboxes',
                  onSelect: () => edit({ text: toText(items), items: null }, true)
                },
                !!done.length && {
                  label: 'Uncheck all items',
                  onSelect: () => setItems(items.map((i) => ({ ...i, done: false })))
                },
                !!done.length && {
                  label: 'Delete checked items',
                  onSelect: () => setItems(items.filter((i) => !i.done))
                }
              ]}
            />
          )}
        </div>
        {items ? (
          <div className='-ml-2 pt-3'>
            {waiting.map(row)}
            {!deleted && (
              <NewRow
                focused={focus === 'new'}
                onAdd={(text) => {
                  const lines = toChecklist(text);
                  if (!lines.length) return addItem();
                  setItems(addAtTop ? [...lines, ...items] : [...items, ...lines]);
                  setFocus(lines.at(-1)?.id ?? null);
                }}
              />
            )}
            {!!done.length && (
              <>
                <button
                  type='button'
                  aria-expanded={showDone}
                  onClick={() => setShowDone(!showDone)}
                  className={cn(
                    'mt-2 flex h-11 w-full items-center gap-3 rounded-lg pl-2 text-left text-sm',
                    TAP
                  )}
                >
                  <Icon
                    name='expand_more'
                    className={cn('transition-transform', !showDone && '-rotate-90')}
                  />
                  {done.length} checked {done.length === 1 ? 'item' : 'items'}
                </button>
                {showDone && done.map(row)}
              </>
            )}
          </div>
        ) : (
          <textarea
            ref={textArea}
            autoFocus={fresh}
            readOnly={deleted}
            value={note.text}
            onChange={(event) => edit({ text: event.target.value })}
            placeholder='Note'
            aria-label='Note'
            rows={3}
            className='mt-3 block min-h-24 w-full resize-none bg-transparent text-base leading-6 outline-none placeholder:text-(--sub)'
          />
        )}
        <div className='pt-4'>
          <Tags
            note={note}
            onRemind={() => !deleted && void pickReminder(note)}
            onLabel={() => !deleted && void pickLabels(note)}
          />
        </div>
      </div>
      {deleted ? (
        <footer className='relative flex h-18 shrink-0 items-center justify-between px-4 text-sm'>
          <span className='text-(--sub)'>Notes in the trash cannot be edited</span>
          <span>
            <Btn onClick={() => (restore(id), toast('Note restored'))}>Restore</Btn>
            <Btn
              onClick={() =>
                void confirmThat({ title: 'Delete note forever?', yes: 'Delete' }).then(
                  (yes) => yes && (back(), erase([id]))
                )
              }
            >
              Delete
            </Btn>
          </span>
        </footer>
      ) : (
        <footer className='relative flex h-18 shrink-0 items-center gap-2 px-4'>
          <More
            align='start'
            label='Add'
            trigger={
              <IconBtn
                icon='add_box'
                label='Add'
                size={42}
                iconSize={22}
                className={cn(square, 'rounded-full!')}
              />
            }
            items={[
              { label: 'Add image', icon: <Icon name='image' />, onSelect: () => void addImages() },
              { label: 'Drawing', icon: <Icon name='brush' />, onSelect: () => void addDrawing() },
              !items && {
                label: 'Checkboxes',
                icon: <Icon name='check_box' />,
                onSelect: () => (edit({ items: toChecklist(note.text), text: '' }, true), setFocus('new'))
              }
            ]}
          />
          <IconBtn
            icon='palette'
            label='Background options'
            size={42}
            iconSize={22}
            onClick={() => setColouring(true)}
            className={cn(square, 'rounded-full!')}
          />
          {past.length || future.length ? (
            <span className='mx-auto flex'>
              <IconBtn icon='undo' label='Undo' disabled={!past.length} onClick={undo} />
              <IconBtn icon='redo' label='Redo' disabled={!future.length} onClick={redo} />
            </span>
          ) : (
            <span className='mx-auto truncate text-xs text-(--sub)'>
              Edited {whenText(note.editedAt).replace('Today, ', '')}
            </span>
          )}
          <More
            size={42}
            className={cn(square, 'rounded-full!')}
            items={[
              { label: 'Delete', icon: <Icon name='delete' />, onSelect: discard },
              {
                label: 'Make a copy',
                icon: <Icon name='content_copy' />,
                onSelect: () => {
                  const copy = copyOf(id);
                  if (copy) navigate(`/note/${copy}`, { replace: true });
                  toast('Note copied');
                }
              },
              {
                label: 'Send',
                icon: <Icon name='share' />,
                disabled: !plainText(note).trim() && !note.images.length,
                onSelect: () =>
                  void share({
                    title: note.title,
                    text: plainText(note),
                    media: note.images.map(({ url }) => url)
                  })
              },
              { label: 'Labels', icon: <Icon name='label' />, onSelect: () => void pickLabels(note) }
            ]}
          />
        </footer>
      )}
      <Dialog
        open={colouring}
        onClose={() => setColouring(false)}
        label='Background options'
        placement='sheet'
        backdropClassName='bg-black/20'
        className={cn(palette, 'w-full max-w-[40rem] rounded-t-[28px] bg-(--surface) py-6 dark:bg-(--high)')}
      >
        <Colours
          note={note}
          dark={dark}
          onColor={(color) =>
            changeNote(id, (n) => void Object.assign(n, { color, background: undefined }), true)
          }
          onBackground={(background) => changeNote(id, (n) => void Object.assign(n, { background }), true)}
        />
      </Dialog>
    </section>
  );
}

const pickLabels = (note: Note): Promise<void> =>
  ask<string[]>((close) => <LabelPicker first={note.labels} close={close} />).then(
    (labels) => labels && changeNote(note.id, (n) => void (n.labels = labels), true)
  );

export function LabelPicker({
  first,
  close
}: {
  first: string[];
  close: (labels?: string[]) => void;
}): React.JSX.Element {
  const { labels } = state.use();
  const [chosen, setChosen] = useState(first);
  const [text, setText] = useState('');
  const found = labels.filter((l) => l.toLowerCase().includes(text.trim().toLowerCase()));
  const isNew = !!text.trim() && !labels.some((l) => l.toLowerCase() === text.trim().toLowerCase());
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Label note'
      className={cn(
        usePalette(),
        'flex max-h-[80%] w-[21rem] flex-col rounded-[28px] bg-(--surface) pt-5 pb-3 dark:bg-(--high)'
      )}
    >
      <h2 className='px-6 text-xl'>Label note</h2>
      <input
        autoFocus
        value={text}
        maxLength={50}
        onChange={(event) => setText(event.target.value)}
        placeholder='Enter label name'
        aria-label='Enter label name'
        className='mx-6 mt-3 h-11 border-b border-(--line) bg-transparent outline-none placeholder:text-(--sub) focus:border-(--primary)'
      />
      <div className='min-h-0 overflow-y-auto py-2'>
        {found.map((label) => {
          const on = chosen.includes(label);
          return (
            <button
              key={label}
              type='button'
              role='checkbox'
              aria-checked={on}
              onClick={() => setChosen(on ? chosen.filter((c) => c !== label) : [...chosen, label])}
              className={cn('flex h-12 w-full items-center gap-4 px-6 text-left', TAP)}
            >
              <Icon name='label' className='text-(--sub)' />
              <span className='flex-1 truncate'>{label}</span>
              <Check on={on} />
            </button>
          );
        })}
        {isNew && (
          <button
            type='button'
            onClick={() => {
              addLabel(text);
              setChosen([...chosen, text.trim()]);
              setText('');
            }}
            className={cn('flex h-12 w-full items-center gap-4 px-6 text-left text-(--primary)', TAP)}
          >
            <Icon name='add' /> Create “{text.trim()}”
          </button>
        )}
      </div>
      <div className='flex justify-end px-4'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn onClick={() => close(chosen)}>Done</Btn>
      </div>
    </Dialog>
  );
}

/* ----------------------------------------------------- checklist -------------------------------------------------- */

function ItemRow({
  item,
  readOnly,
  focused,
  onToggle,
  onText,
  onRemove,
  onIndent,
  onMove
}: {
  item: CheckItem;
  readOnly: boolean;
  focused: boolean;
  onToggle: () => void;
  onText: (text: string) => void;
  /** `before`: with Backspace, so the cursor goes to the item above. */
  onRemove: (before?: boolean) => void;
  onIndent: (indent: boolean) => void;
  onMove: (over: string) => void;
}): React.JSX.Element {
  const area = useAutoGrow(item.text);
  const drag = useRef<number | null>(null);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!focused || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(area.current.value.length, area.current.value.length);
  }, [focused, area]);
  return (
    <div
      data-item={item.id}
      className={cn(
        'group flex items-start rounded-lg',
        item.indent && 'pl-8',
        held && 'relative z-10 bg-black/8 shadow-md dark:bg-white/12'
      )}
    >
      {!readOnly && (
        <span
          aria-hidden
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = event.clientX;
            setHeld(true);
          }}
          onPointerMove={(event) => {
            if (drag.current === null) return;
            const across = event.clientX - drag.current;
            if (Math.abs(across) > 28) {
              onIndent(across > 0);
              drag.current = event.clientX;
            }
            const over = [...document.querySelectorAll<HTMLElement>('[data-item]')].find((row) => {
              const box = row.getBoundingClientRect();
              return event.clientY > box.top + 4 && event.clientY < box.bottom - 4;
            })?.dataset.item;
            if (over && over !== item.id) onMove(over);
          }}
          onLostPointerCapture={() => {
            drag.current = null;
            setHeld(false);
          }}
          className='grid h-10 w-8 shrink-0 cursor-grab touch-none place-items-center opacity-60'
        >
          <Icon name='drag_indicator' size={20} />
        </span>
      )}
      <button
        type='button'
        role='checkbox'
        aria-checked={item.done}
        aria-label={item.text || 'List item'}
        disabled={readOnly}
        onClick={onToggle}
        className={cn('grid size-10 shrink-0 place-items-center rounded-full', TAP, 'disabled:opacity-100')}
      >
        <Icon
          name={item.done ? 'check_box' : 'check_box_outline_blank'}
          size={22}
          className={item.done ? 'opacity-60' : 'opacity-80'}
        />
      </button>
      <textarea
        ref={area}
        rows={1}
        readOnly={readOnly}
        value={item.text}
        aria-label='List item text'
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          const { selectionStart: from, value } = event.currentTarget;
          if (event.key === 'Enter') {
            event.preventDefault();
            onText(`${value.slice(0, from)}\n${value.slice(from)}`);
          } else if (event.key === 'Backspace' && !value) {
            event.preventDefault();
            onRemove(true);
          } else if (event.key === 'Tab' && !event.shiftKey !== !!item.indent) {
            event.preventDefault();
            onIndent(!event.shiftKey);
          }
        }}
        className={cn(
          'min-w-0 flex-1 resize-none bg-transparent py-2 text-base leading-6 outline-none',
          item.done && 'line-through opacity-60'
        )}
      />
      {!readOnly && (
        <IconBtn
          icon='close'
          label='Delete item'
          size={40}
          iconSize={20}
          onClick={() => onRemove()}
          className='opacity-0 group-focus-within:opacity-70 group-hover:opacity-70 focus-visible:opacity-100'
        />
      )}
    </div>
  );
}

function NewRow({ focused, onAdd }: { focused: boolean; onAdd: (text: string) => void }): React.JSX.Element {
  return (
    <label className='flex h-11 items-center'>
      <span className='w-8' />
      <span className='grid size-10 place-items-center text-(--sub)'>
        <Icon name='add' size={22} />
      </span>
      <input
        autoFocus={focused}
        value=''
        onChange={(event) => onAdd(event.target.value)}
        onPaste={(event) => {
          event.preventDefault();
          onAdd(event.clipboardData.getData('text'));
        }}
        placeholder='List item'
        aria-label='New list item'
        className='h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--sub)'
      />
    </label>
  );
}
