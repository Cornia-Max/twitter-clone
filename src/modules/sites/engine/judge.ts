import { labelOf } from './dom';
import type { Box, PageView } from './dom';
import type { Plan } from './plan';
import type { PageEdit, SiteProof } from '@/contracts/sites';

/** Looks at the changed page the way somebody checks their work before it goes live. Returns what is wrong with it. */
export function judge(input: {
  before: PageView;
  after: PageView;
  plan: Plan;
  /** For each of the plan's edits: could it be done? */
  done: boolean[];
  group: string;
  /** What somebody was promised to be seen there. */
  proof?: SiteProof;
}): string[] {
  const { before, after, plan, done, group } = input;
  const problems: string[] = [];
  plan.edits.forEach((edit, n) => {
    if (!done[n]) problems.push(`${describe(edit)} could not be done on the page.`);
  });

  for (const { n, from } of plan.copies) {
    if (!done[n]) continue;
    const copy = after.marked(group, n);
    if (!copy) continue;
    const model = before.box(from);
    const now = after.box(copy);
    const words = `The copy made by edit ${n + 1}`;
    if (model.visible && !now.visible && now.width * now.height === 0) {
      problems.push(`${words} is not visible.`);
      continue;
    }
    if (!model.visible) continue;
    const width = after.seen.width;
    const out = (box: Box): boolean => box.x + box.width > width + 4 || box.x < -4;
    if (out(now) && !out(model))
      problems.push(`${words} does not fit into the row, it sticks out at the side. ${room(copy)}`);
    else if (now.width < model.width * 0.55)
      problems.push(`${words} squeezes the row: there is no room for one more. ${room(copy)}`);
    else if (now.height > model.height * 1.7 + 24)
      problems.push(`${words} became much taller than the one it was made from. Use shorter texts.`);
    const row = [...(copy.parentElement?.children ?? [])].filter((one) => one !== copy && after.visible(one));
    if (row.length >= 2 && alone(after, copy, row) && fullRow(after, row))
      problems.push(
        `${words} ends up alone in a new line below the others, because the row holds only ${row.length}. ${pictured(copy) ? 'Use partners below the row instead.' : 'Put it first and remove the last of the row, or replace one.'}`
      );
  }

  for (const landmark of ['header', 'nav'])
    for (const [i, bar] of [...before.body.querySelectorAll(landmark)].slice(0, 2).entries()) {
      const later = after.body.querySelectorAll(landmark)[i];
      const [was, now] = [before.box(bar), later && after.box(later)];
      if (now && was.visible && was.height < 140 && now.height > was.height + 14)
        problems.push(
          'The menu at the top wraps into a second line now. Use a shorter label or replace an entry.'
        );
    }
  if (input.proof) {
    const missing = missingFrom(after, plan, input.proof);
    if (missing) problems.push(missing);
  }
  if (after.seen.overflow > Math.max(4, before.seen.overflow + 4))
    problems.push('The page became wider than the window. Something new is too wide.');
  if (after.seen.height < before.seen.height * 0.6) problems.push('Most of the page is gone. Remove less.');
  return [...new Set(problems)];
}

export const UNSEEN = /does not stand on the page/;

/** What was promised and is not to be seen, in words for whoever has to put it right. */
export function missingFrom(after: PageView, plan: Plan, proof: SiteProof): string | null {
  if (proof.picture) {
    const seen = plan.shown.some(({ url }) =>
      [...after.body.querySelectorAll('img')].some((img) => {
        const { width, height } = after.box(img);
        return img.getAttribute('src') === url && after.visible(img) && width >= 14 && height >= 10;
      })
    );
    return seen
      ? null
      : 'The supplied logo does not stand on the page where a visitor sees it. Use it as a picture: image in a copied logo or card, or partners.';
  }
  const bare = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return bare(labelOf(after.body)).includes(bare(proof.name))
    ? null
    : `The name ${proof.name} does not stand on the page.`;
}

const describe = (edit: PageEdit): string =>
  `${{ copy: 'Copying', text: 'The new text for', image: 'The picture in', link: 'The link of', remove: 'Removing', bar: 'The bar', style: 'The new look of' }[edit.op as 'copy'] ?? 'Changing'} ${edit.was ? `"${edit.was.slice(0, 50)}"` : 'one element'}`;

/** The logos of others are not thrown out for a new one; a card or a menu entry may be. */
const pictured = (copy: Element): boolean =>
  !!(copy.matches('img, svg') ? copy : copy.querySelector('img, svg')) && labelOf(copy).length < 40;
const room = (copy: Element): string =>
  pictured(copy) ? 'Use partners below the row instead.' : 'Replace or remove one of the others instead.';

/** Nobody else on the same line. */
const alone = (view: PageView, element: Element, others: Element[]): boolean => {
  const { y, height } = view.box(element);
  return others.every((other) => {
    const box = view.box(other);
    return box.y >= y + height - 4 || box.y + box.height <= y + 4;
  });
};
/** The others stand side by side, in one line or several. */
const fullRow = (view: PageView, row: Element[]): boolean =>
  row.some((a) => row.some((b) => a !== b && Math.abs(view.box(a).y - view.box(b).y) < 6));
