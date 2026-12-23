import type { Marker } from 'maplibre-gl';

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
const meets = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Names that would lie on top of another name or on a marker are left out, the first ones keep theirs. */
export function thinOut(markers: Iterable<Marker>): void {
  const elements = [...markers].map((marker) => marker.getElement());
  const taken: { of: HTMLElement; box: Box }[] = elements.flatMap((of) => {
    const icon = of.querySelector('svg')?.getBoundingClientRect();
    return icon ? [{ of, box: icon }] : [];
  });
  for (const element of elements) {
    const name = element.querySelector('span');
    if (!name) continue;
    const box = name.getBoundingClientRect();
    const free = !taken.some((other) => other.of !== element && meets(other.box, box));
    name.style.visibility = free ? '' : 'hidden';
    if (free) taken.push({ of: element, box });
  }
}
