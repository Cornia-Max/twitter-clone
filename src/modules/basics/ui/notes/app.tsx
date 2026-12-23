import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useNow, MINUTE } from '@/kernel/clock';
import { openApp, toast } from '@/os/api';
import { useSize } from '@/ui/gestures';
import { Dialog } from '@/ui/dialog';
import { useAccount } from '@/world/accounts';
import {
  addLabel,
  changeNote,
  createNote,
  erase,
  leave,
  notes as state,
  onShelf,
  renameLabel,
  restore,
  searchNotes,
  toChecklist,
  trash
} from '../../engine/notes/notes';
import {
  Btn,
  Chip,
  confirmThat,
  Empty,
  Face,
  Fab,
  Icon,
  IconBtn,
  More,
  routeOf,
  Setting,
  Switch,
  TAP,
  usePalette
} from '../kit';
import { ask, Root } from '../root';
import { Card, useDark } from './card';
import { Editor, LabelPicker } from './editor';
import { Palette as Colours, paperStyle } from './paper';
import { NOTE_COLORS } from '../../engine/notes/notes';
import type { SurfaceProps } from '@/contracts/module';
import type { ColorName, Filter, Note, Shelf } from '../../engine/notes/notes';
import type { IconName } from '../kit';

const DARK = '[--page:#F0F4F9]! dark:[--page:#131314]!';

const shelfOf = (parts: string[]): Shelf =>
  parts[0] === 'label' && parts[1]
    ? { kind: 'label', label: parts[1] }
    : {
        kind: parts[0] === 'reminders' || parts[0] === 'archive' || parts[0] === 'trash' ? parts[0] : 'notes'
      };
const TITLE = { notes: 'Notes', reminders: 'Reminders', archive: 'Archive', trash: 'Deleted' };

/** Shelf that is under an open note. */
let under = '/';

export default function Notes({ path, navigate, back, surface }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page, id] = parts;
  const all = state.use();
  const open = page === 'note' && id ? all.notes[id] : undefined;
  const isOverlay = page === 'note' || page === 'new';
  const [drawer, setDrawer] = useState(false);
  const last = useRef<string | null>(null);
  const made = useRef('');
  useEffect(() => {
    if (!isOverlay) under = path;
  }, [isOverlay, path]);
  const shelf = shelfOf(routeOf(isOverlay ? under : path).parts);
  const web = surface === 'web';

  // An empty note is thrown away when it is left, however it was left.
  useEffect(() => {
    const before = last.current;
    last.current = page === 'note' ? id : null;
    if (before && before !== id && leave(before)) toast('Empty note discarded');
  }, [page, id]);
  useEffect(() => {
    if (page !== 'new' || made.current === path) return;
    made.current = path;
    const text = query.get('text') ?? query.get('body') ?? '';
    const list = query.has('list');
    const note = createNote({
      title: query.get('title') ?? '',
      text: list ? '' : text,
      items: list ? toChecklist(text) : null
    });
    navigate(`/note/${note}`, { replace: true });
  }, [page, path, query, navigate]);

  if (page === 'search') return <Search navigate={navigate} back={back} />;
  if (page === 'settings') return <KeepSettings back={back} />;

  const editor = open && (
    <Editor key={open.id} note={open} add={query.get('add')} navigate={navigate} back={back} web={web} />
  );
  const side = (
    <Sidebar
      shelf={shelf}
      onGo={(to) => {
        setDrawer(false);
        navigate(to, { replace: under !== '/' });
      }}
    />
  );
  return (
    <Root palette={DARK} className='bg-(--page)'>
      <aside className='hidden w-70 shrink-0 overflow-y-auto pt-3 @min-[62rem]:block'>
        <p className='flex h-14 items-center gap-2 pl-6 text-[22px] text-(--sub)'>
          <Icon name='lightbulb_fill' size={34} className='text-[#FBBC04]' /> Keep
        </p>
        {side}
      </aside>
      <div className={cn('relative h-full min-w-0 flex-1', open && !web && 'hidden')}>
        <Shelves shelf={shelf} navigate={navigate} onDrawer={() => setDrawer(true)} />
      </div>
      {editor &&
        (web ? (
          <Dialog
            open
            onClose={back}
            label={open.title || 'Note'}
            fullScreenOnNarrow
            className={cn(
              'flex max-h-[80cqh] min-h-60 w-[37.5rem] flex-col overflow-hidden rounded-lg shadow-xl'
            )}
          >
            {editor}
          </Dialog>
        ) : (
          <div className='h-full min-w-0 flex-1'>{editor}</div>
        ))}
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Menu'
        placement='left'
        className='w-75 overflow-y-auto rounded-r-2xl'
      >
        <Drawer>{side}</Drawer>
      </Dialog>
    </Root>
  );
}

const Drawer = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div className={cn(usePalette(), 'min-h-full bg-(--page) pb-6 dark:bg-(--surface)')}>
    <p className='px-7 pt-6 pb-4 text-[22px] text-(--sub)'>
      <span className='font-medium'>Google</span> Keep
    </p>
    {children}
  </div>
);

function Sidebar({ shelf, onGo }: { shelf: Shelf; onGo: (path: string) => void }): React.JSX.Element {
  const { labels } = state.use();
  const row = (icon: IconName, label: string, run: () => void, on = false): React.JSX.Element => (
    <button
      key={label}
      type='button'
      aria-current={on ? 'page' : undefined}
      onClick={run}
      className={cn(
        'flex h-14 w-full items-center gap-4 rounded-full pl-4 text-left text-sm font-medium',
        on ? 'bg-(--active) text-(--on-active)' : 'text-(--sub)',
        TAP
      )}
    >
      <Icon name={icon} /> <span className='truncate pr-4'>{label}</span>
    </button>
  );
  const at = (kind: Shelf['kind']): boolean => shelf.kind === kind;
  return (
    <nav className='px-3'>
      {row(at('notes') ? 'lightbulb_fill' : 'lightbulb', 'Notes', () => onGo('/'), at('notes'))}
      {row('notifications', 'Reminders', () => onGo('/reminders'), at('reminders'))}
      <div className='my-2 border-t border-(--line)' />
      {!!labels.length && (
        <p className='flex h-10 items-center justify-between pr-1 pl-4 text-sm text-(--sub)'>
          Labels <Btn onClick={() => void editLabels()}>Edit</Btn>
        </p>
      )}
      {labels.map((label) =>
        row(
          shelf.kind === 'label' && shelf.label === label ? 'label_fill' : 'label',
          label,
          () => onGo(`/label/${encodeURIComponent(label)}`),
          shelf.kind === 'label' && shelf.label === label
        )
      )}
      {row('add', 'Create new label', () => void editLabels(true))}
      <div className='my-2 border-t border-(--line)' />
      {row('archive', 'Archive', () => onGo('/archive'), at('archive'))}
      {row('delete', 'Deleted', () => onGo('/trash'), at('trash'))}
      {row('settings', 'Settings', () => onGo('/settings'))}
    </nav>
  );
}

const editLabels = (adding = false): Promise<void> =>
  ask<void>((close) => <LabelEditor adding={adding} close={close} />).then(() => undefined);

function LabelEditor({ adding, close }: { adding: boolean; close: () => void }): React.JSX.Element {
  const { labels } = state.use();
  const [name, setName] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const add = (): void => {
    if (!name.trim()) return;
    if (addLabel(name)) setName('');
    else toast('This label already exists');
  };
  const save = (label: string): void => {
    const next = names[label]?.trim();
    if (next && next !== label) renameLabel(label, next);
    setNames({});
  };
  const field =
    'h-10 min-w-0 flex-1 border-b border-transparent bg-transparent outline-none focus:border-(--line)';
  return (
    <Dialog
      open
      onClose={() => {
        labels.forEach(save);
        close();
      }}
      label='Edit labels'
      className={cn(
        usePalette(),
        'flex max-h-[80%] w-[21rem] flex-col rounded-[28px] bg-(--surface) py-5 dark:bg-(--high)'
      )}
    >
      <h2 className='px-6 pb-2 text-xl'>Edit labels</h2>
      <div className='min-h-0 overflow-y-auto px-3'>
        <form
          className='flex items-center gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Icon name='add' className='mx-3 text-(--sub)' />
          <input
            autoFocus={adding}
            value={name}
            maxLength={50}
            onChange={(event) => setName(event.target.value)}
            placeholder='Create new label'
            aria-label='Create new label'
            className={field}
          />
          <IconBtn icon='check' label='Create label' size={40} disabled={!name.trim()} onClick={add} />
        </form>
        {labels.map((label) => (
          <div key={label} className='flex items-center gap-2'>
            <IconBtn
              icon='delete'
              label={`Delete ${label}`}
              onClick={() =>
                void confirmThat({
                  title: 'Delete label?',
                  text: 'We’ll delete this label and remove it from all of your notes. Your notes won’t be deleted.',
                  yes: 'Delete'
                }).then((yes) => yes && renameLabel(label, ''))
              }
              className='text-(--sub)'
            />
            <input
              value={names[label] ?? label}
              maxLength={50}
              onChange={(event) => setNames({ [label]: event.target.value })}
              onBlur={() => save(label)}
              onKeyDown={(event) => event.key === 'Enter' && save(label)}
              aria-label={`Rename ${label}`}
              className={field}
            />
          </div>
        ))}
      </div>
      <Btn
        className='mt-3 mr-4 self-end'
        onClick={() => {
          labels.forEach(save);
          if (name.trim()) addLabel(name);
          close();
        }}
      >
        Done
      </Btn>
    </Dialog>
  );
}

/* ------------------------------------------------------- list ----------------------------------------------------- */

/** Rough height of a card, to fill the columns evenly without measuring. */
const weight = (n: Note, width: number): number => {
  const chars = width / 7.4;
  const lines = (text: string): number =>
    text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / chars)), 0);
  return (
    48 +
    (n.images.length ? width * 0.75 : 0) +
    (n.title ? lines(n.title) * 22 : 0) +
    (n.items ? Math.min(9, n.items.length) * 26 : Math.min(12, lines(n.text)) * 20) +
    (n.labels.length || n.remindAt ? 34 : 0)
  );
};

function Wall({
  list,
  grid,
  chosen,
  onOpen,
  onHold,
  onMove
}: {
  list: Note[];
  grid: boolean;
  chosen: string[];
  onOpen: (note: Note) => void;
  onHold: (note: Note) => void;
  onMove?: (id: string, before: string) => void;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const held = useRef(false);
  useEffect(() => {
    const el = box.current;
    // A finger that carries a note must not scroll the wall.
    const still = (event: TouchEvent): void => {
      if (held.current && event.cancelable) event.preventDefault();
    };
    el?.addEventListener('touchmove', still, { passive: false });
    return () => el?.removeEventListener('touchmove', still);
  }, []);
  const count = grid && width ? Math.max(2, Math.min(6, Math.floor(width / 230))) : 1;
  const cell = width / count;
  const columns: Note[][] = Array.from({ length: count }, () => []);
  const heights = columns.map(() => 0);
  for (const note of list) {
    const at = heights.indexOf(Math.min(...heights));
    columns[at].push(note);
    heights[at] += weight(note, cell - 40);
  }
  return (
    <div
      ref={box}
      className={cn('flex gap-2', !grid && 'mx-auto max-w-[37.5rem]')}
      onPointerDownCapture={() => void (held.current = false)}
      onPointerUp={() => void (held.current = false)}
      onPointerMove={(event) => {
        // A held note is carried around while the button or finger stays down.
        if (!onMove || !held.current || chosen.length !== 1) return;
        const over = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>('[data-note]')?.dataset.note;
        if (over && over !== chosen[0]) onMove(chosen[0], over);
      }}
    >
      {columns.map((column, i) => (
        <div key={i} className='min-w-0 flex-1 space-y-2'>
          {column.map((note) => (
            <Card
              key={note.id}
              note={note}
              chosen={chosen.includes(note.id)}
              onOpen={() => onOpen(note)}
              onHold={() => {
                held.current = !!onMove;
                onHold(note);
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function Shelves({
  shelf,
  navigate,
  onDrawer
}: {
  shelf: Shelf;
  navigate: SurfaceProps['navigate'];
  onDrawer: () => void;
}): React.JSX.Element {
  const { grid, sort } = state.use();
  const google = useAccount('google');
  const now = useNow(MINUTE);
  const dark = useDark();
  const palette = usePalette();
  const [chosen, setChosen] = useState<string[]>([]);
  const [colouring, setColouring] = useState(false);
  const list = onShelf(shelf);
  const picked = list.filter(({ id }) => chosen.includes(id));
  const inTrash = shelf.kind === 'trash';
  const label = shelf.kind === 'label' ? shelf.label : undefined;

  const open = (note: Note): void => {
    if (chosen.length) return toggle(note);
    navigate(`/note/${note.id}`);
  };
  const toggle = ({ id }: Note): void =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const create = (list_: boolean): void =>
    navigate(`/note/${createNote({ items: list_ ? toChecklist('') : null, labels: label ? [label] : [] })}`);
  const each = (run: (note: Note) => void): void => {
    picked.forEach(run);
    setChosen([]);
  };
  const remove = (): void => {
    const ids = picked.map(({ id }) => id);
    const many = ids.length > 1 ? `${ids.length} notes` : 'Note';
    if (inTrash)
      return void confirmThat({
        title: `Delete ${ids.length > 1 ? 'notes' : 'note'} forever?`,
        yes: 'Delete'
      }).then((yes) => {
        if (yes) erase(ids);
        setChosen([]);
      });
    each(({ id }) => trash(id));
    toast(`${many} moved to trash`, { label: 'Undo', run: () => ids.forEach(restore) });
  };
  const archive = (): void => {
    const to = !picked.every((n) => n.archived);
    const ids = picked.map(({ id }) => id);
    const set = (value: boolean) => (id: string) =>
      changeNote(id, (n) => void ((n.archived = value), value && (n.pinned = false)), true);
    ids.forEach(set(to));
    setChosen([]);
    toast(`${ids.length > 1 ? `${ids.length} notes` : 'Note'} ${to ? 'archived' : 'unarchived'}`, {
      label: 'Undo',
      run: () => ids.forEach(set(!to))
    });
  };
  const move = (id: string, over: string): void =>
    state.set((s) => {
      if (s.sort !== 'custom') s.order = onShelf({ kind: 'notes' }).map((n) => n.id);
      s.sort = 'custom';
      const [from, to] = [s.order.indexOf(id), s.order.indexOf(over)];
      if (from < 0 || to < 0) return;
      s.order.splice(from, 1);
      s.order.splice(to, 0, id);
    });

  const groups: [string, Note[]][] =
    shelf.kind === 'reminders'
      ? [
          ['Past', list.filter((n) => (n.remindAt ?? 0) <= now)],
          ['Upcoming', list.filter((n) => (n.remindAt ?? 0) > now)]
        ]
      : inTrash
        ? [['', list]]
        : [
            ['Pinned', list.filter((n) => n.pinned)],
            [list.some((n) => n.pinned) ? 'Others' : '', list.filter((n) => !n.pinned && !n.archived)],
            [list.some((n) => !n.archived) ? 'Archive' : '', list.filter((n) => n.archived)]
          ];

  return (
    <div className='flex h-full flex-col'>
      {chosen.length ? (
        <header className='flex h-20 shrink-0 items-center bg-(--surface) px-1 dark:bg-(--high)'>
          <IconBtn icon='close' label='Clear selection' onClick={() => setChosen([])} />
          <span className='flex-1 px-2 text-xl'>{chosen.length}</span>
          {inTrash ? (
            <>
              <IconBtn
                icon='restore_from_trash'
                label='Restore'
                onClick={() => each(({ id }) => restore(id))}
              />
              <IconBtn icon='delete_forever' label='Delete forever' onClick={remove} />
            </>
          ) : (
            <>
              <IconBtn
                icon={picked.every((n) => n.pinned) ? 'push_pin_fill' : 'push_pin'}
                label={picked.every((n) => n.pinned) ? 'Unpin' : 'Pin'}
                onClick={() => {
                  const pinned = !picked.every((n) => n.pinned);
                  each(({ id }) =>
                    changeNote(
                      id,
                      (n) => void Object.assign(n, { pinned, ...(pinned && { archived: false }) }),
                      true
                    )
                  );
                }}
              />
              <IconBtn icon='palette' label='Color' onClick={() => setColouring(true)} />
              <IconBtn
                icon='label'
                label='Labels'
                onClick={() =>
                  void ask<string[]>((close) => (
                    <LabelPicker first={picked[0]?.labels ?? []} close={close} />
                  )).then((labels) => {
                    if (labels) each(({ id }) => changeNote(id, (n) => void (n.labels = labels), true));
                  })
                }
              />
              <More
                items={[
                  { label: picked.every((n) => n.archived) ? 'Unarchive' : 'Archive', onSelect: archive },
                  { label: 'Delete', onSelect: remove },
                  {
                    label: 'Make a copy',
                    onSelect: () =>
                      each(
                        ({ id: _id, createdAt: _c, editedAt: _e, remindAt: _r, ...rest }) =>
                          void createNote({ ...structuredClone(rest), pinned: false })
                      )
                  }
                ]}
              />
            </>
          )}
        </header>
      ) : (
        <header className='flex h-20 shrink-0 items-center gap-1 pr-3 pl-2'>
          <IconBtn icon='menu' label='Open menu' onClick={onDrawer} className='@min-[62rem]:hidden' />
          {shelf.kind === 'notes' ? (
            <div className='mx-auto flex h-14 min-w-0 flex-1 items-center rounded-full bg-(--surface) @min-[44rem]:max-w-[45rem] dark:bg-(--high)'>
              <button
                type='button'
                onClick={() => navigate('/search')}
                className={cn(
                  'h-full min-w-0 flex-1 truncate rounded-full pl-5 text-left text-base text-(--sub)',
                  TAP
                )}
              >
                Search Keep
              </button>
              <IconBtn
                icon={grid ? 'view_agenda' : 'grid_view'}
                label={grid ? 'Single-column view' : 'Multi-column view'}
                onClick={() => state.set((s) => void (s.grid = !s.grid))}
              />
              <More
                icon='swap_vert'
                label='Sort'
                items={(
                  [
                    ['custom', 'Custom'],
                    ['created', 'Date created'],
                    ['edited', 'Date modified']
                  ] as const
                ).map(([value, name]) => ({
                  label: name,
                  checked: sort === value,
                  onSelect: () => state.set((s) => void (s.sort = value))
                }))}
              />
            </div>
          ) : (
            <>
              <h1 className='flex-1 truncate px-2 text-[22px]'>
                {label ?? TITLE[shelf.kind as keyof typeof TITLE]}
              </h1>
              {inTrash ? (
                !!list.length && (
                  <Btn
                    onClick={() =>
                      void confirmThat({
                        title: 'Empty trash?',
                        text: 'All notes in the trash will be deleted forever.',
                        yes: 'Empty trash'
                      }).then((yes) => yes && erase(list.map(({ id }) => id)))
                    }
                  >
                    Empty trash
                  </Btn>
                )
              ) : (
                <>
                  <IconBtn icon='search' label='Search' onClick={() => navigate('/search')} />
                  <IconBtn
                    icon={grid ? 'view_agenda' : 'grid_view'}
                    label={grid ? 'Single-column view' : 'Multi-column view'}
                    onClick={() => state.set((s) => void (s.grid = !s.grid))}
                  />
                </>
              )}
            </>
          )}
          <button
            type='button'
            aria-label='Google Account'
            onClick={() => openApp('settings', '/')}
            className={cn('rounded-full p-1', TAP)}
          >
            <Face
              name={google?.displayName ?? 'You'}
              src={google?.avatarUrl}
              own
              size={32}
              unknown={!google}
            />
          </button>
        </header>
      )}
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-28'>
        {inTrash && !!list.length && (
          <p className='pb-4 text-center text-sm text-(--sub) italic'>
            Notes in the trash are deleted after 7 days.
          </p>
        )}
        {groups.map(
          ([title, notes]) =>
            !!notes.length && (
              <section key={title || 'notes'} className='pb-5'>
                {title && <h2 className='pb-2 pl-2 text-[13px] font-medium text-(--sub)'>{title}</h2>}
                <Wall
                  list={notes}
                  grid={grid}
                  chosen={chosen}
                  onOpen={open}
                  onHold={toggle}
                  onMove={shelf.kind === 'notes' ? move : undefined}
                />
              </section>
            )
        )}
        {!list.length && <Nothing shelf={shelf} />}
      </div>
      {!inTrash && shelf.kind !== 'archive' && !chosen.length && (
        <More
          align='end'
          label='New note'
          trigger={
            <Fab
              icon='add'
              label='New note'
              onClick={() => undefined}
              className='absolute right-4 bottom-4'
            />
          }
          items={[
            { label: 'List', icon: <Icon name='check_box' />, onSelect: () => create(true) },
            {
              label: 'Image',
              icon: <Icon name='image' />,
              onSelect: () => navigate(`/note/${createNote({ labels: label ? [label] : [] })}?add=image`)
            },
            {
              label: 'Drawing',
              icon: <Icon name='brush' />,
              onSelect: () => navigate(`/note/${createNote({ labels: label ? [label] : [] })}?add=drawing`)
            },
            { label: 'Text', icon: <Icon name='notes' />, onSelect: () => create(false) }
          ]}
        />
      )}
      <Dialog
        open={colouring}
        onClose={() => setColouring(false)}
        label='Color'
        placement='sheet'
        className={cn(palette, 'w-full max-w-[40rem] rounded-t-[28px] bg-(--surface) py-6 dark:bg-(--high)')}
      >
        <Colours
          note={picked[0]}
          dark={dark}
          onColor={(color) => {
            each(({ id }) =>
              changeNote(id, (n) => void Object.assign(n, { color, background: undefined }), true)
            );
            setColouring(false);
          }}
        />
      </Dialog>
    </div>
  );
}

function Nothing({ shelf }: { shelf: Shelf }): React.JSX.Element {
  const [icon, title] = (
    {
      notes: ['lightbulb', 'Notes you add appear here'],
      reminders: ['notifications', 'Notes with upcoming reminders appear here'],
      archive: ['archive', 'Your archived notes appear here'],
      trash: ['delete', 'No notes in trash'],
      label: ['label', 'No notes with this label yet']
    } as const
  )[shelf.kind];
  return (
    <div className='flex flex-col items-center gap-5 pt-32 text-center text-(--sub)'>
      <Icon name={icon} size={112} className='opacity-25' />
      <p>{title}</p>
    </div>
  );
}

/* ------------------------------------------------------ search ---------------------------------------------------- */

const TYPES: { id: NonNullable<Filter['type']>; label: string; icon: IconName }[] = [
  { id: 'reminders', label: 'Reminders', icon: 'notifications' },
  { id: 'lists', label: 'Lists', icon: 'check_box' },
  { id: 'images', label: 'Images', icon: 'image' },
  { id: 'urls', label: 'URLs', icon: 'link' }
];

function Search({
  navigate,
  back
}: {
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const { labels, grid, notes: all } = state.use();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>({});
  const dark = useDark();
  const on = !!text.trim() || Object.values(filter).some(Boolean);
  const found = on ? searchNotes(text, filter) : [];
  const colors = [
    ...new Set(
      Object.values(all).flatMap((n) => (n.deletedAt === undefined && !n.background ? [n.color] : []))
    )
  ].sort((a, b) => Object.keys(NOTE_COLORS).indexOf(a) - Object.keys(NOTE_COLORS).indexOf(b));
  const tile = 'mb-2 grid h-14 w-full max-w-22 place-items-center rounded-full bg-(--tint) text-(--on-tint)';
  const section = (
    title: string,
    tiles: [string, React.ReactNode, () => void][]
  ): React.JSX.Element | null =>
    tiles.length ? (
      <section key={title} className='pt-6'>
        <h2 className='px-1 pb-3 text-sm font-medium'>{title}</h2>
        <div className='grid grid-cols-4 gap-2 @min-[44rem]:grid-cols-8'>
          {tiles.map(([label, body, run]) => (
            <button
              key={label}
              type='button'
              onClick={run}
              className='flex min-w-0 flex-col items-center text-xs outline-none focus-visible:underline'
            >
              {body}
              <span className='max-w-full truncate'>{label}</span>
            </button>
          ))}
        </div>
      </section>
    ) : null;
  return (
    <Root palette={DARK} className='flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center border-b border-(--line) px-1'>
        <IconBtn
          icon='arrow_back'
          label='Back'
          onClick={() => (Object.values(filter).some(Boolean) ? setFilter({}) : back())}
        />
        <input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder='Search Keep'
          aria-label='Search Keep'
          className='h-full min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-(--sub)'
        />
        {text && <IconBtn icon='close' label='Clear' onClick={() => setText('')} />}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-10'>
        {Object.values(filter).some(Boolean) && (
          <div className='flex flex-wrap gap-2 pt-4'>
            {filter.type && (
              <Chip on onClick={() => setFilter({ ...filter, type: undefined })}>
                {TYPES.find((t) => t.id === filter.type)?.label}
              </Chip>
            )}
            {filter.label && (
              <Chip on onClick={() => setFilter({ ...filter, label: undefined })}>
                {filter.label}
              </Chip>
            )}
            {filter.color && (
              <Chip on onClick={() => setFilter({ ...filter, color: undefined })}>
                {filter.color}
              </Chip>
            )}
          </div>
        )}
        {on ? (
          found.length ? (
            <div className='pt-4'>
              <Wall
                list={found}
                grid={grid}
                chosen={[]}
                onOpen={(note) => navigate(`/note/${note.id}`)}
                onHold={(note) => navigate(`/note/${note.id}`)}
              />
            </div>
          ) : (
            <Empty icon='search' title='No matching notes' />
          )
        ) : (
          <div className='mx-auto max-w-[60rem]'>
            {section(
              'Types',
              TYPES.map(({ id, label, icon }) => [
                label,
                <span key={id} className={tile}>
                  <Icon name={icon} />
                </span>,
                () => setFilter({ type: id })
              ])
            )}
            {section(
              'Labels',
              labels.map((label) => [
                label,
                <span key={label} className={tile}>
                  <Icon name='label' />
                </span>,
                () => setFilter({ label })
              ])
            )}
            {section(
              'Colors',
              colors.map((color: ColorName) => [
                color,
                <span
                  key={color}
                  className={cn(
                    tile,
                    color === 'Default' && 'border border-(--line) bg-(--surface)! text-(--text)!'
                  )}
                  style={paperStyle({ color }, dark)}
                >
                  {color === 'Default' && <Icon name='format_color_reset' />}
                </span>,
                () => setFilter({ color })
              ])
            )}
          </div>
        )}
      </div>
    </Root>
  );
}

function KeepSettings({ back }: { back: () => void }): React.JSX.Element {
  const { addAtTop, checkedLast } = state.use();
  return (
    <Root palette={DARK} className='flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Settings</h1>
      </header>
      <div className='mx-auto w-full max-w-[40rem] px-3'>
        <h2 className='px-4 pt-4 pb-2 text-sm font-medium text-(--primary)'>Display options</h2>
        <div className='space-y-0.5 overflow-hidden rounded-3xl *:bg-(--surface)'>
          <Setting title='Add new items to bottom'>
            <Switch
              label='Add new items to bottom'
              on={!addAtTop}
              onChange={(on) => state.set((s) => void (s.addAtTop = !on))}
            />
          </Setting>
          <Setting title='Move checked items to bottom'>
            <Switch
              label='Move checked items to bottom'
              on={checkedLast}
              onChange={(on) => state.set((s) => void (s.checkedLast = on))}
            />
          </Setting>
          <Setting
            title='Change theme'
            text='Follows the phone'
            onClick={() => openApp('settings', '/display')}
          />
        </div>
      </div>
    </Root>
  );
}
