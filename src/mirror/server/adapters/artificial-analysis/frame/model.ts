import type { ModelPage } from '../model';
import type { Kit } from './kit';

/** The buttons at the top of a model's page. */
export function model(kit: Kit, { slug, others, compare, follow, tokedex }: ModelPage): void {
  const { escape, icon, picture, has, on, popover, finder, dialog } = kit;

  on('click', 'button:has(> .lucide-arrow-left-right)', (button) =>
    popover(
      button,
      'w-72 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md',
      (box) =>
        void finder(box, compare, (typed) =>
          others
            .filter(([, name]) => has(name, typed))
            .map(
              ([other, name, logo]) =>
                `<a role="option" class="flex items-center gap-2 rounded px-2 py-1.5 text-sm font-medium" href="/models/comparisons/${escape(slug)}-vs-${escape(other)}">${picture(logo, 'h-4 w-4 flex-none')}<span class="truncate">${escape(name)}</span></a>`
            )
            .join('')
        ),
      'right'
    )
  );

  on('click', 'button:has(> .lucide-square-terminal)', (button) =>
    popover(
      button,
      'w-72 rounded-lg border bg-popover p-4 text-popover-foreground shadow-md',
      (box) => {
        box.innerHTML = `<p class="text-sm font-medium">${escape(tokedex.title)}</p><p class="mt-1 text-xs leading-snug text-neutral-500">${tokedex.hint}</p>`;
      },
      'right'
    )
  );

  on('click', 'h1 + span > button[aria-pressed]', () => {
    dialog(
      'aa-window grid w-full max-w-lg gap-4 border bg-background p-6 text-foreground shadow-lg sm:rounded-lg',
      `<button type="button" data-close aria-label="Close" class="absolute right-4 top-4 rounded opacity-70 transition-opacity hover:opacity-100 focus:outline-none">${icon('x', 'h-4 w-4')}</button><div class="flex flex-col space-y-1.5 text-center sm:text-left"><h2 class="text-lg font-semibold leading-none tracking-tight">${escape(follow.title)}</h2><p class="text-sm text-muted-foreground">${escape(follow.text)}</p></div><div class="flex justify-end gap-2"><button type="button" data-close class="inline-flex h-8 items-center rounded-lg border border-neutral-100 bg-white px-3 py-2 text-sm leading-none hover:border-neutral-700">${escape(follow.no)}</button><a data-focus href="/login" class="inline-flex h-8 items-center rounded-lg bg-black px-3 py-2 text-sm leading-none text-white">Log in</a></div>`
    );
  });
}
