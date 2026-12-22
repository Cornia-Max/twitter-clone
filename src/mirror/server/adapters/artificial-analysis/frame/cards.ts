import type { Kit } from './kit';

/** The buttons of the chart cards, and the words that appear over badges, ranks and signs. */
export function cards({ page, escape, icon, on, tip, dialog }: Kit): void {
  const COPY = 'button[aria-label="Copy link to this section"]';
  const DATA = 'button[aria-label="Download data"]';

  const showCopy = tip(COPY, ({ dataset }) => (dataset.aaCopied ? 'Copied to clipboard' : 'Copy link'));
  on('click', COPY, (button) => {
    const text = document.createElement('textarea');
    text.value = `${page}#${button.closest('[id$="-tabs"], [id$="-chart"]')?.id ?? ''}`;
    text.className = 'fixed opacity-0';
    document.documentElement.append(text);
    text.select();
    document.execCommand('copy');
    text.remove();
    button.focus({ preventScroll: true });
    const before = button.innerHTML;
    if (button.dataset.aaCopied) return;
    button.dataset.aaCopied = 'true';
    button.innerHTML = icon('check', '');
    showCopy(button);
    setTimeout(() => {
      delete button.dataset.aaCopied;
      button.innerHTML = before;
    }, 2000);
  });

  tip(DATA, () => 'Download data');
  on('click', DATA, () => {
    const logo = document.querySelector('a[href$="/"] > svg.text-white')?.outerHTML ?? '';
    const gains = [
      'Premium benchmark data with custom chart and table creation',
      'Comprehensive data export tooling and API access',
      'Insights reports and guides'
    ];
    dialog(
      'aa-window w-full border bg-background p-8 text-foreground shadow-lg sm:max-w-md sm:rounded-lg',
      `<button type="button" data-close aria-label="Close" class="absolute right-4 top-4 rounded opacity-70 transition-opacity hover:opacity-100 focus:outline-none">${icon('x', 'h-4 w-4')}</button>
<div class="flex flex-col items-center text-center"><span class="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-lime">${logo.replace('h-4 w-4 text-white', 'h-6 w-6 text-black')}</span><p class="mt-5 text-xs font-medium uppercase tracking-[0.15em] text-brand-purple">Artificial Analysis Pro</p><h2 class="mt-3 font-brand-serif text-2xl font-bold leading-tight tracking-tight">Download data and more</h2></div>
<div class="mt-6 h-px w-full bg-border"></div>
<ul class="mt-5 space-y-3.5">${gains.map((gain) => `<li class="flex items-baseline gap-3 text-sm"><span class="block h-1 w-1 flex-shrink-0 translate-y-[-1px] rounded-full bg-brand-purple"></span><span class="leading-snug">${escape(gain)}</span></li>`).join('')}</ul>
<a data-focus href="/pricing" class="mt-8 flex h-10 w-full items-center justify-center rounded-lg bg-brand-purple text-sm font-medium text-white shadow-lg shadow-brand-purple/30 outline-none transition-all hover:bg-brand-purple-dark">Get Access</a>`
    );
  });

  tip('[data-aa-tip]', ({ dataset }) => {
    const lines = dataset.aaTip!.split('\n').map(escape);
    return lines.length > 1
      ? `<ol class="list-decimal space-y-1 pl-4">${lines.map((line) => `<li>${line}</li>`).join('')}</ol>`
      : lines[0];
  });
  tip('.cursor-default:has(+ .sr-only)', ({ nextElementSibling }) => nextElementSibling?.innerHTML);
}
