import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { rng } from '@/kernel/rng';
import { roomOf } from '@/modules/outside/stage/rooms';
import { BENCH } from '@/os/dev';
import type { PlaceKind } from '@/contracts/outside';
import type { Figure, Gesture, Look, Rack, StageTarget } from '@/modules/outside/stage/types';

const Stage = dynamic(() => import('@/modules/outside/stage/stage'), { ssr: false });

/** People side by side in front of a camera: /bench/stage?lineup=8&seed=1&outfit=suit&zoom=2&y=1.4&turn=30&pose=write */
function Lineup({ q }: { q: URLSearchParams }): React.JSX.Element {
  const box = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    let stop = (): void => undefined;
    let gone = false;
    void import('@/modules/outside/stage/people/studio').then(({ photograph }) => {
      if (gone || !box.current) return;
      const n = (key: string, fallback: number): number => Number(q.get(key) ?? fallback);
      stop = photograph(box.current, {
        count: n('lineup', 8),
        seed: q.get('seed') ?? '1',
        outfit: (q.get('outfit') ?? undefined) as Look['outfit'] | undefined,
        presents: (q.get('presents') ?? undefined) as Look['presents'] | undefined,
        gesture: (q.get('gesture') ?? 'none') as Gesture,
        speaking: q.has('speaking'),
        seat: n('seat', 0),
        top: n('top', 0),
        zoom: n('zoom', 1),
        y: n('y', 0.95),
        turn: n('turn', 0),
        after: n('after', 1.2),
        walk: n('walk', 0)
      });
      setDone(true);
    });
    return () => {
      gone = true;
      stop();
    };
  }, [q]);
  return (
    <div data-bench>
      <canvas
        ref={box}
        aria-busy={!done}
        width={Number(q.get('w') ?? 1200)}
        height={Number(q.get('h') ?? 600)}
      />
    </div>
  );
}

const KINDS: PlaceKind[] = [
  'home',
  'office',
  'datacenter',
  'bank',
  'court',
  'notary',
  'government',
  'cafe',
  'restaurant',
  'venue',
  'shop',
  'airport',
  'hotel',
  'street',
  'other'
];
const GESTURES: Gesture[] = [
  'none',
  'nod',
  'shake_head',
  'point',
  'shrug',
  'wave',
  'lean_in',
  'look_away',
  'hand_over',
  'write',
  'laugh'
];
const STATES: Rack['status'][] = ['ok', 'ok', 'ok', 'warning', 'ok', 'fault', 'off'];
const NAMES = [
  'Mara',
  'Tobias',
  'Ines',
  'Kwame',
  'Lena',
  'Rafael',
  'Yuki',
  'Omar',
  'Greta',
  'Dev',
  'Nadia',
  'Piet'
];

const outfitFor = (kind: PlaceKind, role: string | undefined, r: ReturnType<typeof rng>): Look['outfit'] => {
  if (role === 'judge') return 'robe';
  if (role === 'barista' || role === 'waiter' || role === 'bartender') return 'apron';
  if (role === 'technician' || role === 'engineer') return r.pick(['hi_vis', 'casual']);
  if (role && /clerk|officer|agent|guard|receptionist/.test(role)) return r.pick(['uniform', 'suit']);
  if (kind === 'court' || kind === 'bank' || kind === 'notary') return r.pick(['suit', 'smart']);
  return r.pick(['casual', 'smart', 'casual', 'suit']);
};

/**
 * The room on its own, to look at it and to try everything:
 * /bench/stage?kind=cafe&seed=1&people=4&racks=6&alt=35&az=200&clouds=0.2&w=900&h=600&quality=full&bare=1
 */
export default function Page(): React.JSX.Element | null {
  const search = useSyncExternalStore(
    () => () => undefined,
    () => location.search,
    () => null
  );
  const q = useMemo(() => (search === null ? null : new URLSearchParams(search)), [search]);
  if (!BENCH || !q) return null;
  return q.has('lineup') ? <Lineup q={q} /> : <Bench q={q} />;
}

function Bench({ q }: { q: URLSearchParams }): React.JSX.Element {
  const n = (key: string, fallback: number): number => Number(q.get(key) ?? fallback);
  const [kind, setKind] = useState((q.get('kind') ?? 'cafe') as PlaceKind);
  const [seed, setSeed] = useState(q.get('seed') ?? '1');
  const [altitude, setAltitude] = useState(n('alt', 35));
  const [azimuth, setAzimuth] = useState(n('az', 200));
  const [speaker, setSpeaker] = useState(q.get('speaker') ?? '');
  const [gesture, setGesture] = useState((q.get('gesture') ?? 'none') as Gesture);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [log, setLog] = useState<string[]>([]);
  const count = n('people', 3);
  const { spots, description } = useMemo(() => roomOf(kind, seed), [kind, seed]);
  const people = useMemo<Figure[]>(() => {
    const r = rng(`bench:${kind}:${seed}`);
    const free = spots.filter((s) => s.kind === 'counter' || s.kind === 'seat' || s.kind === 'stand');
    const staff = free.filter(
      (s) => s.kind === 'counter' || ['judge', 'clerk', 'barista', 'host'].includes(s.role ?? '')
    );
    const order = [
      ...staff.slice(0, 2),
      ...r.sample(
        free.filter((s) => !staff.slice(0, 2).includes(s)),
        20
      )
    ];
    return order.slice(0, count).map((spot, i) => ({
      id: `p${i}`,
      name: NAMES[(i + r.int(0, 11)) % NAMES.length],
      spotId: spot.id,
      look: {
        seed: `${kind}-${seed}-${i}`,
        outfit: outfitFor(kind, spot.role, r),
        presents: r.pick(['feminine', 'masculine', 'feminine', 'masculine', 'neutral']),
        age: r.pick(['young', 'middle', 'middle', 'older'])
      }
    }));
  }, [spots, kind, seed, count]);
  const racks = useMemo<Rack[] | undefined>(() => {
    const many = Number(q.get('racks') ?? 0);
    return many
      ? Array.from({ length: many }, (_, i) => ({
          id: `r${i}`,
          label: `Rack ${i + 1}`,
          status: STATES[i % STATES.length]
        }))
      : undefined;
  }, [q]);
  const note = (word: string, target: StageTarget): void =>
    setLog((old) => [`${word} ${target.kind} ${target.id}`, ...old].slice(0, 6));
  const button = 'rounded border border-black/20 bg-white px-2 py-1 text-xs text-black';
  return (
    <div>
      <div data-bench style={{ width: n('w', 412), height: n('h', 560) }}>
        <Stage
          className='h-full w-full'
          kind={kind}
          seed={seed}
          people={people.map((p) => ({
            ...p,
            spotId: moves[p.id] ?? p.spotId,
            speaking: speaker === p.id,
            gesture: speaker === p.id || !speaker ? gesture : 'none'
          }))}
          player={{ seed: q.get('me') ?? 'me', outfit: 'casual', presents: 'neutral', age: 'young' }}
          startSpotId={q.get('start') ?? undefined}
          daylight={{ azimuth, altitude, clouds: n('clouds', 0.2) }}
          racks={racks}
          active={q.get('active')?.split(',')}
          quality={q.get('quality') === 'full' ? 'full' : 'auto'}
          onSelect={(target) => note('select', target)}
          onArrive={(target) => note('arrive', target)}
        />
      </div>
      {!q.has('bare') && (
        <div className='flex max-w-3xl flex-wrap gap-2 bg-white p-3 text-sm text-black'>
          <p className='w-full'>{description}</p>
          <select
            aria-label='Kind'
            className={button}
            value={kind}
            onChange={(e) => setKind(e.target.value as PlaceKind)}
          >
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button type='button' className={button} onClick={() => setSeed((s) => String(Number(s) + 1))}>
            Next seed ({seed})
          </button>
          <button type='button' className={button} onClick={() => setAltitude((a) => (a > 0 ? -20 : 35))}>
            {altitude > 0 ? 'Night' : 'Day'}
          </button>
          <button type='button' className={button} onClick={() => setAzimuth((a) => (a + 45) % 360)}>
            Sun {azimuth}
          </button>
          {people.map((p) => (
            <button
              key={p.id}
              type='button'
              aria-pressed={speaker === p.id}
              className={button}
              onClick={() => setSpeaker((s) => (s === p.id ? '' : p.id))}
            >
              {p.name} {speaker === p.id ? 'stops' : 'speaks'}
            </button>
          ))}
          {people.map((p) => (
            <button
              key={p.id}
              type='button'
              className={button}
              onClick={() =>
                setMoves((m) => ({
                  ...m,
                  [p.id]:
                    spots[(spots.findIndex((s) => s.id === (m[p.id] ?? p.spotId)) + 1) % spots.length].id
                }))
              }
            >
              {p.name} moves
            </button>
          ))}
          <select
            aria-label='Gesture'
            className={button}
            value={gesture}
            onChange={(e) => setGesture(e.target.value as Gesture)}
          >
            {GESTURES.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <ol data-bench-log className='w-full font-mono text-xs'>
            {log.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
