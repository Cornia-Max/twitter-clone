import { useCallback, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform } from 'framer-motion';
import { Blocks, Camera, Info, LayoutGrid, Mic, Palette, Pencil, Trash2, X } from 'lucide-react';
import { useLongPress } from '@/ui/gestures';
import { BrandLogo } from '@/ui/brand-logo';
import {
  findSpot,
  isFolder,
  isReserved,
  isWidget,
  moveOnHome,
  occupied,
  PAGE_SIZE,
  removeFromHome,
  sizeOf,
  WIDGETS,
  DOCK_SIZE,
  COLUMNS,
  ROWS
} from '../../home-layout';
import { getApp, openUrl, os, osUi } from '../../api';
import { useMetrics } from '../metrics';
import { usePan } from '../pan';
import { drawerPanel, shadePanel } from '../panels';
import { calm, stage } from '../stage';
import { UpdateStrip } from '../update-strip';
import { AppIcon } from './app-icon';
import { AtAGlance } from './at-a-glance';
import { armDrag, dragging, dragX, dragY, homeNow, setHome } from './drag';
import { Drawer } from './drawer';
import { FolderIcon, FolderSheet, FolderTile, openFolder } from './folder';
import { IconMenu } from './icon-menu';
import { askUninstall, canUninstall, openAppInfo, openWallpaperPicker, openWidgetPicker } from './sheets';
import { Widget, WidgetFace } from './widgets';
import type { Spot } from '../../home-layout';
import type { IconPress } from './app-icon';
import type { MenuItem } from './icon-menu';

interface OpenMenu {
  anchor: { x: number; y: number; w: number; h: number };
  label: string;
  items: MenuItem[];
}

/** The icon under the finger, and where it may be thrown away. */
function DragLayer(): React.JSX.Element | null {
  const { id, fromDrawer, over } = dragging.use();
  const { statusBar, icon: size } = useMetrics();
  if (!id) return null;
  const bin = (area: 'remove' | 'uninstall', label: string, icon: React.ReactNode): React.JSX.Element => (
    <div
      data-spot={area}
      className={cn(
        'flex h-14 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-medium transition-colors',
        over?.area === area ? 'bg-white text-neutral-900' : 'bg-neutral-900/75 text-white backdrop-blur-md'
      )}
    >
      {icon}
      {label}
    </div>
  );
  return (
    <div className='pointer-events-none absolute inset-0 z-[56] font-google'>
      <div
        className='pointer-events-auto mx-auto flex max-w-[480px] gap-2 px-5'
        style={{ paddingTop: `calc(${statusBar} + 6px)` }}
      >
        {!fromDrawer && bin('remove', 'Remove', <X size={18} />)}
        {canUninstall(id) && bin('uninstall', 'Uninstall', <Trash2 size={18} />)}
      </div>
      <motion.div className='absolute top-0 left-0' style={{ x: dragX, y: dragY }}>
        <div className='-translate-x-1/2 -translate-y-1/2 scale-115 drop-shadow-[0_10px_18px_rgb(0_0_0/.45)]'>
          {isFolder(id) ? (
            <FolderTile id={id} />
          ) : isWidget(id) ? (
            <span
              className='block'
              style={{
                width: (stage.width / COLUMNS - 14) * sizeOf(id).w,
                height: (stage.width / COLUMNS - 14) * 2
              }}
            >
              <WidgetFace id={id} />
            </span>
          ) : (
            <BrandLogo brand={getApp(id)?.brand ?? id} size={size} variant='tile' className='rounded-full!' />
          )}
        </div>
      </motion.div>
    </div>
  );
}

const nudge = (id: string, key: string): void => {
  const layout = homeNow();
  const from = findSpot(layout, id);
  if (!from) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[key] ?? 0;
  let to: Spot;
  if (from.area === 'dock') {
    if (key === 'ArrowUp') to = { area: 'page', page: 0, cell: PAGE_SIZE - COLUMNS + from.index };
    else if (Math.abs(step) === 1) to = { area: 'dock', index: Math.max(0, from.index + step) };
    else return;
  } else {
    const cell = from.cell + step;
    if (cell >= PAGE_SIZE) to = { area: 'dock', index: from.cell % COLUMNS };
    else if (cell < 0) return;
    else to = { area: 'page', page: from.page, cell };
  }
  setHome(moveOnHome(layout, id, to));
  // The icon was drawn again in its new cell; the keyboard stays with it.
  requestAnimationFrame(() =>
    stage.launcher?.querySelector(`[data-icon="${id}"]`)?.closest('button')?.focus({ preventScroll: true })
  );
};

/** Icons on the home screen; memoised by content so a clock tick or a notification never redraws the grid. */
function Page({
  page,
  cells,
  offscreen,
  width,
  onHold
}: {
  page: number;
  cells: string[];
  offscreen: boolean;
  width: string;
  onHold: (press: IconPress) => void;
}): React.JSX.Element {
  const { short } = useMetrics();
  const { lifted, over, onto } = dragging.use((s) => ({
    lifted: s.id,
    over: s.over?.area === 'page' && s.over.page === page ? s.over.cell : -1,
    onto: s.over?.area === 'page' && Boolean(s.over.onto)
  }));
  const taken = occupied(cells);
  return (
    <div
      inert={offscreen}
      className='grid h-full shrink-0 grid-cols-5 px-3'
      style={{ gridTemplateRows: `repeat(${ROWS}, minmax(0, 1fr))`, width }}
    >
      {page === 0 && (
        <div className={cn('col-span-5 transition-opacity', lifted && 'opacity-0')}>
          <AtAGlance />
        </div>
      )}
      {Array.from({ length: PAGE_SIZE }, (_, cell) => {
        const id = cells[cell] ?? '';
        const under = !id && taken.has(cell);
        // While something is in the air every cell can take it; otherwise a widget fills all of its own.
        if (isReserved(page, cell) || (under && !lifted)) return null;
        const { w, h } = lifted && lifted !== id && !isWidget(id) ? { w: 1, h: 1 } : sizeOf(id);
        const shared = { lifted: lifted === id, onHold, onNudge: (key: string) => nudge(id, key) };
        return (
          <div
            key={cell}
            data-spot={`page:${page}:${cell}`}
            className={cn('relative grid min-h-0 min-w-0 place-items-center', under && 'pointer-events-none')}
            style={{
              gridColumn: `${(cell % COLUMNS) + 1} / span ${w}`,
              gridRow: `${Math.floor(cell / COLUMNS) + 1} / span ${h}`
            }}
          >
            {lifted && over === cell && (
              <span
                aria-hidden
                className={cn(
                  'absolute -translate-y-2.5 rounded-full transition-[width,height] duration-150',
                  onto ? 'h-[76px] w-[76px] bg-white/30' : 'h-[62px] w-[62px] border-2 border-white/70'
                )}
              />
            )}
            {isWidget(id) ? (
              <Widget id={id} {...shared} />
            ) : isFolder(id) ? (
              <FolderIcon id={id} label={!short} className='w-full' {...shared} />
            ) : (
              id && <AppIcon id={id} home label={!short} className='w-full' {...shared} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Dock({ onHold }: { onHold: (press: IconPress) => void }): React.JSX.Element {
  const dock = os.use((s) => s.dock);
  const { lifted, over } = dragging.use((s) => ({
    lifted: s.id,
    over: s.over?.area === 'dock' ? s.over.index : -1
  }));
  const spare = lifted && !dock.includes(lifted) && dock.length < DOCK_SIZE;
  return (
    <div
      className='mx-auto flex h-[74px] w-full max-w-[520px] items-center px-3'
      role='group'
      aria-label='Dock'
    >
      {[...dock, ...(spare || !dock.length ? [''] : [])].map((id, index) => (
        <div
          key={id || 'spare'}
          data-spot={`dock:${index}`}
          className={cn(
            'grid h-full min-w-0 flex-1 place-items-center rounded-[28px] transition-colors',
            lifted && over === index && 'bg-white/20'
          )}
        >
          {isFolder(id) ? (
            <FolderIcon
              id={id}
              label={false}
              lifted={lifted === id}
              onHold={onHold}
              onNudge={(key) => nudge(id, key)}
            />
          ) : (
            id && (
              <AppIcon
                id={id}
                home
                label={false}
                lifted={lifted === id}
                onHold={onHold}
                onNudge={(key) => nudge(id, key)}
              />
            )
          )}
        </div>
      ))}
    </div>
  );
}

function SearchPill(): React.JSX.Element {
  return (
    <div className='mx-auto w-full max-w-[520px] px-6 pt-2 pb-2.5'>
      <button
        aria-label='Google search'
        className='flex h-[52px] w-full items-center gap-3 rounded-full bg-[#f3f4f9] px-4 text-[#444746] shadow-[0_2px_10px_rgb(0_0_0/.18)] outline-white transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[.985] dark:bg-[#23262d] dark:text-[#c4c7c5]'
        onClick={() => openUrl('https://www.google.com/')}
      >
        <BrandLogo brand='google' size={22} />
        <span className='flex-1' />
        <Mic size={20} aria-hidden />
        <Camera size={20} aria-hidden />
      </button>
    </div>
  );
}

/** Home screen: pages, dock, search. Swipe up for all apps, down for the shade, sideways for pages. */
export function Launcher(): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { statusBar, navBar, view, short } = useMetrics();
  const pages = os.use((s) => s.pages);
  const theme = os.use((s) => s.theme);
  const idle = os.use((s) => !s.front);
  const covered = osUi.use((s) => s.recents || s.locked || s.shade || s.powerMenu || s.sheets.length > 0);
  const inDrawer = osUi.use((s) => s.drawer);
  const lifted = dragging.use((s) => s.id);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [page, setPage] = useState(0);
  const x = useMotionValue(0);
  const scale = useTransform(stage.home, [0, 1], [0.88, 1]);
  const opacity = useTransform<number, number>(
    [stage.home, drawerPanel.progress, shadePanel.progress],
    ([home, drawer, shade]) => Math.max(0, home * (1 - drawer * 2.2)) * (1 - shade)
  );

  const visible = view === 'phone' && !short ? 1 : 2;
  const shown = lifted && pages.at(-1)?.some(Boolean) ? [...pages, []] : pages;
  const count = Math.max(shown.length, visible);
  const last = count - visible;
  const at = Math.min(page, last);

  const goTo = useCallback(
    (next: number): void => {
      const to = Math.max(0, Math.min(last, next));
      setPage(to);
      const px = (-to * stage.width) / visible;
      if (calm()) x.set(px);
      else animate(x, px, { type: 'spring', stiffness: 380, damping: 40 });
    },
    [last, visible, x]
  );
  const flip = useRef(goTo);
  const current = useRef(at);
  useEffect(() => {
    flip.current = goTo;
    current.current = at;
  });
  // A page went away, or the device was folded.
  useEffect(() => {
    const align = (): void => x.set((-current.current * stage.width) / visible);
    align();
    const observer = new ResizeObserver(align);
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, [at, visible, x]);

  useEffect(() => {
    stage.launcher = root.current;
    if (root.current) root.current.style.visibility = stage.home.get() > 0.001 ? '' : 'hidden';
    return () => void (stage.launcher = null);
  }, []);
  useMotionValueEvent(stage.home, 'change', (value) => {
    const wanted = value > 0.001 ? '' : 'hidden';
    if (root.current && root.current.style.visibility !== wanted) root.current.style.visibility = wanted;
  });

  const boxOf = (tile: Element): OpenMenu['anchor'] => {
    const box = tile.getBoundingClientRect();
    const base = stage.screen?.getBoundingClientRect() ?? box;
    const { scale: s } = stage;
    return {
      x: (box.left - base.left) / s,
      y: (box.top - base.top) / s,
      w: box.width / s,
      h: box.height / s
    };
  };
  const onHold = useCallback((press: IconPress, fromDrawer = false): void => {
    const { id, tile } = press;
    const items: MenuItem[] = isFolder(id)
      ? [
          {
            label: 'Edit name',
            icon: <Pencil size={20} />,
            onSelect: () => openFolder.set((s) => void (s.id = id))
          }
        ]
      : isWidget(id)
        ? []
        : [{ label: 'App info', icon: <Info size={20} />, onSelect: () => openAppInfo(id) }];
    if (!fromDrawer)
      items.push({
        label: 'Remove',
        icon: <X size={20} />,
        onSelect: () => setHome(removeFromHome(homeNow(), id))
      });
    if (canUninstall(id))
      items.push({ label: 'Uninstall', icon: <Trash2 size={20} />, onSelect: () => void askUninstall(id) });
    setMenu({
      anchor: boxOf(tile),
      label: isWidget(id) ? WIDGETS[id].name : (getApp(id)?.name ?? 'Folder'),
      items
    });
    armDrag(press, {
      fromDrawer,
      onLift: () => {
        setMenu(null);
        openFolder.set((s) => void (s.id = null));
      },
      flip: (direction) => flip.current(current.current + direction)
    });
  }, []);
  const holdHome = useCallback((press: IconPress) => onHold(press), [onHold]);

  const background = useLongPress(({ x: left, y: top }) => {
    const base = stage.screen?.getBoundingClientRect();
    if (!base) return;
    setMenu({
      anchor: { x: (left - base.left) / stage.scale, y: (top - base.top) / stage.scale, w: 0, h: 0 },
      label: 'Home screen',
      items: [
        { label: 'Wallpaper & style', icon: <Palette size={20} />, onSelect: openWallpaperPicker },
        { label: 'Widgets', icon: <Blocks size={20} />, onSelect: () => openWidgetPicker(current.current) },
        {
          label: 'All apps',
          icon: <LayoutGrid size={20} />,
          onSelect: () => osUi.set((s) => void (s.drawer = true))
        }
      ]
    });
  });
  const onIcon = (event: { target: EventTarget }): boolean =>
    Boolean((event.target as Element).closest('button'));

  const start = useRef<{ axis: 'x' | 'up' | 'down'; x: number }>({ axis: 'x', x: 0 });
  const pan = usePan({
    onStart: ({ axis, dy }) => {
      if (dragging.get().id || menu || osUi.get().drawer) return false;
      start.current = { axis: axis === 'x' ? 'x' : dy < 0 ? 'up' : 'down', x: x.get() };
    },
    onMove: ({ dx, dy }) => {
      const { axis, x: from } = start.current;
      if (axis === 'up') drawerPanel.pull(0, -dy);
      else if (axis === 'down') shadePanel.pull(0, dy);
      else {
        const low = (-last * stage.width) / visible;
        const raw = from + dx;
        x.set(raw > 0 ? raw * 0.25 : raw < low ? low + (raw - low) * 0.25 : raw);
      }
    },
    onEnd: ({ dx, vx, vy }) => {
      const { axis } = start.current;
      if (axis === 'up') drawerPanel.release(-vy);
      else if (axis === 'down') shadePanel.release(vy);
      else
        goTo(at + (dx < -stage.width * 0.3 || vx < -0.4 ? 1 : dx > stage.width * 0.3 || vx > 0.4 ? -1 : 0));
    }
  });
  const wheeled = useRef(0);

  return (
    <>
      <motion.div
        ref={root}
        aria-label='Home screen'
        role='main'
        inert={!idle || covered || inDrawer}
        className={cn('@container absolute inset-0 flex touch-none flex-col text-white select-none', theme)}
        style={{ scale, opacity, paddingTop: statusBar, paddingBottom: navBar }}
        {...background}
        onPointerDown={(event) => {
          pan.onPointerDown(event);
          if (!onIcon(event)) background.onPointerDown(event);
        }}
        onContextMenu={(event) => (onIcon(event) ? event.preventDefault() : background.onContextMenu(event))}
        onWheel={(event) => {
          if (event.timeStamp - wheeled.current < 450) return;
          if (Math.abs(event.deltaX) > 12) goTo(at + Math.sign(event.deltaX));
          else if (event.deltaY > 12) osUi.set((s) => void (s.drawer = true));
          else if (event.deltaY < -12) osUi.set((s) => void (s.shade = true));
          else return;
          wheeled.current = event.timeStamp;
        }}
      >
        <div className='min-h-0 flex-1 overflow-clip [text-shadow:0_1px_3px_rgb(0_0_0/.5)]'>
          <motion.div className='flex h-full' style={{ x }}>
            {Array.from({ length: count }, (_, i) => (
              <Page
                key={i}
                page={i}
                cells={shown[i] ?? []}
                offscreen={i < at || i >= at + visible}
                width={`${100 / visible}%`}
                onHold={holdHome}
              />
            ))}
          </motion.div>
        </div>
        <UpdateStrip />
        <div className='flex h-5 items-center justify-center'>
          {last > 0 &&
            Array.from({ length: last + 1 }, (_, i) => (
              <button
                key={i}
                aria-label={`Page ${i + 1} of ${last + 1}`}
                aria-current={i === at}
                className='grid h-5 place-items-center px-1 outline-white focus-visible:outline-2'
                onClick={() => goTo(i)}
              >
                <span
                  className={cn(
                    'h-1.5 rounded-full bg-white transition-all',
                    i === at ? 'w-4' : 'w-1.5 opacity-50'
                  )}
                />
              </button>
            ))}
        </div>
        <Dock onHold={holdHome} />
        {!short && <SearchPill />}
      </motion.div>
      <FolderSheet onHold={holdHome} />
      <Drawer onHold={onHold} />
      <DragLayer />
      {menu && <IconMenu {...menu} onClose={() => setMenu(null)} />}
    </>
  );
}
