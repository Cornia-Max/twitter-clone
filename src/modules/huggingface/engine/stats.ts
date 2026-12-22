export interface ColumnStats {
  type: string;
  /** Under the little chart: 'lengths', 'values' or 'classes'. */
  measure: 'lengths' | 'values' | 'classes';
  /** Numbers, or dates such as `2013-05-18 04:54:11`. */
  min?: number | string;
  max?: number | string;
  /** Heights of the ten bars, or how many rows each class has. */
  bars?: number[];
  classes?: [string, number][];
}

const spread = (numbers: number[]): Pick<ColumnStats, 'min' | 'max' | 'bars'> => {
  if (!numbers.length) return {};
  let min = Infinity;
  let max = -Infinity;
  for (const n of numbers) {
    min = Math.min(min, n);
    max = Math.max(max, n);
  }
  const bars = Array.from({ length: max === min ? 1 : 10 }, () => 0);
  for (const n of numbers)
    bars[Math.min(bars.length - 1, Math.floor(((n - min) / (max - min || 1)) * bars.length))]++;
  return { min, max, bars };
};

/** What the head of a column says, from rows we can count ourselves. */
export function columnStats(rows: Record<string, unknown>[], name: string): ColumnStats {
  const values = rows.map((row) => row[name]).filter((value) => value !== null && value !== undefined);
  if (values.length && values.every((value) => typeof value === 'number')) {
    const type = values.every(Number.isInteger) ? 'int64' : 'float64';
    return { type, measure: 'values', ...spread(values) };
  }
  if (values.length && values.every((value) => typeof value === 'boolean'))
    return { type: 'bool', measure: 'classes', classes: tally(values.map(String)) };
  if (values.length && values.every(Array.isArray))
    return {
      type: 'list',
      measure: 'lengths',
      ...spread(values.map((value) => (value as unknown[]).length))
    };
  if (values.some((value) => typeof value === 'object')) return { type: 'dict', measure: 'lengths' };
  const texts = values.map(String);
  const classes = tally(texts);
  if (texts.length > classes.length && classes.length <= 20)
    return { type: 'string', measure: 'classes', classes };
  return { type: 'string', measure: 'lengths', ...spread(texts.map(({ length }) => length)) };
}

function tally(values: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export interface ServerStats {
  column_name?: string;
  column_type?: string;
  column_statistics?: {
    min?: number | string;
    max?: number | string;
    histogram?: { hist?: number[] };
    frequencies?: Record<string, number>;
  };
}
/** The same from the numbers the real viewer computed. */
export function readStats({ column_type = '', column_statistics: found = {} }: ServerStats): ColumnStats {
  const classes = found.frequencies && Object.entries(found.frequencies).sort((a, b) => b[1] - a[1]);
  return {
    type: column_type
      .replace(/^string_\w+$/, 'string')
      .replace(/^class_label$/, 'class label')
      .replace(/^int$/, 'int64')
      .replace(/^float$/, 'float64'),
    measure: classes ? 'classes' : /string|list|audio|image/.test(column_type) ? 'lengths' : 'values',
    min: found.min,
    max: found.max,
    bars: found.histogram?.hist,
    classes: classes || undefined
  };
}
