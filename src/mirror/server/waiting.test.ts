import { describe, expect, it } from 'vitest';
import { openDocument } from './dom';
import { stopWaiting } from './waiting';

const settled = (body: string): string => {
  const document = openDocument(`<html><body><main>${body}</main></body></html>`);
  stopWaiting(document);
  return document.querySelector('main')!.innerHTML;
};

describe('stopWaiting', () => {
  it('takes a loader away with the box that holds nothing else', () => {
    expect(
      settled(
        '<h2>Chart</h2><div class="card"><div class="p-4"><svg class="animate-spin"><circle/></svg></div></div><p>Below</p>'
      )
    ).toBe('<h2>Chart</h2><p>Below</p>');
    expect(
      settled('<p>a</p><div role="status"><i class="Spinner_ring__x1"></i><span>Loading…</span></div>')
    ).toBe('<p>a</p>');
    expect(settled('<section><h2>Prices</h2><div data-slot="skeleton"></div></section>')).toBe(
      '<section><h2>Prices</h2></section>'
    );
  });

  it('takes a table without a single real row, and only such a one', () => {
    const table = (cell: string): string =>
      `<table><thead><tr><th>Rank</th></tr></thead><tbody><tr><td><div class="skeleton"></div></td></tr><tr><td>${cell}</td></tr></tbody></table>`;
    expect(settled(`<p>a</p>${table('<div class="skeleton"></div>')}`)).toBe('<p>a</p>');
    expect(settled(table('1'))).toContain('<td>1</td>');
    const card = `<div class="card">${table('<div class="skeleton"></div>')}<footer>Share of tasks.</footer></div>`;
    expect(settled(`<p>a</p>${card}`)).toBe('<p>a</p>');
  });

  it('leaves alone what has something to say or only moves for show', () => {
    const live = '<p><span class="animate-pulse dot"></span> Live</p>';
    const picture = '<div class="loading"><img src="/a.png"></div>';
    const words = '<div class="loading-dock">Every pallet passes the loading dock.</div>';
    expect(settled(live + picture + words)).toBe(live + picture + words);
  });

  it('lets rolling digits stand at the number they roll to', () => {
    const reel = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((digit) => `<i>${digit}</i>`).join('');
    expect(
      settled(
        `<b>v</b><span class="sr-only">4.1</span><span aria-hidden="true">4.<span>${reel}</span></span>`
      )
    ).toBe('<b>v</b><span class="sr-only">4.1</span><span aria-hidden="true">4.1</span>');
  });
});
