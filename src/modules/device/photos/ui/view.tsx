import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { onBack, share, toast } from '@/os/api';
import { basename, dirname, useDir, vfs } from '@/kernel/vfs';
import { bytes, fullDate } from '@/ui/format';
import { useSize } from '@/ui/gestures';
import { MapView } from '@/ui/map';
import { Media, useMediaUrl, vfsUrl } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { Alert, Btn, Icon, IconBtn, M3, More, Sheet, TAP } from '../../shared/kit';
import { routeTo } from '../../shared/route';
import { useThumb } from '../../shared/thumb';
import { categoryOf, exportToDevice } from '../../files/ops';
import { useFileActions } from '../../files/ui/actions';
import { moveToTrash, restore } from '../../files/trash';
import { folderName, photos, setFavourite } from '../library';
import { readExif } from '../exif';
import { AddToAlbum } from './albums';
import type { VStat } from '@/kernel/vfs';
import type { SurfaceProps } from '@/contracts/module';
import type { PhotoInfo } from '../exif';
import type { IconName } from '../../shared/kit';

const MOST = 8;
interface Pose {
  scale: number;
  x: number;
  y: number;
}
const REST: Pose = { scale: 1, x: 0, y: 0 };

/** Pinch, wheel and double tap zoom; one finger pans, or turns the page when nothing is zoomed. */
function Zoomable({
  children,
  onPage,
  onUp,
  onDown,
  onTap,
  label
}: {
  children: React.ReactNode;
  onPage: (by: 1 | -1) => boolean;
  onUp: () => void;
  onDown: () => void;
  onTap: () => void;
  label: string;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const [pose, setPose] = useState<Pose>(REST);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef({ x: 0, y: 0, at: 0, moved: false, tapAt: 0 });
  const tapping = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tapping.current), []);

  const fit = ({ scale, x, y }: Pose): Pose => {
    const s = Math.min(MOST, Math.max(1, scale));
    const [mx, my] = [((s - 1) * size.width) / 2, ((s - 1) * size.height) / 2];
    return { scale: s, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  };
  /** Zooms so that the point under the fingers stays there. */
  const zoomAt = (scale: number, clientX: number, clientY: number): void =>
    setPose((old) => {
      const frame = box.current!.getBoundingClientRect();
      const [px, py] = [clientX - frame.left - frame.width / 2, clientY - frame.top - frame.height / 2];
      const s = Math.min(MOST, Math.max(1, scale));
      const k = s / old.scale;
      return fit({ scale: s, x: px - (px - old.x) * k, y: py - (py - old.y) * k });
    });

  return (
    <div
      ref={box}
      role='group'
      aria-label={label}
      className='absolute inset-0 touch-none overflow-hidden select-none'
      onWheel={(event) => zoomAt(pose.scale * Math.exp(-event.deltaY / 400), event.clientX, event.clientY)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        setHeld(true);
        if (fingers.current.size === 1)
          start.current = {
            ...start.current,
            x: event.clientX,
            y: event.clientY,
            at: event.timeStamp,
            moved: false
          };
      }}
      onPointerMove={(event) => {
        const last = fingers.current.get(event.pointerId);
        if (!last) return;
        const others = [...fingers.current]
          .filter(([id]) => id !== event.pointerId)
          .map(([, point]) => point);
        const now = { x: event.clientX, y: event.clientY };
        fingers.current.set(event.pointerId, now);
        if (Math.hypot(now.x - start.current.x, now.y - start.current.y) > 8) start.current.moved = true;
        if (others.length) {
          const [other] = others;
          const before = Math.hypot(last.x - other.x, last.y - other.y);
          const after = Math.hypot(now.x - other.x, now.y - other.y);
          if (before > 0) zoomAt((pose.scale * after) / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
        } else if (pose.scale > 1.01)
          setPose((old) => fit({ ...old, x: old.x + now.x - last.x, y: old.y + now.y - last.y }));
        else if (start.current.moved) {
          const [dx, dy] = [now.x - start.current.x, now.y - start.current.y];
          setDrag(Math.abs(dx) > Math.abs(dy) ? { x: dx, y: 0 } : { x: 0, y: dy });
        }
      }}
      onPointerUp={(event) => {
        if (!fingers.current.delete(event.pointerId)) return;
        if (fingers.current.size) return;
        setHeld(false);
        const { moved, tapAt, at } = start.current;
        if (!moved) {
          clearTimeout(tapping.current);
          if (event.timeStamp - tapAt < 300) {
            start.current.tapAt = 0;
            if (pose.scale > 1.01) setPose(REST);
            else zoomAt(2.6, event.clientX, event.clientY);
          } else {
            start.current.tapAt = event.timeStamp;
            tapping.current = setTimeout(onTap, 300);
          }
          return;
        }
        const quick = event.timeStamp - at < 260;
        const far = (value: number, edge: number): boolean =>
          Math.abs(value) > edge / 4 || (quick && Math.abs(value) > 30);
        if (far(drag.x, size.width)) onPage(drag.x < 0 ? 1 : -1);
        else if (far(drag.y, size.height)) (drag.y < 0 ? onUp : onDown)();
        setDrag({ x: 0, y: 0 });
      }}
      onPointerCancel={(event) => {
        fingers.current.delete(event.pointerId);
        setHeld(false);
        setDrag({ x: 0, y: 0 });
      }}
    >
      <div
        className={cn(
          'absolute inset-0 grid place-items-center',
          !held && 'transition-transform duration-200'
        )}
        style={{ transform: `translate(${pose.x + drag.x}px, ${pose.y + drag.y}px) scale(${pose.scale})` }}
      >
        {children}
      </div>
    </div>
  );
}

function Picture({
  volume,
  path,
  version
}: {
  volume: string;
  path: string;
  version: number;
}): React.JSX.Element {
  const url = useMediaUrl(vfsUrl(volume, path));
  const thumb = useThumb(volume, path, version);
  const [broken, setBroken] = useState(false);
  if (url === null || broken)
    return (
      <span className='flex flex-col items-center gap-3 text-sm text-white/70'>
        <Icon name='image' size={48} /> This picture cannot be shown
      </span>
    );
  return (
    <img
      src={url ?? thumb?.url}
      alt={basename(path)}
      draggable={false}
      onError={() => setBroken(true)}
      className={cn('pointer-events-none max-h-full max-w-full object-contain', !url && 'h-full w-full')}
    />
  );
}

export function Viewer({
  volume,
  path,
  scope,
  list,
  navigate,
  back
}: {
  volume: string;
  path: string;
  /** Which list the neighbours come from; kept in the route. */
  scope: string;
  list: string[];
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const entries = useDir(volume, dirname(path));
  const entry = entries?.find((other) => other.path === path);
  const [bare, setBare] = useState(false);
  const [details, setDetails] = useState(false);
  const [adding, setAdding] = useState(false);
  const favourite = photos.use((s) => volume === 'phone' && s.favourites.includes(path));
  const at = list.indexOf(path);
  const video = categoryOf(path) === 'videos';
  const go = (to: string): void =>
    navigate(routeTo('/view', { volume: volume === 'phone' ? '' : volume, path: to, in: scope }), {
      replace: true
    });
  const page = (by: 1 | -1): boolean => {
    const next = at < 0 ? undefined : list[at + by];
    if (next) go(next);
    return !!next;
  };
  const actions = useFileActions();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus(), []);
  useEffect(() => (bare ? onBack(() => (setBare(false), true)) : undefined), [bare]);

  const remove = async (): Promise<void> => {
    if (volume !== 'phone' && volume !== 'drive')
      return actions.start({ kind: 'delete', items: [{ volume, path }] });
    const next = list[at + 1] ?? list[at - 1];
    if (next) go(next);
    else back();
    const ids = await moveToTrash([{ volume, path }]);
    toast('Moved to trash', { label: 'Undo', run: () => void restore(ids) });
  };
  const buttons: [IconName, string, () => void][] = [
    ['share', 'Share', () => void share({ media: vfsUrl(volume, path), title: basename(path) })],
    ...(video || mimeOf(path) === 'image/gif'
      ? []
      : ([
          [
            'tune',
            'Edit',
            () => navigate(routeTo('/edit', { volume: volume === 'phone' ? '' : volume, path }))
          ]
        ] as [IconName, string, () => void][])),
    ...(volume === 'phone'
      ? ([['playlist_add', 'Add to', () => setAdding(true)]] as [IconName, string, () => void][])
      : []),
    ['delete', 'Delete', () => void remove()]
  ];

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={cn(
        M3,
        'dark @container absolute inset-0 z-20 overflow-hidden bg-black text-white outline-none'
      )}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') page(1);
        else if (event.key === 'ArrowLeft') page(-1);
        else if (event.key === 'Escape') back();
        else if (event.key === 'Delete') void remove();
      }}
    >
      {entry && !video && (
        <Zoomable
          key={path}
          label={entry.name}
          onPage={page}
          onUp={() => setDetails(true)}
          onDown={back}
          onTap={() => setBare((value) => !value)}
        >
          <Picture volume={volume} path={path} version={entry.mtime} />
        </Zoomable>
      )}
      {entry && video && (
        <div className='absolute inset-0 grid place-items-center pt-16 pb-24'>
          <Media
            key={path}
            item={{
              id: path,
              kind: 'video',
              url: vfsUrl(volume, path),
              alt: entry.name,
              provenance: 'player'
            }}
            controls
            eager
            className='max-h-full max-w-full object-contain'
          />
        </div>
      )}
      {entries !== undefined && !entry && (
        <div className='grid h-full place-items-center p-8 text-center text-white/75'>
          This photo is no longer on the phone.
        </div>
      )}
      <div
        className={cn(
          'pointer-events-none absolute inset-0 transition-opacity duration-150 *:pointer-events-auto',
          bare && 'opacity-0 *:pointer-events-none!'
        )}
      >
        <header className='absolute inset-x-0 top-0 flex h-16 items-center bg-linear-to-b from-black/60 to-transparent px-1'>
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
          <span className='flex-1' />
          {entry && volume === 'phone' && (
            <IconBtn
              icon={favourite ? 'star_fill' : 'star'}
              label={favourite ? 'Remove from favourites' : 'Add to favourites'}
              pressed={favourite}
              onClick={() => setFavourite([path], !favourite)}
            />
          )}
          {entry && (
            <More
              items={[
                { label: 'Details', onSelect: () => setDetails(true) },
                !video && { label: 'Set as profile picture', onSelect: () => void makeAvatar(volume, path) },
                {
                  label: 'Copy to',
                  onSelect: () => actions.start({ kind: 'copy', items: [{ volume, path }] })
                },
                {
                  label: 'Rename',
                  onSelect: () => actions.start({ kind: 'rename', item: { volume, path } })
                },
                {
                  label: 'Download to this device',
                  onSelect: () =>
                    void exportToDevice([{ volume, path }]).then(({ name }) =>
                      toast(`${name} handed to your browser’s downloads`)
                    )
                },
                {
                  label: 'Delete permanently',
                  onSelect: () => actions.start({ kind: 'delete', items: [{ volume, path }] })
                }
              ]}
            />
          )}
        </header>
        {at > 0 && (
          <IconBtn
            icon='chevron_left'
            label='Previous'
            onClick={() => page(-1)}
            className='absolute! top-1/2 left-3 hidden bg-black/45 @3xl:grid'
          />
        )}
        {at >= 0 && at < list.length - 1 && (
          <IconBtn
            icon='chevron_right'
            label='Next'
            onClick={() => page(1)}
            className='absolute! top-1/2 right-3 hidden bg-black/45 @3xl:grid'
          />
        )}
        {entry && (
          <footer className='absolute inset-x-0 bottom-0 flex justify-around bg-linear-to-t from-black/70 to-transparent px-2 pt-8 pb-4 @3xl:justify-center @3xl:gap-8'>
            {buttons.map(([icon, label, run]) => (
              <button
                key={label}
                type='button'
                onClick={run}
                className={cn(
                  'flex w-20 flex-col items-center gap-1.5 rounded-2xl py-2 text-xs font-medium',
                  TAP
                )}
              >
                <Icon name={icon} /> {label}
              </button>
            ))}
          </footer>
        )}
      </div>
      {entry && details && <Details volume={volume} entry={entry} onClose={() => setDetails(false)} />}
      {adding && <AddToAlbum paths={[path]} onClose={() => setAdding(false)} />}
      {actions.ui}
    </div>
  );
}

async function makeAvatar(volume: string, path: string): Promise<void> {
  const [{ player }, bitmap] = await Promise.all([
    import('@/world/player'),
    vfs
      .read(volume, path)
      .then((data) => createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeOf(path) })))
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 320;
  const side = Math.min(bitmap.width, bitmap.height);
  canvas
    .getContext('2d')
    ?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 320, 320);
  player.set((s) => {
    if (s.me) s.me.avatarUrl = canvas.toDataURL('image/jpeg', 0.86);
  });
  toast('Profile picture of this phone changed');
}

const exposure = (seconds: number): string =>
  seconds >= 0.4 ? `${Number(seconds.toFixed(1))} s` : `1/${Math.round(1 / seconds)} s`;

function Details({
  volume,
  entry,
  onClose
}: {
  volume: string;
  entry: VStat;
  onClose: () => void;
}): React.JSX.Element {
  const thumb = useThumb(volume, entry.path, entry.mtime);
  const [info, setInfo] = useState<PhotoInfo>({});
  useEffect(() => {
    let alive = true;
    void vfs.read(volume, entry.path).then((data) => alive && setInfo(readExif(data)));
    return () => void (alive = false);
  }, [volume, entry.path]);
  const place = photos.use((s) =>
    info.lat === undefined ? '' : (s.places[`${info.lat.toFixed(2)},${info.lon!.toFixed(2)}`] ?? '')
  );
  const lens = [
    info.fNumber && `f/${Number(info.fNumber.toFixed(1))}`,
    info.exposure && exposure(info.exposure),
    info.focalMm && `${Number(info.focalMm.toFixed(1))} mm`,
    info.iso && `ISO ${info.iso}`
  ].filter(Boolean);
  const here = useMemo(() => (info.lat === undefined ? null : { lat: info.lat, lon: info.lon! }), [info]);
  const row = 'flex items-center gap-5 px-6 py-3';
  return (
    <Sheet open onClose={onClose} label='Details'>
      <p className='px-6 pt-1 pb-3 text-lg'>{fullDate(info.takenAt ?? entry.mtime)}</p>
      {here && (
        <>
          <MapView
            center={here}
            zoom={13}
            markers={[{ ...here, id: 'here', look: 'pin' }]}
            className='mx-6 h-44 overflow-hidden rounded-2xl'
          />
          <p className={row}>
            <Icon name='location_on' className='text-(--sub)' />
            <span>
              {place && <span className='block'>{place}</span>}
              <span className='text-sm text-(--sub)'>
                {here.lat.toFixed(4)}, {here.lon.toFixed(4)}
              </span>
            </span>
          </p>
        </>
      )}
      <p className={row}>
        <Icon name='image' className='text-(--sub)' />
        <span className='min-w-0'>
          <span className='block break-words'>{entry.name}</span>
          <span className='block text-sm text-(--sub)'>
            {[
              thumb &&
                categoryOf(entry.path) === 'images' &&
                `${((thumb.width * thumb.height) / 1e6).toFixed(1)} MP`,
              thumb && `${thumb.width} × ${thumb.height}`,
              bytes(entry.size)
            ]
              .filter(Boolean)
              .join('   ')}
          </span>
        </span>
      </p>
      {(info.model || lens.length > 0) && (
        <p className={row}>
          <Icon name='photo_camera' className='text-(--sub)' />
          <span>
            <span className='block'>{[info.make, info.model].filter(Boolean).join(' ') || 'Camera'}</span>
            <span className='block text-sm text-(--sub)'>{lens.join('   ')}</span>
          </span>
        </p>
      )}
      <p className={row}>
        <Icon name='folder' className='text-(--sub)' />
        <span>
          <span className='block'>{volume === 'phone' ? folderName(entry.path) : volume}</span>
          <span className='block text-sm break-all text-(--sub)'>{entry.path}</span>
        </span>
      </p>
    </Sheet>
  );
}

export function ConfirmDelete({
  count,
  onClose,
  onDelete
}: {
  count: number;
  onClose: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  return (
    <Alert
      open
      onClose={onClose}
      title={count === 1 ? 'Delete this item for good?' : `Delete ${count} items for good?`}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look='danger' onClick={onDelete}>
            Delete
          </Btn>
        </>
      }
    >
      It cannot be restored afterwards.
    </Alert>
  );
}
