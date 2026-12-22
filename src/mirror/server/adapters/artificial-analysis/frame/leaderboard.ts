import type { Leaderboard } from '../leaderboard';
import type { makeNumbers } from '../numbers';
import type { Board } from './board';
import type { Kit } from './kit';
import type { Sorting } from './sorting';

/** What can be pressed around and in the big table of all models. */
export function leaderboard(
  { escape, icon, on, check, popover, tip }: Kit,
  { press }: Sorting,
  { write }: ReturnType<typeof makeNumbers>,
  { state, isFull, draw, whenDrawn }: Board,
  { groups, filters, words }: Leaderboard
): void {
  const put = <Item>(set: Set<Item>, item: Item, isIn: boolean): void => {
    if (isIn) set.add(item);
    else set.delete(item);
  };
  /** The columns of groups that are not there all the time, to add or to take away. */
  const bring = (some: typeof groups, isIn: boolean): void => {
    for (const { id, isMain } of some.flat()) if (!isMain) put(state().added, id, isIn);
    draw();
  };

  on('input', '[data-aa-board] input', (field) => {
    state().typed = (field as HTMLInputElement).value.trim();
    draw();
  });
  on('click', '[data-aa-board] thead [data-column] > button', (button, { shiftKey }) => {
    state().order = press(state().order, button.parentElement!.dataset.column!, shiftKey);
    draw();
  });
  on('click', '[data-aa-group] > button', (button) => {
    const group = groups[Number(button.parentElement!.dataset.aaGroup)];
    bring([group], button.ariaExpanded !== 'true');
  });
  on('click', '[data-aa-expand]', () => bring(groups, !isFull()));
  on('click', '[data-aa-board] td button[aria-expanded]', (button) => {
    const model = button.closest('tr')!.dataset.model!;
    put(state().open, model, !state().open.has(model));
    draw();
  });
  tip('[data-aa-board] td img[alt]', (logo) => escape((logo as HTMLImageElement).alt));

  /* The filters. */

  /** Parameters stand on the slider so that small numbers have as much room as large ones. */
  const placeOf = (billions: number, most: number): number =>
    Math.round((1000 * Math.log1p(billions)) / Math.log1p(most));
  const billionsAt = (place: number, most: number): number =>
    place === 1000 ? most : Number(Math.expm1((place / 1000) * Math.log1p(most)).toPrecision(3));

  on('click', '[data-aa-filter]', (button) => {
    const at = Number(button.dataset.aaFilter);
    const { options, range, note } = filters[at];
    const line = (label: string, detail = ''): string =>
      `<label class="flex items-center gap-2 rounded px-2 py-1.5 text-sm ${note ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-neutral-50'}"><button type="button" role="checkbox" class="peer h-4 w-4 shrink-0 rounded-sm border bg-background text-sm shadow-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-300 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-brand-purple data-[state=checked]:bg-brand-purple data-[state=checked]:text-white"${note ? ' disabled' : ''}></button>${escape(label)}${detail && `<span class="text-muted-foreground">(${escape(detail)})</span>`}</label>`;
    const words = (text: string): string => `<p class="text-[11px] text-neutral-500">${escape(text)}</p>`;
    const thumb = (name: string): string => `<input type="range" min="0" max="1000" aria-label="${name}">`;

    popover(button, 'rounded-md border bg-popover p-2 text-popover-foreground shadow-md', (box) => {
      box.innerHTML =
        options.map(({ label, detail }) => line(label, detail)).join('') +
        (note ? `<div class="px-2 pb-1">${words(note)}</div>` : '') +
        (range
          ? `${line(range.label)}<div class="space-y-1 px-2 pb-2 pt-1"><div aria-hidden="true" class="flex justify-between text-[11px] text-neutral-500"><span></span><span></span></div><div class="aa-range">${thumb('Min')}${thumb('Max')}</div>${words(range.note)}</div>`
          : '');
      const boxes = [...box.querySelectorAll<HTMLElement>('[role=checkbox]')];
      const slider = box.querySelector<HTMLElement>('.aa-range');
      const thumbs = [...box.querySelectorAll('input')];

      const showRange = ([least, most]: number[]): void => {
        [least, most].forEach((billions, i) => {
          const place = placeOf(billions, range!.most);
          thumbs[i].value = String(place);
          thumbs[i].setAttribute('aria-valuetext', `${billions} billion parameters`);
          slider!.style.setProperty(i ? '--to' : '--from', String(place / 1000));
          slider!.previousElementSibling!.children[i].textContent = write.parameters(billions);
        });
      };
      const show = (): void => {
        const { chosen, range: now } = state();
        options.forEach((_, i) => check(boxes[i], !!note || chosen[at].has(i)));
        if (!range || !slider) return;
        check(boxes.at(-1)!, !!now);
        slider.parentElement!.hidden = !now;
        if (now) showRange(now);
      };
      const wanted = (moved: EventTarget | null): [number, number] => {
        const [least, most] = thumbs.map(({ value }) => billionsAt(Number(value), range!.most));
        // Neither thumb passes the other.
        return moved === thumbs[0] ? [Math.min(least, most), most] : [least, Math.max(least, most)];
      };

      boxes.forEach((one, i) => {
        one.onclick = () => {
          const now = state();
          if (i < options.length) {
            put(now.chosen[at], i, !now.chosen[at].has(i));
            if (range) now.range = undefined;
          } else {
            now.range = now.range ? undefined : [0, range!.most];
            now.chosen[at].clear();
          }
          show();
          draw();
        };
      });
      if (slider) {
        slider.oninput = ({ target }) => showRange(wanted(target));
        slider.onchange = ({ target }) => {
          state().range = wanted(target);
          draw();
        };
      }
      show();
    });
  });

  whenDrawn(() => {
    const { chosen, range, typed } = state();
    document.querySelectorAll('[data-aa-filter]').forEach((button, i) => {
      const { options, range: isRanged, note } = filters[i];
      const names = options.filter((_, at) => note || chosen[i].has(at)).map(({ label }) => label);
      button.children[1].textContent =
        isRanged && range ? range.map(write.parameters).join('–') : names.join(', ') || words.all;
    });
    const field = document.querySelector<HTMLInputElement>('[data-aa-board] input');
    if (field && field.value.trim() !== typed) field.value = typed;
    const expand = document.querySelector('[data-aa-expand]');
    if (!expand) return;
    expand.ariaLabel = isFull() ? words.collapse : words.expand;
    expand.querySelector('span')!.textContent = expand.ariaLabel;
    expand.querySelector('svg')!.outerHTML = icon(
      isFull() ? 'arrow-left-from-line' : 'arrow-right-from-line',
      'w-5'
    );
  });
}
