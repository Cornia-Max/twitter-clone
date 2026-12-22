import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { widgetScript } from './widgets';

/* The script as it runs in a page. jsdom has no layout, so what is seen follows from `hidden` and one class here. */
const root = document.body;
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const passed = vi.fn();
const isSeen = (one: Element | null): boolean =>
  !one || (getComputedStyle(one).display !== 'none' && isSeen(one.parentElement));

beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = '[hidden], .fold:not(.show), .pane:not(.active) { display: none }';
  document.head.append(style);
  Object.assign(Element.prototype, {
    getAnimations: () => [],
    checkVisibility(this: Element) {
      return isSeen(this);
    },
    getBoundingClientRect: () => ({ height: 20 })
  });
  root.innerHTML = '<button aria-expanded="false"></button>';
  window.eval(widgetScript(document));
  addEventListener('click', passed);
});
afterAll(() => {
  root.innerHTML = '';
});
beforeEach(() => passed.mockClear());

describe('widgets', () => {
  it('are only brought along where a page has some', () => {
    root.innerHTML = '<p>Text</p><details><summary>More</summary>x</details>';
    expect(widgetScript(document)).toBe('');
  });

  it('open what a button controls, close it again, and leave no trace', () => {
    root.innerHTML = `<button id="b" aria-expanded="false" aria-controls="t" data-state="closed">Menu</button><div id="t" class="fold" hidden inert><a href="/a">A</a></div>`;
    const before = root.innerHTML;
    $('b').click();
    expect($('t').checkVisibility()).toBe(true);
    expect([$('b').ariaExpanded, $('b').dataset.state, $('t').hasAttribute('inert')]).toEqual([
      'true',
      'open',
      false
    ]);
    $('b').click();
    expect(root.innerHTML).toBe(before);
    expect(passed).not.toHaveBeenCalled();
  });

  it('take what follows a button that names nothing, and close a menu when one looks elsewhere', () => {
    root.innerHTML = `<h3><button id="b" aria-expanded="false" aria-haspopup="menu">Products</button></h3><ul id="t" hidden><li id="i">One</li></ul><p id="p">Text</p>`;
    $('b').click();
    $('i').click();
    expect($('t').hidden).toBe(false);
    $('p').click();
    expect($('t').hidden).toBe(true);
  });

  it('close what was delivered open', () => {
    root.innerHTML = `<button id="b" aria-expanded="true" aria-controls="t">Q</button><p id="t">Answer</p>`;
    $('b').click();
    expect([$('t').checkVisibility(), $('b').ariaExpanded]).toEqual([false, 'false']);
    $('b').click();
    expect([$('t').checkVisibility(), $('b').ariaExpanded]).toEqual([true, 'true']);
  });

  it('leave a click alone whose content is not there', () => {
    root.innerHTML = `<button id="b" aria-expanded="false" aria-controls="gone">Q</button><button id="c" aria-expanded="false" aria-controls="t">R</button><div id="t" hidden></div>`;
    $('b').click();
    $('c').click();
    expect([$('b').ariaExpanded, $('c').ariaExpanded]).toEqual(['false', 'false']);
    expect(passed).toHaveBeenCalledTimes(2);
  });

  it('change between tabs, with the look of the chosen one', () => {
    root.innerHTML = `<div role="tablist"><a id="a" role="tab" href="#pa" class="nav on left" aria-selected="true" tabindex="0">A</a><a id="b" role="tab" href="#pb" class="nav off" aria-selected="false" tabindex="-1">B</a><a id="c" role="tab" href="#pc" class="nav off" aria-selected="false" tabindex="-1">C</a></div>
      <div id="pa" class="pane active">1</div><div id="pb" class="pane">2</div><div id="pc" class="pane">3</div>`;
    $('b').click();
    expect([$('pa').checkVisibility(), $('pb').checkVisibility()]).toEqual([false, true]);
    expect([$('b').ariaSelected, $('b').tabIndex, $('b').classList.contains('on')]).toEqual([
      'true',
      0,
      true
    ]);
    expect([$('a').ariaSelected, $('a').className]).toEqual(['false', 'nav off']);
    expect(passed).not.toHaveBeenCalled();

    $('b').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    expect([$('c').ariaSelected, $('pc').checkVisibility(), document.activeElement]).toEqual([
      'true',
      true,
      $('c')
    ]);
  });

  it('find panels without names by their order', () => {
    root.innerHTML = `<div><ul role="tablist"><li id="a" role="tab" aria-selected="true">npm</li><li id="b" role="tab" aria-selected="false">pnpm</li></ul><div><div id="pa" role="tabpanel">1</div><div id="pb" role="tabpanel" hidden>2</div></div></div>`;
    $('b').click();
    expect([$('pa').hidden, $('pb').hidden]).toEqual([true, false]);
  });
});
