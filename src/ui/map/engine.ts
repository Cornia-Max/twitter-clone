import * as maplibre from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { drawIcon } from './icons';

let ready = false;

/** MapLibre with its worker served from this origin. Only ever loaded in the browser, by a dynamic import. */
export function mapLibrary(): typeof maplibre {
  if (!ready) {
    maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
    maplibre.setWorkerCount(2);
    ready = true;
  }
  return maplibre;
}

export function supplyIcons(map: maplibre.Map): void {
  map.setMissingStyleImageResolver((id) => {
    if (map.hasImage(id)) return;
    const image = drawIcon(id);
    if (image) map.addImage(id, image, { pixelRatio: 2 });
  });
}
