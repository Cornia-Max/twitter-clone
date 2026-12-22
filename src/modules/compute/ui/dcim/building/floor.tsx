import { useId } from 'react';
import cn from 'clsx';
import type { FloorPlan, Project } from '@/contracts/property';

/** What has to be finished before a room looks finished. */
const WORK: Record<string, string[]> = {
  hall: ['fitout'],
  ups: ['electrical'],
  switch: ['electrical'],
  meet: ['fibre'],
  ops: ['security'],
  transformer: ['utility', 'electrical'],
  generators: ['power'],
  battery: ['electrical'],
  coolers: ['cooling'],
  modules: ['fitout']
};
const HUES: Record<string, string> = {
  hall: '#5794f2',
  modules: '#5794f2',
  ups: '#ff9830',
  switch: '#ff9830',
  battery: '#ff9830',
  transformer: '#fade2a',
  generators: '#b877d9',
  coolers: '#5cc8d7',
  meet: '#73bf69',
  ops: '#9fa0ab'
};

export type Fill = (room: string) => { share: number; note: string } | undefined;
/** Rooms as far as the building site has come. */
export const byProgress =
  ({ tasks, stage }: Project, at: number): Fill =>
  (room) => {
    const mine = tasks.filter(({ id }) => WORK[room]?.includes(id));
    if (stage === 'done' || stage === 'defects') return { share: 1, note: '' };
    if (!mine.length) return { share: tasks.length ? 1 : 0, note: '' };
    const share =
      mine.reduce(
        (sum, t) =>
          sum +
          (t.doneAt
            ? 1
            : t.startedAt
              ? Math.min(0.97, Math.max(0, (at - t.startAt) / Math.max(1, t.endAt - t.startAt)))
              : 0),
        0
      ) / mine.length;
    return { share, note: `${Math.round(share * 100)}%` };
  };

/** The hall and its yard to scale. With `fill`, rooms that are not built yet stay dashed. */
export function Floor({
  plan,
  fill,
  className
}: {
  plan: FloorPlan;
  fill?: Fill;
  className?: string;
}): React.JSX.Element {
  const { building: b } = plan;
  // Large buildings are cut where nothing is planned.
  const wide = Math.min(plan.wide, Math.max(...plan.rooms.map((r) => r.x + r.wide)) * 1.12);
  const deep = Math.min(plan.deep, Math.max(...plan.rooms.map((r) => r.y + r.deep)) * 1.08);
  const cut = wide < plan.wide * 0.98 || deep < plan.deep * 0.98;
  const pad = Math.max(wide, deep) * 0.03;
  const text = Math.max(wide, deep) / 48;
  const bar = [2, 5, 10, 20, 50].findLast((m) => m <= wide * 0.3) ?? 2;
  const clip = useId();
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${wide + pad * 2} ${deep + pad * 2 + text * 3}`}
      className={cn('block w-full bg-[#111217]', className)}
      role='img'
      aria-label={`Floor plan, ${plan.wide.toFixed(0)} by ${plan.deep.toFixed(0)} metres`}
    >
      <clipPath id={clip}>
        <rect x={-pad} y={-pad} width={wide + pad} height={deep + pad} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect
          x={0}
          y={0}
          width={plan.wide}
          height={plan.deep}
          fill='#15171c'
          stroke='#34363d'
          strokeWidth={text / 14}
          strokeDasharray={`${text / 2} ${text / 3}`}
        />
        <rect
          x={b.x}
          y={b.y}
          width={b.wide}
          height={b.deep}
          fill='#1b1e24'
          stroke='#9fa0ab'
          strokeWidth={text / 5}
        />
      </g>
      {plan.rooms.map((room) => {
        const state = fill?.(room.id);
        const built = !state || state.share >= 1;
        const colour = HUES[room.id] ?? '#9fa0ab';
        const share = state?.share ?? 1;
        const label = room.outside ? room.y + room.deep + text * 1.1 : room.y + room.deep - text * 0.7;
        const narrow = room.wide < room.label.length * text * 0.55;
        return (
          <g key={room.id}>
            <title>{`${room.label}, ${room.wide.toFixed(1)} × ${room.deep.toFixed(1)} m${state?.note ? `, ${state.note}` : ''}`}</title>
            {!room.outside && (
              <rect
                x={room.x}
                y={room.y}
                width={room.wide}
                height={room.deep}
                fill={colour}
                fillOpacity={0.05 + 0.09 * share}
                stroke={colour}
                strokeOpacity={built ? 0.8 : 0.45}
                strokeWidth={text / 10}
                strokeDasharray={built ? undefined : `${text / 2} ${text / 3}`}
              />
            )}
            {room.items?.map((item, i) => {
              const there = i < Math.round((room.items?.length ?? 0) * share);
              return (
                <rect
                  key={i}
                  x={item.x}
                  y={item.y}
                  width={item.wide}
                  height={item.deep}
                  rx={text / 20}
                  fill={there ? colour : 'none'}
                  fillOpacity={0.55}
                  stroke={colour}
                  strokeOpacity={there ? 0.9 : 0.35}
                  strokeWidth={Math.min(text / 14, item.wide / 8)}
                />
              );
            })}
            <text
              x={room.outside ? room.x : room.x + room.wide / 2}
              y={
                room.outside
                  ? label
                  : room.items
                    ? room.y + room.deep - text * 0.5
                    : room.y + room.deep / 2 + text * 0.35
              }
              textAnchor={room.outside ? 'start' : 'middle'}
              fontSize={narrow && !room.outside ? text * 0.72 : text}
              fill='#ccccdc'
              transform={
                narrow && !room.outside && room.deep > room.wide
                  ? `rotate(-90 ${room.x + room.wide / 2} ${room.y + room.deep / 2})`
                  : undefined
              }
            >
              {room.label}
              {room.items && room.items.length > 1 ? ` ×${room.items.length}` : ''}
              {state?.note &&
                (!room.outside && !room.items && room.deep > text * 2.4 && room.deep <= room.wide * 1.6 ? (
                  <tspan x={room.x + room.wide / 2} dy={text * 0.95}>
                    {state.note}
                  </tspan>
                ) : (
                  ` ${state.note}`
                ))}
            </text>
          </g>
        );
      })}
      <g
        transform={`translate(0 ${deep + text * 2.4})`}
        stroke='#9fa0ab'
        strokeWidth={text / 10}
        fill='#9fa0ab'
        fontSize={text}
      >
        <path d={`M0 0H${bar}M0 ${-text / 3}V${text / 3}M${bar} ${-text / 3}V${text / 3}`} />
        <text x={bar + text * 0.6} y={text * 0.35} stroke='none'>
          {bar} m
        </text>
        <text x={wide} y={text * 0.35} stroke='none' textAnchor='end'>
          {cut ? 'Part of the building, ' : 'Building, '}
          {b.wide.toFixed(0)} × {b.deep.toFixed(0)} m
        </text>
      </g>
    </svg>
  );
}
