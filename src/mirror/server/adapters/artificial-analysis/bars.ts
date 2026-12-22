import { axisEnd } from './axis';
import { secondTone, textOn, type Pattern } from './colors';
import { escape, tidy } from './html';
import { heightOf, widthOf } from './numbers';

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
  value: number;
  label: string;
  parts?: Part[];
  /** 'checkered': no publicly available API. */
  pattern?: Pattern;
  /** Not one of those the page is about. */
  faded?: boolean;
}
export interface BarChart {
  bars: Bar[];
  /** 'card': one of the three at the top of a page. 'cell': one of the many small ones. */
  size?: 'card' | 'wide' | 'cell';
  /** 'share': every column reaches the top, and the value is its lowest part. */
  kind?: 'plain' | 'stacked' | 'grouped' | 'share';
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

export function barChart({ bars, size = 'wide', kind = 'plain' }: BarChart): string {
  const { height, width, room, band, left } = SIZES[size];
  const top =
    kind === 'share'
      ? 100
      : axisEnd(
          Math.max(
            ...bars.map(({ value, parts }) =>
              kind === 'grouped' ? Math.max(...parts!.map((p) => p.value)) : value
            )
          )
        );
  const px = (value: number): number => (value / top) * (height - FOOT - room[kind]);

  const partsOf = ({ parts = [], pattern }: Bar): string =>
    parts
      .filter(({ value }) => px(value) >= 0.05)
      .map(({ value, label, color, look }) => {
        const shown = px(value) >= heightOf(label) ? escape(label) : '';
        const ink = shown && !look && textOn(color) === 'black' ? ';color:black' : '';
        return `<i${look ? ` data-look="${look}"` : ''} style="--value:${tidy(value)};${paint(color, pattern)}${ink}">${shown}</i>`;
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
  const step = Math.max((width - left) / bars.length, band - left / bars.length);
  const inside =
    size !== 'cell' &&
    kind === 'plain' &&
    bars.every(
      ({ value, label }) => widthOf(label) <= Math.floor(step * 0.75) && px(value) >= heightOf(label)
    );
  const sorted = (sign: number): boolean =>
    bars.every((bar, i) => !i || sign * (bar.value - bars[i - 1].value) >= 0);
  const rank = sorted(-1) ? -1e6 / top : sorted(1) ? 1e6 / top : 0;

  const lines = [0, 25, 50, 75, 100].map((y) => `<line x2="100%" y1="${y}%" y2="${y}%"/>`).join('');
  const row = bars.map((bar) => {
    const ink = inside && textOn(bar.color) === 'black' ? ';--ink:black' : '';
    const logos = bar.logos.map((logo) => `<img src="${escape(logo)}" alt="">`).join('');
    const name = bar.href
      ? `<a href="${escape(bar.href)}">${escape(bar.name)}</a>`
      : `<em>${escape(bar.name)}</em>`;
    return `<div class="aa-bar" data-model="${escape(bar.model)}" data-value="${escape(bar.label)}"${bar.faded ? ' data-faded' : ''} style="--value:${tidy(bar.value)};${paint(bar.color, bar.pattern)}${ink}">${columnsOf(bar)}${logos}${name}</div>`;
  });
  return `<div class="aa-bars" data-size="${size}" data-kind="${kind}"${inside ? ' data-inside' : ''} style="--top:${tidy(top)};--rank:${tidy(rank)};--band:${tidy(band - left / bars.length)}px;--room:${room[kind]}px;--left:${left}px;--parts:${bars[0]?.parts?.length ?? 1}"><svg aria-hidden="true">${lines}</svg>${row.join('')}</div>`;
}
