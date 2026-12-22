/* Axes with numbers on them, laid out like the site lays them out. */

export interface Axis {
  /** The larger number on an axis that runs backwards. */
  from: number;
  to: number;
  ticks: number[];
}
export interface AxisKind {
  log?: boolean;
  /** Around all the numbers, instead of with the middle one in the middle. */
  fit?: boolean;
  /** Runs from the highest number to the lowest. */
  reverse?: boolean;
  /** Where it starts and ends as long as all the numbers are in between. */
  ends?: [number, number];
}

/** The page's script lays axes out again when other models are chosen: it is sent this function as its own text. */
export function makeAxes() {
  const tidy = (value: number): number => Number(value.toPrecision(10));

  /** 1, 2 or 5 times a power of ten, so that about `count` of them fit between the ends. */
  const stepFor = (from: number, to: number, count: number): number => {
    const rough = (to - from) / count;
    const unit = 10 ** Math.floor(Math.log10(rough));
    const share = rough / unit;
    return unit * (share >= Math.sqrt(50) ? 10 : share >= Math.sqrt(10) ? 5 : share >= Math.SQRT2 ? 2 : 1);
  };

  /** All of `digits` times a power of ten between the ends. */
  const powers = (from: number, to: number, digits: number[]): number[] => {
    const ticks: number[] = [];
    for (let power = Math.floor(Math.log10(from)); power <= Math.log10(to); power++)
      for (const digit of digits) {
        const tick = tidy(digit * 10 ** power);
        if (tick >= from * (1 - 1e-6) && tick <= to * (1 + 1e-6)) ticks.push(tick);
      }
    return ticks;
  };

  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };

  /** The end of an axis that starts at zero and has four steps. */
  const axisEnd = (highest: number): number => {
    if (!(highest > 0)) return 1;
    const step = highest / 4;
    const digits = Math.floor(Math.log10(step)) + 1;
    const unit = 10 ** digits;
    const grain = digits === 1 ? 0.1 : 0.05;
    return 4 * tidy(Math.ceil(tidy(step / unit / grain)) * grain * unit);
  };

  const axisFor = (values: number[], { log, fit, reverse, ends }: AxisKind = {}): Axis => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const middle = median(values);
    let [from, to, ticks]: [number, number, number[]] = [0, axisEnd(high), []];
    if (log && fit) {
      const round = [1, 2, 5, 10];
      const around = (value: number, up: boolean): number => {
        const unit = 10 ** Math.floor(Math.log10(value));
        const share = value / unit;
        return tidy(unit * (up ? round.find((r) => r >= share)! : round.findLast((r) => r <= share)!));
      };
      [from, to] = [around(low / 1.1, false), around(high * 1.1, true)];
      ticks = powers(from, to, [1, 2, 5]);
    } else if (log) {
      const reach = 1.1 * Math.max(middle / low, high / middle, 1.15);
      [from, to] = [middle / reach, middle * reach];
      ticks = powers(from, to, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    } else if (ends && low >= ends[0] && high <= ends[1]) {
      [from, to] = ends;
      ticks = [0, 1, 2, 3, 4, 5].map((i) => from + ((to - from) / 5) * i);
    } else if (fit) ticks = [0, 1, 2, 3, 4].map((i) => tidy((to / 4) * i));
    else {
      // A tenth of room beyond the model that is farthest from the middle one.
      const reach = 1.1 * Math.max(middle - low, high - middle) || Math.max(Math.abs(middle), 1) / 10;
      from = low >= 0 ? Math.max(0, middle - reach) : middle - reach;
      const step = stepFor(from, middle + reach, 7);
      const [first, last] = [Math.floor(from / step), Math.ceil((middle + reach) / step)];
      ticks = Array.from({ length: last - first + 1 }, (_, i) => tidy((first + i) * step));
      [from, to] = [ticks[0], ticks[ticks.length - 1]];
    }
    return reverse ? { from: to, to: from, ticks } : { from, to, ticks };
  };

  /** How far along an axis a number is, in percent. */
  const shareOf = (value: number, { from, to }: Pick<Axis, 'from' | 'to'>, { log }: AxisKind): number => {
    const [a, b, c] = log ? [value, from, to].map(Math.log) : [value, from, to];
    return (100 * (a - b)) / (c - b);
  };

  /** Straight from place to place. */
  const lineThrough = (places: number[][]): string => `M${places.map((place) => place.join(' ')).join('L')}`;

  return { axisEnd, axisFor, shareOf, lineThrough };
}

export const { axisEnd, axisFor, shareOf, lineThrough } = makeAxes();
