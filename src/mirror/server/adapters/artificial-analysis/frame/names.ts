/* Where the names of points stand: beside their own point, and out of each other's way. */

interface Place {
  x: number;
  y: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Field {
  width: number;
  height: number;
  /** The points, and how wide the name of each is. */
  points: (Place & { name: number })[];
  /** Lines from point to point, each from left to right. */
  lines: Place[][];
  /** Something else that no name may cover. */
  logo: Box;
}

export function makeNames() {
  const [DOT, LINE_HEIGHT] = [7, 11];

  /** The way from a place to the nearest edge of a box. */
  const wayTo = (box: Box, { x, y }: Place): [number, number] => [
    Math.max(box.left - x, Math.min(0, box.right - x)),
    Math.max(box.top - y, Math.min(0, box.bottom - y))
  ];
  const farFrom = (box: Box, place: Place): number => Math.hypot(...wayTo(box, place));
  const overlap = (a: Box, b: Box): number =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const wider = ({ left, top, right, bottom }: Box, by: number): Box => ({
    left: left - by,
    top: top - by,
    right: right + by,
    bottom: bottom + by
  });

  const isCrossed = (box: Box, line: Place[]): boolean =>
    line.some(({ x, y }, i) => {
      const next = line[i + 1];
      if (!next) return false;
      // The part of the line that is as far left and right as the box, and how high it runs there.
      const [from, to] = [Math.max(x, box.left), Math.min(next.x, box.right)];
      if (from > to) return false;
      const slope = (next.y - y) / (next.x - x || 1);
      const ends = [y + (from - x) * slope, y + (to - x) * slope];
      return Math.max(...ends) > box.top - 1 && Math.min(...ends) < box.bottom + 1;
    });

  /** One box for the name of each point. */
  const placeNames = ({ width, height, points, lines, logo }: Field): Box[] => {
    const dots = points.map(({ x, y }) => wider({ left: x, top: y, right: x, bottom: y }, DOT));

    interface Option {
      box: Box;
      cost: number;
    }
    /** Every place for a name in these distances from its point, the best first: near, and rather to its right. */
    const around = (at: number, distances: number[]): Option[] => {
      const point = points[at];
      const options = distances.flatMap((distance) =>
        Array.from({ length: 64 }, (_, turn): Option => {
          const angle = (turn / 32) * Math.PI;
          const [across, up] = [Math.cos(angle), Math.sin(angle)];
          // Which side of the name faces the point: 1 its start or its foot, 0 its middle, -1 its end or its head.
          const eighth = Math.round(turn / 8) % 8;
          const sideX = [1, 1, 0, -1, -1, -1, 0, 1][eighth];
          const sideY = [0, 1, 1, 1, 0, -1, -1, -1][eighth];
          const left = point.x + distance * across - (point.name * (1 - sideX)) / 2;
          const top = point.y - distance * up - (LINE_HEIGHT * (1 + sideY)) / 2;
          const box = { left, top, right: left + point.name, bottom: top + LINE_HEIGHT };
          // Beside another point than its own it would be read as the name of that one.
          const own = farFrom(box, point);
          const isOff = points.some((other, i) => i !== at && farFrom(box, other) < own + 2);
          return { box, cost: distance + 2 * (1 - across) + (isOff ? 24 : 0) };
        })
      );
      return options
        .filter(
          ({ box }) => box.left >= 2 && box.right <= width + 4 && box.top >= -4 && box.bottom <= height - 2
        )
        .sort((a, b) => a.cost - b.cost);
    };
    const isFree = ({ box }: Option, at: number): boolean =>
      !overlap(box, logo) &&
      !dots.some((dot, i) => i !== at && overlap(box, dot)) &&
      !lines.some((line) => isCrossed(box, line));

    const near = [8, 10, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64];
    const far = Array.from({ length: 21 }, (_, i) => 72 + 8 * i);
    const waiting = points.map((_, at) => {
      const options = around(at, near);
      return { at, options, free: options.filter((option) => isFree(option, at)) };
    });
    const names: Box[] = [];
    const isTaken = (box: Box): boolean => names.some((name) => name && overlap(box, wider(name, 1)) > 0);
    while (waiting.length) {
      // The one with the fewest places left chooses first. Those without any come last and go further away, or where
      // they hide the least.
      const open = waiting.filter(({ free }) => free.length);
      const next = (open.length ? open : waiting).reduce((a, b) => (b.free.length < a.free.length ? b : a));
      waiting.splice(waiting.indexOf(next), 1);
      const { at, options, free } = next;
      const hidden = ({ box, cost }: Option): number =>
        cost / 10 +
        [...names, ...dots, logo].reduce((sum, other) => sum + (other ? overlap(box, other) : 0), 0);
      const { box } =
        free[0] ??
        around(at, far).find((option) => isFree(option, at) && !isTaken(option.box)) ??
        options.reduce((a, b) => (hidden(b) < hidden(a) ? b : a));
      names[at] = box;
      for (const other of waiting)
        other.free = other.free.filter((option) => !overlap(option.box, wider(box, 1)));
    }
    return names;
  };

  return { wayTo, placeNames };
}
