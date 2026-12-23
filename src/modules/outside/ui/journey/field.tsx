import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Building2, MapPin, Search } from 'lucide-react';
import { mirror } from '@/mirror';
import { Spinner } from '@/ui/spinner';
import { officeNamed } from '../../engine/journey/hosts';
import { FOCUS, LINE, SOFT } from '../kit';
import type { GeoPlace } from '@/contracts/common';
import type { Place } from '@/contracts/outside';

export const townPlace = (town: GeoPlace): Place => ({
  ...town,
  id: `town:${town.lat.toFixed(2)},${town.lon.toFixed(2)}`,
  name: town.city || town.region || town.country,
  kind: 'street',
  category: 'City or area'
});

export const INPUT = cn(
  'h-12 w-full min-w-0 rounded-2xl border bg-transparent px-4 text-[16px] dark:[color-scheme:dark]',
  LINE,
  FOCUS,
  'placeholder:text-[#5e6166] dark:placeholder:text-[#a6adb6]'
);

/** A town, or somebody's office: "London", "Austin", "Hugging Face". */
export function TownField({
  label,
  placeholder,
  autoFocus,
  offices = true,
  onPick
}: {
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  offices?: boolean;
  onPick: (place: Place) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ for: string; places: Place[] } | null>(null);
  const wanted = text.trim();
  useEffect(() => {
    if (wanted.length < 2) return;
    let gone = false;
    const timer = setTimeout(() => {
      // The towns are there at once; which house on the map belongs to a company takes longer.
      const towns = mirror
        .searchPlace(wanted)
        .catch(() => [])
        .then((list) => list.slice(0, 6).map(townPlace));
      void towns.then((places) => gone || setFound({ for: wanted, places }));
      if (offices)
        void Promise.all([towns, officeNamed(wanted).catch(() => null)]).then(
          ([places, office]) => gone || !office || setFound({ for: wanted, places: [office, ...places] })
        );
    }, 350);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [wanted, offices]);
  const ready = found?.for === wanted;
  return (
    <div>
      <div className='relative'>
        <Search size={19} className={cn('absolute top-3.5 left-4', SOFT)} aria-hidden />
        <input
          value={text}
          autoFocus={autoFocus}
          aria-label={label}
          placeholder={placeholder}
          autoComplete='off'
          enterKeyHint='search'
          className={cn(INPUT, 'pl-12')}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && ready && found.places[0]) onPick(found.places[0]);
          }}
        />
        {wanted.length > 1 && !ready && <Spinner className='absolute top-3.5 right-4 size-5' />}
      </div>
      {wanted.length > 1 && ready && (
        <ul className={cn('mt-2 overflow-hidden rounded-2xl border', LINE)}>
          {found.places.map((place) => (
            <li key={place.id}>
              <button
                type='button'
                className={cn(
                  'flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-black/4 dark:hover:bg-white/5',
                  FOCUS,
                  'focus-visible:ring-inset'
                )}
                onClick={() => onPick(place)}
              >
                {place.kind === 'office' ? <Building2 size={19} /> : <MapPin size={19} />}
                <span className='min-w-0'>
                  <span className='block truncate text-[15px]'>{place.name}</span>
                  <span className={cn('block truncate text-[13px]', SOFT)}>
                    {place.kind === 'office'
                      ? [place.category, place.city].filter(Boolean).join(', ')
                      : [...new Set([place.region, place.country])]
                          .filter((one) => one && one !== place.name)
                          .join(', ')}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!found.places.length && (
            <li className={cn('px-4 py-3 text-[14px]', SOFT)}>
              No town or company of that name. Check the spelling or your connection.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
