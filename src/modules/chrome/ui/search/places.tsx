import cn from 'clsx';
import { tryService } from '@/kernel/services';
import { useMirror } from '@/mirror';
import { MapView } from '@/ui/map';
import { kindOfPlace } from '../../search/local';
import { Icon } from '../icon';
import { INK, LINE, SOFT } from './result-item';
import { BLOCK, More, Title } from './extras';
import type { Place } from '@/contracts/outside';

export const mapsUrl = (query: string): string =>
  `https://www.google.com/maps/search/${encodeURIComponent(query).replace(/%20/g, '+')}`;

function kilometres(a: Place, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return Math.hypot(x, (b.lat - a.lat) * rad) * 6371;
}

/** Real places around the player, on a map. Nothing at all when the map knows none. */
export function Places({
  what,
  onOpen
}: {
  what: string;
  onOpen: (url: string) => void;
}): React.JSX.Element | null {
  const wanted = kindOfPlace(what);
  const outside = tryService('outside');
  const { data } = useMirror(() => outside?.search(wanted) ?? null, [wanted]);
  const here = outside?.whereabouts().place;
  if (!here) return null;
  const places = (data ?? [])
    .filter((place) => place.kind !== 'street' && kilometres(place, here) < 40)
    .sort((a, b) => kilometres(a, here) - kilometres(b, here))
    .slice(0, 3);
  if (!places.length) return null;
  return (
    <section aria-label='Places' className={BLOCK}>
      <Title>Places</Title>
      <MapView
        className='h-44 overflow-hidden rounded-2xl'
        center={places[0]}
        fit={places.length > 1 ? places : null}
        zoom={14}
        interactive={false}
        padding={{ top: 40, right: 40, bottom: 40, left: 40 }}
        markers={places.map(({ id, lat, lon, name }) => ({ id, lat, lon, label: name }))}
        label={`Map of ${wanted}`}
        fallback={() => null}
      />
      <ul className='mt-2'>
        {places.map((place) => (
          <li key={place.id} className={cn('border-b last:border-0', LINE)}>
            <button
              onClick={() => onOpen(mapsUrl([place.name, place.address].filter(Boolean).join(', ')))}
              className='flex w-full items-center gap-3 py-3 text-left'
            >
              <span className='min-w-0 flex-1'>
                <span className={cn('block text-base leading-6', INK)}>{place.name}</span>
                <span className={cn('block text-sm', SOFT)}>
                  {[place.category, `${kilometres(place, here).toFixed(1)} km`].filter(Boolean).join(' · ')}
                </span>
                {place.address && <span className={cn('block text-sm', SOFT)}>{place.address}</span>}
              </span>
              <span className='grid size-10 shrink-0 place-items-center rounded-full bg-[#e8f0fe] text-[#174ea6] dark:bg-[#28354a] dark:text-[#a8c7fa]'>
                <Icon name='arrow_forward' size={20} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <More label='More places' onClick={() => onOpen(mapsUrl(wanted))} />
    </section>
  );
}
