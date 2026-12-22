import { axisEnd } from './axis';
import { secondTone, textOn, type Pattern } from './colors';
import { escape, tidy } from './html';
import { heightOf, widthOf, type Format } from './numbers';

/*
 * A bar chart is a row of ordinary elements: one .aa-bar per model with its column, logo and name. Its number is in
 * --value, and everything else follows from that: the height of the column, and its place in the row (`order`). A copied
 * bar with another number therefore stands where it belongs without anyone moving it.
 */

/** What a column is made of, from the bottom up, or from the left when the parts stand side by side. */
export interface Part {
  value: number;
  label: string;
  color: string;
  look?: 'pale' | 'hatched';
}
export interface Bar {
  /** 'claude-opus-5-6' */
  model: string;
  name: string;
  href?: string;
  logos: string[];
  color: string;
  /** The colour it has instead when the chart is about who makes the agents, not the models. */
  other?: string;
  value: number;
  label: string;
  parts?: Part[];
  /** 'checkered': no publicly available API. */
  pattern?: Pattern;
  /** More about its number, for the box over it: '95% CI 1735 to 1759'. */
  note?: string;
  /** Not one of those the page is about. */
  faded?: boolean;
  /** Not one of those the chart starts with. */
  hidden?: boolean;
}
export interface BarChart {
  bars: Bar[];
  /** 'card': one of the three at the top of a page. 'cell': one of the many small ones. */
  size?: 'card' | 'wide' | 'cell';
  /** 'share': every column reaches the top, and the value is its lowest part. */
  kind?: 'plain' | 'stacked' | 'grouped' | 'share';
  measure?: string;
  /** For the page's script: which list of models this is, and how its numbers are written. */
  from?: string;
  format?: Format;
  /** Where the numbers of the parts are written in another way. */
  partFormat?: Format;
  /** What the parts are called. */
  names?: string[];
  /** The same for the box over a bar, and the sentence it says there: 'Time per Task: <strong>{value} min</strong>'. */
  exact?: Format;
  tip?: string;
  /** That box names the lab, too. */
  namesLabs?: boolean;
}

/** All in px: the box, its width on a desktop, what is above the highest line, the narrowest a bar gets, the left edge. */
const SIZES = {
  card: { height: 288, width: 369, room: { plain: 0, stacked: 0, grouped: 0, share: 0 }, band: 0, left: 20 },
  wide: {
    height: 330,
    width: 995,
    room: { plain: 24, stacked: 32, grouped: 40, share: 32 },
    band: 36,
    left: 20
  },
  cell: {
    height: 270,
    width: 469,
    room: { plain: 18, stacked: 18, grouped: 18, share: 18 },
    band: 16,
    left: 6
  }
};
/** Room for logos and names. */
const FOOT = 115;

const paint = (color: string, pattern?: Pattern): string =>
  `--color:${color}${pattern ? `;--${pattern}:${secondTone(color, pattern)}` : ''}`;
const given = (data: Record<string, string | undefined>): string =>
  Object.entries(data)
    .map(([name, value]) => (value ? ` data-${name}="${escape(value)}"` : ''))
    .join('');

export function barChart(chart: BarChart): string {
  const {
    bars,
    size = 'wide',
    kind = 'plain',
    measure,
    from,
    format,
    partFormat,
    names = [],
    exact,
    tip
  } = chart;
  const { height, width, room, band, left } = SIZES[size];
  const shown = bars.filter(({ hidden }) => !hidden);
  const highest = ({ value, parts = [] }: Bar): number =>
    kind === 'grouped' ? Math.max(...parts.map((part) => part.value)) : value;
  const top = kind === 'share' ? 1 : axisEnd(Math.max(...shown.map(highest)));
  const px = (value: number): number => (value / top) * (height - FOOT - room[kind]);

  const partsOf = ({ parts = [], pattern }: Bar): string =>
    parts
      .map(({ value, label, color, look }) => {
        const isLow = px(value) < heightOf(label);
        const ink = label && !look && textOn(color) === 'black' ? ';--ink:black' : '';
        return `<i${look ? ` data-look="${look}"` : ''}${isLow ? ' data-low' : ''} style="--value:${tidy(value)};${paint(color, pattern)}${ink}">${escape(label)}</i>`;
      })
      .join('');
  const columnsOf = (bar: Bar): string =>
    kind === 'grouped'
      ? bar
          .parts!.map(
            ({ value, label, color }) =>
              `<b style="--value:${tidy(value)};${paint(color, bar.pattern)}"><span>${escape(label)}</span></b>`
          )
          .join('')
      : `<b>${partsOf(bar)}${kind === 'share' ? '' : `<span>${escape(bar.label)}</span>`}</b>`;

  // The numbers stand inside the columns when every one of them fits, and otherwise all above.
  const step = Math.max((width - left) / shown.length, band - left / shown.length);
  const inside =
    size !== 'cell' &&
    kind === 'plain' &&
    shown.every(
      ({ value, label }) => widthOf(label) <= Math.floor(step * 0.75) && px(value) >= heightOf(label)
    );
  const sorted = (sign: number): boolean =>
    shown.every((bar, i) => !i || sign * (bar.value - shown[i - 1].value) >= 0);
  const rank = sorted(-1) ? -1e6 / top : sorted(1) ? 1e6 / top : 0;

  const lines = [0, 25, 50, 75, 100].map((y) => `<line x2="100%" y1="${y}%" y2="${y}%"/>`).join('');
  const row = bars.map((bar) => {
    const inks = kind === 'plain' && textOn(bar.color) === 'black' ? ';--ink:black' : '';
    const other = bar.other
      ? `;--other:${bar.other}${bar.pattern ? `;--other-2:${secondTone(bar.other, bar.pattern)}` : ''}${textOn(bar.other) === 'black' ? ';--other-ink:black' : ''}`
      : '';
    const logos = bar.logos.map((logo) => `<img src="${escape(logo)}" alt="">`).join('');
    const name = bar.href
      ? `<a href="${escape(bar.href)}">${escape(bar.name)}</a>`
      : `<em>${escape(bar.name)}</em>`;
    return `<div class="aa-bar" data-model="${escape(bar.model)}" data-value="${escape(bar.label)}"${given({ note: bar.note })}${bar.faded ? ' data-faded' : ''}${bar.hidden ? ' hidden' : ''} style="--value:${tidy(bar.value)};${paint(bar.color, bar.pattern)}${inks}${other}">${columnsOf(bar)}${logos}${name}</div>`;
  });
  return `<div class="aa-bars" data-size="${size}" data-kind="${kind}"${given({ measure, from, format, 'part-format': partFormat, names: names.join('|'), exact, tip })}${chart.namesLabs ? ' data-labs' : ''}${inside ? ' data-inside' : ''} style="--top:${tidy(top)};--rank:${tidy(rank)};--least:${band}px;--count:${shown.length};--room:${room[kind]}px;--left:${left}px;--parts:${bars[0]?.parts?.length ?? 1}"><svg aria-hidden="true">${lines}</svg>${row.join('')}</div>`;
}
