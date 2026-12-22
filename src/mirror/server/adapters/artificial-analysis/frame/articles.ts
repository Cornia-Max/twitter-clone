import type { Articles } from '../articles';
import type { Kit } from './kit';

/** The search on the page of all articles: those that hold every word typed, or else those that nearly do. */
export function articles(
  { escape, icon, has, on, whenNew, placeByDate }: Kit,
  { subtitles, words }: Articles
): void {
  const GRID = '[data-aa-articles]';
  const FIELD = '[role=search] input[name=q]';

  /** '{total, plural, one {# article} other {# articles}}' with a number in it. */
  const counted = (message: string, count: number): string =>
    message.replace(/\{\w+, plural, one \{(.*?)\} other \{(.*?)\}\}/, (_, one: string, other: string) =>
      (count === 1 ? one : other).replace('#', String(count))
    );

  /** How many letters are different, missing or too many. */
  const distance = (a: string, b: string): number => {
    let above = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++)
        row[j] = Math.min(above[j] + 1, row[j - 1] + 1, above[j - 1] + Number(a[i - 1] !== b[j - 1]));
      above = row;
    }
    return above[b.length];
  };
  const letters = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  /** Whether every word typed is there but for a slip or two: 'gpt6', 'antropic'. */
  const nearlyHas = (text: string, typed: string): boolean => {
    const whole = letters(text);
    const own = text.split(/\s+/).map(letters);
    return typed.split(/\s+/).every((word) => {
      const wanted = letters(word);
      const slips = wanted.length < 4 ? 0 : wanted.length < 8 ? 1 : 2;
      return (
        whole.includes(wanted) ||
        own.some(
          (one) =>
            Math.abs(one.length - wanted.length) <= slips && slips > 0 && distance(one, wanted) <= slips
        )
      );
    });
  };

  const sift = (): void => {
    const field = document.querySelector<HTMLInputElement>(FIELD);
    const grid = document.querySelector(GRID);
    if (!field || !grid) return;
    const typed = field.value.trim();
    const cards = [...grid.querySelectorAll('a')].map((card) => ({
      card,
      text: `${card.querySelector('h3')?.textContent ?? ''} ${subtitles[card.pathname] ?? ''}`
    }));
    const exact = cards.filter(({ text }) => has(text, typed));
    const found = exact.length ? exact : cards.filter(({ text }) => nearlyHas(text, typed));
    for (const one of cards) one.card.hidden = !found.includes(one);

    const isClose = found.length > 0 && !exact.length;
    const count = counted(isClose ? words.closeMatches : words.articleCount, found.length);
    for (const line of document.querySelectorAll('h1 ~ p')) line.textContent = count;

    document.querySelector('[data-aa-none]')?.remove();
    if (!found.length)
      grid.insertAdjacentHTML(
        'beforebegin',
        `<div data-aa-none class="space-y-2 py-12 text-center"><p class="font-brand-serif text-2xl">${escape(words.noResults.replace('{query}', typed))}</p><p class="text-sm text-muted-foreground">${escape(words.noResultsHint)}</p></div>`
      );

    const clear = document.querySelector<HTMLElement>('[data-aa-clear]');
    if (clear) clear.hidden = !field.value;
    else if (field.value)
      field.insertAdjacentHTML(
        'afterend',
        `<button type="button" data-aa-clear aria-label="${escape(words.clearSearch)}" class="shrink-0 text-neutral-400 transition-colors hover:text-foreground">${icon('x', 'h-5 w-5')}</button>`
      );
  };

  on('input', FIELD, sift);
  on('click', '[data-aa-clear]', () => {
    const field = document.querySelector<HTMLInputElement>(FIELD)!;
    field.value = '';
    field.focus();
    sift();
  });
  whenNew(() => {
    const grid = document.querySelector(GRID);
    if (grid) placeByDate(grid, 'p');
    sift();
  });
}
