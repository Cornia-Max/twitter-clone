import cn from 'clsx';
import { SECOND } from '@/kernel/clock';
import { useTelemetry } from '../../engine';
import { gpuLabel, isUp } from '../shared/labels';
import { Empty, FOCUS, Meter, Panel, statusColour } from './kit';
import { kw, racksOf } from './logic';
import type { OwnedNode, Site } from '@/contracts/compute';
import type { Rack } from './logic';

/** Pixels per rack unit. */
const U = 13;

function Unit({
  node,
  height,
  onOpen
}: {
  node: OwnedNode;
  height: number;
  onOpen: () => void;
}): React.JSX.Element {
  const t = useTelemetry(node.id, 5 * SECOND);
  const live = t?.gpus.filter((g) => !g.dead) ?? [];
  const mean = live.length ? live.reduce((sum, g) => sum + g.utilization, 0) / live.length : 0;
  const colour = statusColour(node.status);
  return (
    <button
      type='button'
      onClick={onOpen}
      title={`${node.name}, U${node.unit} to U${node.unit + node.units - 1}`}
      className={cn(
        'absolute inset-x-0 flex items-center gap-2 overflow-hidden border border-[#454954] bg-[#2b2f37] pr-2 pl-0 text-left text-[10px] hover:bg-[#363b45]',
        FOCUS
      )}
      style={{ top: (height - node.unit - node.units + 1) * U + 1, height: node.units * U - 2 }}
    >
      <span className='h-full w-1 shrink-0' style={{ background: colour }} aria-hidden />
      <span className='min-w-0 flex-1 leading-[11px]'>
        <span className='block truncate font-medium text-white'>{node.name}</span>
        {node.units > 1 && <span className='block truncate text-[#b4b5c0]'>{gpuLabel(node)}</span>}
        {node.units > 3 && (
          <span className='block truncate text-[#8e8f9a] tabular-nums'>
            {isUp(node.status)
              ? `${Math.round(mean)}% GPU, ${kw((t?.gpus.reduce((sum, g) => sum + g.powerWatts, 0) ?? 0) / 1000)}`
              : (node.statusReason ?? 'Off')}
          </span>
        )}
      </span>
      {/* The front grille, one slot per GPU: lit while the card works. */}
      <span className='flex shrink-0 gap-0.5' aria-hidden>
        {t?.gpus.map((g) => (
          <span
            key={g.index}
            className='w-1 rounded-[1px]'
            style={{
              height: Math.min(26, node.units * U - 10),
              background: g.dead ? '#f2495c' : g.utilization > 5 ? '#73bf69' : '#4a4f5a'
            }}
          />
        ))}
      </span>
    </button>
  );
}

function Elevation({
  rack,
  rackKw,
  go
}: {
  rack: Rack;
  rackKw: number;
  go: (to: string) => void;
}): React.JSX.Element {
  const share = rack.ratedWatts / (rackKw * 1000);
  return (
    <figure className='w-[232px] shrink-0'>
      <figcaption className='mb-1.5 text-xs'>
        <span className='flex justify-between'>
          <b className='font-medium text-white'>Rack {rack.number}</b>
          <span className='text-[#9fa0ab] tabular-nums'>
            {rack.height - rack.usedUnits}U free, {(rack.ratedWatts / 1000).toFixed(1)} / {kw(rackKw)}
          </span>
        </span>
        <span className='mt-1 block'>
          <Meter share={share} label={`Rated power of rack ${rack.number}`} />
        </span>
      </figcaption>
      <div className='flex rounded-[2px] border border-[#3b404b] bg-[#0d0e11] py-1'>
        <ol className='w-6 text-center text-[8px] text-[#6e7079]' aria-hidden>
          {Array.from({ length: rack.height }, (_, i) => (
            <li key={i} style={{ height: U, lineHeight: `${U}px` }}>
              {rack.height - i}
            </li>
          ))}
        </ol>
        <div
          className='relative flex-1 border-x border-[#3b404b]'
          style={{
            height: rack.height * U,
            backgroundImage: `repeating-linear-gradient(to bottom, #1c1f25 0 1px, transparent 1px ${U}px)`
          }}
        >
          {rack.nodes.map((n) => (
            <Unit key={n.id} node={n} height={rack.height} onOpen={() => go(`/machine/${n.id}`)} />
          ))}
        </div>
        <span className='w-3' aria-hidden />
      </div>
    </figure>
  );
}

/** Front view of every rack, with servers at the units they are mounted in. */
export function Racks({
  site,
  nodes,
  go
}: {
  site: Site;
  nodes: OwnedNode[];
  go: (to: string) => void;
}): React.JSX.Element {
  const racks = racksOf(site, nodes);
  // A hall has a hundred racks; the empty ones only say where there is room.
  const shown = racks.filter((r) => r.nodes.length || r.number <= 5);
  const hidden = racks.length - shown.length;
  return (
    <Panel title={`Racks (${site.racks})`}>
      {site.status === 'building' ? (
        <Empty>The racks are not delivered yet.</Empty>
      ) : (
        <>
          <div className='thin-scrollbar flex gap-4 overflow-x-auto pb-2'>
            {shown.map((r) => (
              <Elevation key={r.number} rack={r} rackKw={site.rackKw} go={go} />
            ))}
          </div>
          {hidden > 0 && <p className='text-xs text-[#8e8f9a]'>{hidden} more racks are empty.</p>}
        </>
      )}
    </Panel>
  );
}
