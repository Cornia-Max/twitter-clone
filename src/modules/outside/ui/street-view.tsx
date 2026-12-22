import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { MessageCircle } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { MapView } from '@/ui/map';
import { iconInk } from '@/ui/map/icons';
import { getPlayer } from '@/world/player';
import { clothesFor } from '../street/figure';
import { hourAt } from '../engine/travel';
import { currentPlace, currentSpot, looks, outside } from '../engine/state';
import { skyFrom } from '../engine/weather';
import { walkedTo } from '../engine/walking';
import { FLOAT, iconOfClass, PlaceIcon } from './kit';
import { useSkyAt } from './use-sky';
import type { Map as LibreMap } from 'maplibre-gl';
import type { PointerEvent } from 'react';
import type { Clothes } from '../street/figure';
import type { Passer, Sign, Street } from '../street/world';
import type { Spot } from '../engine/geo';

const COATS = { casual: '#2f4a6b', smart: '#8a7f6d', suit: '#23262c' };

/** The player's own clothes: the same person every day, dressed as they chose. */
function ownClothes(): Clothes {
  const { outfit, presents } = looks.get();
  const base = clothesFor(`player:${getPlayer()?.createdAt ?? 0}`);
  return {
    ...base,
    coat: COATS[outfit],
    trousers: outfit === 'suit' ? '#1d2025' : outfit === 'smart' ? '#33363c' : base.trousers,
    shoes: outfit === 'casual' ? '#ecebe8' : '#1c1a19',
    bag: outfit === 'casual' ? '#d9823b' : undefined,
    long: presents === 'feminine' || (presents === 'neutral' && base.long),
    height: presents === 'feminine' ? 0.97 : 1.02
  };
}

function Stick({ onMove }: { onMove: (at: [number, number]) => void }): React.JSX.Element {
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const held = useRef(false);
  const follow = (event: PointerEvent<HTMLDivElement>): void => {
    if (!held.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 2 - 1;
    const y = 1 - ((event.clientY - box.top) / box.height) * 2;
    const length = Math.max(1, Math.hypot(x, y));
    const next: [number, number] = [x / length, y / length];
    setAt(next);
    onMove(next);
  };
  const release = (): void => {
    held.current = false;
    setAt([0, 0]);
    onMove([0, 0]);
  };
  return (
    <div
      role='application'
      aria-label='Walk. Push the stick where you want to go, or use the arrow keys.'
      className={cn(
        'pointer-events-auto relative size-[116px] touch-none rounded-full border-2 border-white/60 bg-black/20',
        FLOAT
      )}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current = true;
        follow(event);
      }}
      onPointerMove={follow}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <span
        className='pointer-events-none absolute top-1/2 left-1/2 size-12 rounded-full bg-white/90 shadow-md'
        style={{ transform: `translate(calc(-50% + ${at[0] * 34}px), calc(-50% + ${-at[1] * 34}px))` }}
      />
    </div>
  );
}

export interface StreetViewProps {
  wide: boolean;
  /** A panel stands at the left. */
  covered: boolean;
  /** Pixels at the bottom covered by a card. */
  bottom: number;
  goal: Spot | null;
  onGoal: (spot: Spot | null) => void;
  onNear: (sign: Sign | null) => void;
  onSign: (sign: Sign) => void;
  onPasser: (passer: Passer) => void;
  onMap: () => void;
  onProblem: (kind: 'webgl' | 'network') => void;
}

/** Walking through the real streets around the player. */
export function StreetView({
  wide,
  covered,
  bottom,
  goal,
  onGoal,
  onNear,
  onSign,
  onPasser,
  onMap,
  onProblem
}: StreetViewProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const street = useRef<Street | null>(null);
  const map = useRef<LibreMap | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [passers, setPassers] = useState<Passer[]>([]);
  const [loading, setLoading] = useState(true);
  const [moved, setMoved] = useState(false);
  const spot = outside.use((s) => s.spot) ?? currentSpot();
  const encounter = outside.use((s) => s.encounter);
  const style = looks.use();
  const now = useNow(MINUTE);
  const weather = useSkyAt(spot);
  const handlers = useRef({ onNear, onGoal, onProblem });
  useEffect(() => void (handlers.current = { onNear, onGoal, onProblem }));

  useEffect(() => {
    let gone = false;
    let made: Street | undefined;
    let shown = '';
    let near = '';
    const element = canvas.current;
    if (!element) return;
    void import('../street/world').then(({ Street: World }) => {
      if (gone) return;
      try {
        made = new World({
          canvas: element,
          start: currentSpot(),
          player: ownClothes(),
          countryCode: currentPlace().countryCode,
          onMove: (at, heading) => {
            setMoved(true);
            walkedTo(at, heading);
            if (map.current) made?.load(map.current);
          },
          onWalkEnd: () => handlers.current.onGoal(null),
          onFrame: (nextSigns, nextPassers) => {
            // Nearest first; a sign that would cover another waits until there is room.
            const pick: Sign[] = [];
            for (const sign of nextSigns)
              if (
                sign.visible &&
                pick.length < 7 &&
                !pick.some(({ x, y }) => Math.abs(x - sign.x) < 172 && Math.abs(y - sign.y) < 40)
              )
                pick.push(sign);
            const people = nextPassers.filter(({ visible, distance }) => visible && distance < 16);
            const key = [...pick, ...people].map(({ id }) => id).join();
            if (key !== shown) {
              shown = key;
              setSigns(pick);
              setPassers(people);
            }
            for (const { id, x, y } of [...pick, ...people]) {
              const label = labels.current.get(id);
              if (label) label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
            }
            const closest = nextSigns.find(({ distance }) => distance < 11);
            if ((closest?.id ?? '') !== near) {
              near = closest?.id ?? '';
              handlers.current.onNear(closest ?? null);
            }
          }
        });
        street.current = made;
        if (map.current) made.load(map.current);
      } catch (error) {
        console.warn('[outside] street view', error);
        handlers.current.onProblem('webgl');
      }
    });
    return () => {
      gone = true;
      const at = made?.spot();
      if (at && !outside.get().indoors && !outside.get().trip) walkedTo(at, at.heading);
      made?.dispose();
      street.current = null;
      map.current = null;
    };
  }, [style]);

  const sky = skyFrom(weather, now, spot);
  const light = JSON.stringify(sky);
  useEffect(() => street.current?.setSky(JSON.parse(light) as typeof sky), [light, loading]);

  useEffect(() => {
    const hour = hourAt(clock.now(), currentPlace().timezone);
    const busy = hour < 6 ? 1 : hour < 8 ? 4 : hour < 21 ? 8 : 4;
    // Strangers are only out when somebody can speak for them.
    street.current?.setCrowd(
      brainAvailable('live') ? (sky.rain || sky.snow ? Math.ceil(busy / 2) : busy) : 0
    );
  }, [now, loading, sky.rain, sky.snow]);

  useEffect(() => {
    if (goal) street.current?.walkTo(goal);
  }, [goal, loading]);

  const take = (libre: LibreMap): void => {
    map.current = libre;
    let fresh = true;
    const read = (): void => {
      const world = street.current;
      if (!world || !libre.getSource('openmaptiles') || !libre.areTilesLoaded()) return;
      // Tiles that came in after the first look belong to the same street.
      world.load(libre, fresh);
      fresh = !world.ready;
      if (world.ready) setLoading(false);
    };
    libre.on('idle', read);
    libre.on('sourcedata', (event) => {
      if (event.tile && event.sourceId === 'openmaptiles') fresh = true;
      if (event.isSourceLoaded) read();
    });
  };

  return (
    <div className='absolute inset-0 overflow-hidden bg-[#c9d6de] dark:bg-[#18212b]'>
      <canvas
        ref={canvas}
        className='absolute inset-0 size-full touch-none outline-none'
        aria-label='The street in front of you. Arrow keys or W A S D walk, Q and E turn, Shift runs.'
        role='img'
        tabIndex={0}
      />
      <div className='pointer-events-none absolute inset-0 overflow-hidden'>
        {signs.map((sign) => (
          <span
            key={sign.id}
            ref={(element) => {
              if (element) labels.current.set(sign.id, element);
              else labels.current.delete(sign.id);
            }}
            className='absolute top-0 left-0'
          >
            <button
              type='button'
              onClick={() => onSign(sign)}
              className='pointer-events-auto flex w-max max-w-44 -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-full bg-white/95 py-1 pr-2.5 pl-1 font-google text-[12px] leading-tight font-medium shadow-md outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b]'
              style={{ color: iconInk(iconOfClass(sign.className), false) }}
            >
              <PlaceIcon name={iconOfClass(sign.className)} size={20} />
              <span className='trim-lines text-left [--lines:2]'>{sign.name}</span>
            </button>
          </span>
        ))}
        {passers.map((passer) => (
          <span
            key={passer.id}
            ref={(element) => {
              if (element) labels.current.set(passer.id, element);
              else labels.current.delete(passer.id);
            }}
            className='absolute top-0 left-0'
          >
            <button
              type='button'
              aria-label='Speak to this passer-by'
              title='Speak to them'
              onClick={() => {
                street.current?.hold(passer.id);
                onPasser(passer);
              }}
              className='pointer-events-auto grid h-24 w-14 -translate-x-1/2 -translate-y-1/2 place-items-start justify-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-white'
            >
              <span className='grid size-6 place-items-center rounded-full bg-black/45 text-white'>
                <MessageCircle size={13} />
              </span>
            </button>
          </span>
        ))}
      </div>

      <div
        className={cn(
          'pointer-events-none absolute flex items-end justify-between',
          wide ? 'right-5 left-5' : 'inset-x-3'
        )}
        style={{ bottom: bottom + (wide ? 20 : 16) }}
      >
        <button
          type='button'
          aria-label='Show the map'
          onClick={onMap}
          className={cn(
            'pointer-events-auto relative size-[104px] overflow-hidden rounded-2xl border-2 border-white outline-none focus-visible:ring-3 focus-visible:ring-[#007b8b]',
            wide && covered && 'ml-[408px]',
            FLOAT
          )}
        >
          <MapView
            className='pointer-events-none absolute! top-1/2 left-1/2 size-[640px] -translate-1/2'
            center={spot}
            zoom={16}
            interactive={false}
            markers={[{ id: 'me', look: 'dot', ...spot }]}
            onReady={take}
            onProblem={(kind) => !street.current?.ready && handlers.current.onProblem(kind)}
            label='Small map of where you are'
            fallback={() => <span className='absolute inset-0 bg-neutral-300 dark:bg-neutral-700' />}
          />
        </button>
        <div className={cn(wide && 'hidden [@media(pointer:coarse)]:block')}>
          <Stick
            onMove={(at) => {
              if (street.current) {
                street.current.stick = at;
                street.current.wake(400);
              }
            }}
          />
        </div>
      </div>
      {!loading && !moved && !encounter && (
        <p
          className='pointer-events-none absolute left-1/2 w-max max-w-[88%] -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-center font-google text-[13px] text-white'
          style={{ bottom: bottom + 142 }}
        >
          {wide
            ? 'W A S D to walk, Shift to run, drag to look around, click to go there'
            : 'Tap where you want to go, or use the stick'}
        </p>
      )}
      <p
        className='pointer-events-none absolute right-1.5 font-google text-[9px] leading-3 text-white/90 [text-shadow:0_0_3px_rgba(0,0,0,.9)]'
        style={{ bottom: bottom + 2 }}
      >
        OpenFreeMap © OpenMapTiles Data from OpenStreetMap
      </p>
      {loading && (
        <p className='absolute inset-x-0 top-1/2 text-center font-google text-sm text-black/55 dark:text-white/60'>
          Stepping outside
        </p>
      )}
    </div>
  );
}
