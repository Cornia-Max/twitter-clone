import { escape, tidy } from './html';

/* Where every model stands on each of several indexes: a line per model through its ranks. */

export interface Ranked {
  model: string;
  name: string;
  href?: string;
  logo: string;
  color: string;
  /** One for each column. */
  ranks: { rank: number; score: string }[];
}
export interface RankChart {
  columns: { label: string; href: string }[];
  rows: Ranked[];
}

/** px */
const ROW = 32;
const HEAD = 56;
const middleOf = (rank: number): number => HEAD + (rank - 0.5) * ROW;

export function rankChart({ columns, rows }: RankChart): string {
  const count = Math.max(...rows.flatMap(({ ranks }) => ranks.map(({ rank }) => rank)));
  const height = HEAD + ROW * count + 8;
  const last = columns.length - 1;
  const box = `viewBox="0 0 ${last} ${height}" preserveAspectRatio="none" aria-hidden="true"`;
  const lines = Array.from({ length: count }, (_, i) => `M0 ${middleOf(i + 1)}H${last}`).join('');

  const isLeading = ({ ranks }: Ranked): boolean => ranks.some(({ rank }) => rank <= 3);
  // Those that lead somewhere lie on top of the others.
  const drawn = [...rows].sort((a, b) => Number(isLeading(a)) - Number(isLeading(b)));
  const items = drawn.map((row) => {
    const { model, name, href, logo, color, ranks } = row;
    const path = ranks
      .map(({ rank }, i) =>
        i
          ? `C${i - 0.5} ${middleOf(ranks[i - 1].rank)} ${i - 0.5} ${middleOf(rank)} ${i} ${middleOf(rank)}`
          : `M0 ${middleOf(rank)}`
      )
      .join('');
    const dots = ranks.map(
      ({ rank, score }, i) =>
        `<b data-value="${escape(score)}" style="--column:${tidy(i / last)};--rank:${rank}">${rank}</b>`
    );
    const label = (side: 'left' | 'right', rank: number): string =>
      `<a data-side="${side}"${href ? ` href="${escape(href)}"` : ''} style="--rank:${rank}"><img src="${escape(logo)}" alt=""><span>${escape(name)}</span></a>`;
    return `<div class="aa-rank" data-model="${escape(model)}"${isLeading(row) ? ' data-leading' : ''} style="--color:${color}"><svg ${box}><path d="${path}"/></svg>${dots.join('')}${label('left', ranks[0].rank)}${label('right', ranks[last].rank)}</div>`;
  });
  const heads = columns.map(
    ({ label, href }, i) =>
      `<a class="aa-column" href="${escape(href)}" style="--column:${tidy(i / last)}"><span>${escape(label)}</span></a>`
  );
  return `<div class="aa-ranks" style="--steps:${last};height:${height}px">${heads.join('')}<svg ${box}><path d="${lines}"/></svg>${items.join('')}</div>`;
}
