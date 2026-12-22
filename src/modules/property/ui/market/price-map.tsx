import { useEffect, useRef, useState } from 'react';
import { MapView } from '@/ui/map';
import type { Map as LibreMap, Marker } from 'maplibre-gl';
import type { GeoPlace, Id } from '@/contracts/common';
import type { Listing } from '@/contracts/property';

export interface PriceMapProps {
  place: GeoPlace;
  listings: Listing[];
  /** Draws one marker into an empty button. Called again when it is chosen. */
  draw: (element: HTMLButtonElement, one: Listing, chosen: boolean) => void;
  chosen?: Id;
  onChoose: (id: Id) => void;
  anchor?: 'bottom' | 'center';
  className?: string;
}

/** The street map with the site's own markers. */
export function PriceMap({
  place,
  listings,
  draw,
  chosen,
  onChoose,
  anchor = 'bottom',
  className
}: PriceMapProps): React.JSX.Element {
  const [map, setMap] = useState<LibreMap>();
  const markers = useRef(new Map<Id, Marker>());
  const choose = useRef(onChoose);
  useEffect(() => void (choose.current = onChoose));

  useEffect(() => {
    if (!map) return;
    let live = true;
    void import('maplibre-gl').then(({ Marker: Pin }) => {
      if (!live) return;
      const kept = new Set(listings.map(({ id }) => id));
      for (const [id, marker] of markers.current)
        if (!kept.has(id)) {
          marker.remove();
          markers.current.delete(id);
        }
      for (const one of listings) {
        let marker = markers.current.get(one.id);
        if (!marker) {
          const element = document.createElement('button');
          element.type = 'button';
          element.setAttribute('aria-label', one.address);
          element.addEventListener('click', (event) => {
            event.stopPropagation();
            choose.current(one.id);
          });
          marker = new Pin({ element, anchor }).setLngLat([one.place.lon, one.place.lat]).addTo(map);
          markers.current.set(one.id, marker);
        }
        const element = marker.getElement() as HTMLButtonElement;
        draw(element, one, one.id === chosen);
        element.style.zIndex = one.id === chosen ? '3' : '1';
      }
    });
    return () => void (live = false);
  }, [map, listings, chosen, draw, anchor]);
  useEffect(() => {
    const all = markers.current;
    return () => {
      for (const marker of all.values()) marker.remove();
      all.clear();
    };
  }, [map]);

  const fit = listings.length > 1 ? listings.map(({ place: { lat, lon } }) => ({ lat, lon })) : null;
  return (
    <MapView
      center={listings[0]?.place ?? place}
      zoom={12}
      theme='light'
      fit={fit}
      padding={{ top: 50, right: 50, bottom: 50, left: 50 }}
      onReady={setMap}
      label={`Map of ${place.city}`}
      className={className}
    />
  );
}
