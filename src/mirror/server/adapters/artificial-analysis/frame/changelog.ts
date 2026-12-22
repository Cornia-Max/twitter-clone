import type { Changelog } from '../changelog';
import type { Kit } from './kit';

/** The buttons beside the timeline, which show only the entries about some topics, or those that are not from providers. */
export function changelog(
  { escape, on, whenNew, check, placeByDate }: Kit,
  { title, description, clear }: Changelog
): void {
  const TOPIC = '[data-aa-topic]';
  const all = (root: ParentNode, selector: string): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>(selector)
  ];
  const hosts = (): HTMLElement => document.getElementById('hide-hosts')!;

  const sift = (): void => {
    const topics = all(document, `${TOPIC}[aria-pressed=true]`).map((button) => button.dataset.aaTopic);
    const isWanted = ({ dataset }: HTMLElement): boolean => !topics.length || topics.includes(dataset.topic);
    const isWithout = hosts().ariaChecked === 'true';
    const timeline = document.querySelector('[data-aa-timeline]')!;
    let date = '';
    for (const day of timeline.children as HTMLCollectionOf<HTMLElement>) {
      const entries = [...day.lastElementChild!.children] as HTMLElement[];
      for (const entry of entries) {
        const models = 'host' in entry.dataset ? all(entry, 'a') : [];
        for (const model of models) model.hidden = !isWanted(model);
        entry.hidden = models.length ? isWithout || models.every(({ hidden }) => hidden) : !isWanted(entry);
      }
      day.hidden = entries.every(({ hidden }) => hidden);
      if (day.hidden) continue;
      // A day that was added may have the date of one that was there.
      const heading = day.querySelector('h4')!;
      heading.hidden = heading.textContent === date;
      date = heading.textContent;
    }

    document.querySelector('[data-aa-none]')?.remove();
    if ([...(timeline.children as HTMLCollectionOf<HTMLElement>)].every(({ hidden }) => hidden))
      timeline.insertAdjacentHTML(
        'beforebegin',
        `<div data-aa-none class="flex flex-col items-center gap-2 py-16 text-center"><p class="text-lg font-medium">${escape(title)}</p><p class="max-w-sm text-sm text-neutral-500">${escape(description)}</p><button type="button" data-aa-clear class="mt-2 inline-flex h-8 items-center rounded-sm border border-input px-3 text-sm font-medium hover:bg-accent">${escape(clear)}</button></div>`
      );
    const reset = document.querySelector<HTMLButtonElement>('button[data-aa-clear]')!;
    reset.disabled = !topics.length;
    reset.classList.toggle('!opacity-0', !topics.length);
  };

  const press = (button: HTMLElement, isOn: boolean): void => {
    button.ariaPressed = String(isOn);
    button.dataset.state = isOn ? 'on' : 'off';
  };
  on('click', TOPIC, (button) => {
    press(button, button.ariaPressed !== 'true');
    sift();
  });
  on('click', '#hide-hosts', (box) => {
    check(box, box.ariaChecked !== 'true');
    sift();
  });
  on('click', '[data-aa-clear]', (button) => {
    for (const topic of all(document, TOPIC)) press(topic, false);
    if (button.closest('[data-aa-none]')) check(hosts(), false);
    sift();
  });
  whenNew(() => {
    // A copied day comes with the entries of the one it was made from. Only those that were written over are its own.
    const copied = '[data-aa-timeline] > [data-mw] [data-aa-entry]:not([data-aa-sim])';
    for (const entry of all(document, copied)) entry.remove();
    placeByDate(document.querySelector('[data-aa-timeline]')!, 'h4');
    sift();
  });
}
