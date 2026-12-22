import { useState } from 'react';
import cn from 'clsx';
import { regionById } from '../../engine';
import { LAND } from './land';
import { Button, SEVERITY } from './kit';
import { isActive } from '../shared/incidents';
import { concerns, frameOf, project, worst } from './logic';
import type { Hazard, Site } from '@/contracts/compute';

const ASPECT = 2.35;
const LINES = [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150];

/** Sites and the trouble around them. Weather comes from the live feeds the hazard watch reads. */
export function SiteMap({
  sites,
  hazards,
  now,
  onOpen,
  className
}: {
  sites: Site[];
  hazards: Hazard[];
  now: number;
  onOpen: (site: Site) => void;
  className?: string;
}): React.JSX.Element {
  const places = sites.flatMap((site) => {
    const region = regionById(site.regionId);
    return region ? [{ site, region, ...project(region.lat, region.lon) }] : [];
  });
  const [world, setWorld] = useState(false);
  const view = frameOf(world ? [] : places, ASPECT);
  const unit = view[2] / 1000;
  // Hazards without a site of their own are drawn where their region is.
  const zones = [...new Set(hazards.filter((h) => isActive(h, now)).map((h) => h.regionId))].flatMap((id) => {
    const region = regionById(id ?? '');
    const severity = worst(hazards.filter((h) => h.regionId === id && isActive(h, now)));
    return region && severity ? [{ region, severity, ...project(region.lat, region.lon) }] : [];
  });
  return (
    <div className={cn('relative overflow-hidden bg-[#111217]', className)}>
      <svg
        viewBox={view.join(' ')}
        className='block aspect-[2.35] w-full'
        preserveAspectRatio='xMidYMid slice'
        role='img'
        aria-label={`Map with ${places.length} sites and ${zones.length} regions with active hazards`}
      >
        <g stroke='#1e2127' strokeWidth={unit}>
          {LINES.map((lon) => (
            <line key={lon} x1={project(0, lon).x} x2={project(0, lon).x} y1={0} y2={500} />
          ))}
          {[-60, -30, 0, 30, 60].map((lat) => (
            <line key={lat} x1={0} x2={1000} y1={project(lat, 0).y} y2={project(lat, 0).y} />
          ))}
        </g>
        <path d={LAND} fill='#2a2e36' stroke='#3b404b' strokeWidth={0.7 * unit} />
        {zones.map((z) => (
          <circle
            key={z.region.id}
            cx={z.x}
            cy={z.y}
            r={26 * unit}
            fill={SEVERITY[z.severity].colour}
            fillOpacity={0.18}
            stroke={SEVERITY[z.severity].colour}
            strokeWidth={1.2 * unit}
            strokeDasharray={`${4 * unit} ${3 * unit}`}
          >
            <title>{`${z.region.city}: ${SEVERITY[z.severity].label.toLowerCase()} hazard`}</title>
          </circle>
        ))}
      </svg>
      {places.map(({ site, x, y }, i) => {
        const left = ((x - view[0]) / view[2]) * 100;
        const top = ((y - view[1]) / view[3]) * 100;
        const twins = places.slice(0, i).filter((p) => p.x === x && p.y === y).length;
        // Two labels side by side would cover each other, so the second one goes to the left of its marker.
        const crowded = places
          .slice(0, i)
          .some((p) => Math.abs(p.x - x) < view[2] * 0.2 && Math.abs(p.y - y) < view[3] * 0.09);
        const flip = left > 70 || crowded;
        const severity = worst(hazards.filter((h) => concerns(h, site) && isActive(h, now)));
        const colour =
          site.status === 'building'
            ? '#5794f2'
            : site.status === 'suspended' || site.status === 'past_due'
              ? '#f2495c'
              : severity
                ? SEVERITY[severity].colour
                : '#73bf69';
        return (
          <button
            key={site.id}
            type='button'
            onClick={() => onOpen(site)}
            className={cn(
              'absolute flex -translate-y-1/2 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-white outline-none hover:underline focus-visible:underline',
              flip && '-translate-x-full flex-row-reverse'
            )}
            style={{
              left: `calc(${left}% + ${flip ? 6 : -6}px)`,
              top: `calc(${top}% + ${twins * 18}px)`
            }}
          >
            <span
              className='size-3 shrink-0 rounded-full border-2 border-[#111217]'
              style={{ background: colour, boxShadow: `0 0 0 1.5px ${colour}` }}
            />
            <span className='rounded-[2px] bg-[#111217]/75 px-1 py-0.5'>{site.name}</span>
          </button>
        );
      })}
      {places.length > 0 && (
        <Button small className='absolute top-2 right-2' onClick={() => setWorld(!world)}>
          {world ? 'Zoom to sites' : 'World'}
        </Button>
      )}
    </div>
  );
}
