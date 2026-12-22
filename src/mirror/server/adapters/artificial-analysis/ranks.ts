import { escape, tidy } from './html';
import { write } from './numbers';

/* Where every model stands on each of several indexes: a line per model through its ranks. */

export interface Ranked {
  model: string;
  name: string;
  href?: string;
  logo: string;
  color: string;
  /** One for each column. */
  scores: number[];
  /** Not one of those the chart starts with. */
  hidden?: boolean;
}
export interface RankChart {
  columns: { label: string; href: string }[];
  rows: Ranked[];
}

/**
 * The line through the ranks of a model, or a dotted one for each rank. The page's script draws them again when other
 * models are chosen: it is sent this function as its own text.
 */
export function makeRanks() {
  const [HEAD, ROW] = [56, 32];
  const middleOf = (rank: number): number => HEAD + (rank - 0.5) * ROW;
  return {
    /** What a chart with so many models needs, in px. */
    heightOfRanks: (count: number): number => HEAD + ROW * count + 8,
    rankLine: (ranks: number[]): string =>
      ranks
        .map((rank, i) => {
          const y = middleOf(rank);
          return i ? `C${i - 0.5} ${middleOf(ranks[i - 1])} ${i - 0.5} ${y} ${i} ${y}` : `M0 ${y}`;
        })
        .join(''),
    guides: (count: number, columns: number): string =>
      Array.from({ length: count }, (_, i) => `M0 ${middleOf(i + 1)}H${columns - 1}`).join(''),
    /** For each number how many are higher, and one. */
    ranksOf: (scores: number[]): number[] =>
      scores.map((score) => 1 + scores.filter((other) => other > score).length)
  };
}
const { heightOfRanks, rankLine, guides, ranksOf } = makeRanks();

export function rankChart({ columns, rows }: RankChart): string {
  const shown = rows.filter(({ hidden }) => !hidden);
  const byColumn = columns.map((_, i) => ranksOf(shown.map(({ scores }) => scores[i])));
  const ranks = new Map(shown.map((row, i) => [row.model, byColumn.map((column) => column[i])]));
  const height = heightOfRanks(shown.length);
  const last = columns.length - 1;
  const box = `viewBox="0 0 ${last} ${height}" preserveAspectRatio="none" aria-hidden="true"`;

  const isLeading = ({ model }: Ranked): boolean => !!ranks.get(model)?.some((rank) => rank <= 3);
  const items = rows.map((row) => {
    const { model, name, href, logo, color, scores, hidden } = row;
    const mine = ranks.get(model) ?? columns.map(() => 1);
    const dots = scores.map(
      (score, i) =>
        `<b data-value="${write.whole(score)}" style="--column:${tidy(i / last)};--rank:${mine[i]};--value:${tidy(score)}">${mine[i]}</b>`
    );
    const label = (side: 'left' | 'right', rank: number): string =>
      `<a data-side="${side}"${href ? ` href="${escape(href)}"` : ''} style="--rank:${rank}"><img src="${escape(logo)}" alt=""><span>${escape(name)}</span></a>`;
    return `<div class="aa-rank" data-model="${escape(model)}"${isLeading(row) ? ' data-leading' : ''}${hidden ? ' hidden' : ''} style="--color:${color}"><svg ${box}><path d="${rankLine(mine)}"/></svg>${dots.join('')}${label('left', mine[0])}${label('right', mine[last])}</div>`;
  });
  const heads = columns.map(
    ({ label, href }, i) =>
      `<a class="aa-column" href="${escape(href)}" style="--column:${tidy(i / last)}"><span>${escape(label)}</span></a>`
  );
  return `<div class="aa-ranks" data-from="ranks" style="--steps:${last};height:${height}px">${heads.join('')}<svg ${box}><path d="${guides(shown.length, columns.length)}"/></svg>${items.join('')}</div>`;
}
