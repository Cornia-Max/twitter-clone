import type { Kit } from './kit';

/**
 * Signs what the real site does not say. The changes of this world are laid over the page once it is there, so whatever
 * it did not say when it arrived is one of them: a copied bar, another number in a row, an entry of the changelog.
 * This has to come before the table shows the columns and the levels that were unfolded in it.
 */
export function signs({ whenNew }: Kit): void {
  const WORDS = 'Simulated by Claude. Artificial Analysis did not publish this.';
  const items = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>(
      '.aa-bar, .aa-point, .aa-rank, [data-aa-board] tbody > tr, [data-aa-entry], [data-aa-articles] > a'
    )
  ];
  /** All that an item says for itself. The ranks in a chart are not that: they change with the other models. */
  const said = (item: HTMLElement): string => {
    const numbers = [item, ...item.querySelectorAll<HTMLElement>('[data-value]')].map(
      ({ dataset: { x, value } }) => `${x} ${value}`
    );
    const words = item.matches('.aa-rank') ? item.querySelector('a')!.textContent : item.textContent;
    return `${numbers.join()} ${words}`;
  };

  // The document hears that the page is there before the window does, which is when its owners' changes are made.
  let real: Set<string>;
  document.addEventListener('DOMContentLoaded', () => {
    real = new Set(items().map(said));
  });
  whenNew(() => {
    for (const item of items()) {
      if (real.has(said(item))) continue;
      item.dataset.aaSim = WORDS;
      // Charts say it in the box over the bar.
      if (!item.className.startsWith('aa-')) item.title = WORDS;
    }
  });
}
