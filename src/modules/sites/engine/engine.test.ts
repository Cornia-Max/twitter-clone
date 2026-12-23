import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDIT_SCRIPT } from '@/mirror/server/edit-script';
import { blocksOf, DATE, dissect } from './article';
import { isByline, namesPeople } from './authors';
import { standsThere } from './change';
import { asCss } from './design';
import { labelOf, PageView } from './dom';
import { outlineOf } from './outline';
import { inOneColour, rgbOf, tone, withoutBackdrop, inkOn } from './pixels';
import { drownsOn } from './pictures';
import { planOf } from './plan';
import { selectorOf } from './selectors';
import type { PageInspection } from '@/contracts/mirror';
import type { PageEdit, SiteChange } from '@/contracts/sites';
import type { Pixels } from './pixels';
import type { Draft, DraftPart, PlanContext } from './plan';

interface Editor {
  edit: (edits: PageEdit[]) => boolean[];
  inspect: () => PageInspection;
}
const editorOf = (doc: Document): Editor =>
  (new Function(`${EDIT_SCRIPT}; return pageEditor;`)() as (doc: Document) => Editor)(doc);

const HOME = `
<header><a href="https://acme.dev/"><img alt="Acme" src="https://acme.dev/logo.svg" data-box="20 10 90 24"></a>
<nav><ul><li><a href="https://acme.dev/pricing">Pricing</a></li><li><a href="https://acme.dev/docs">Docs</a></li><li><a href="https://acme.dev/blog">Blog</a></li></ul></nav></header>
<main><section id="hero"><h1 class="title_x8Kd2">Compute without the queue</h1><p>GPUs by the minute, in nine regions.</p></section>
<section class="news"><h2>Latest news</h2><div class="cards">
<a class="card" href="https://acme.dev/blog/one"><h3>One region more</h3><p>Oslo is open.</p><time>Dec 1, 2026</time></a>
<a class="card" href="https://acme.dev/blog/two"><h3>Two new cards</h3><p>B200 and B300 are here.</p><time>Nov 2, 2026</time></a>
<a class="card" href="https://acme.dev/blog/three"><h3>Three nines again</h3><p>Uptime of October.</p><time>Oct 9, 2026</time></a></div></section></main>
<footer><p>© 2026 Acme</p></footer>`;

const LONG = 'This paragraph is long enough to count as the running text of an article on a company site. ';
const ARTICLE = `<header><nav><a href="https://acme.dev/">Acme</a></nav></header><main>
<div class="top"><span>December 1, 2026</span><h1>One region more</h1></div>
<div class="body"><p class="t">${LONG}</p><h2 class="h">Where</h2><p class="t">${LONG}Again.</p><ul class="l"><li class="i">First</li><li class="i">Second</li></ul><p class="t">${LONG}And again.</p></div>
<aside><ul><li><a href="#where">Where</a></li></ul></aside></main><footer>Acme</footer>`;

/** jsdom has no layout: every element gets a line of its own, or what data-box says. */
beforeEach(() => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1280);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, width, height] = this.getAttribute('data-box')?.split(' ').map(Number) ?? [
      0,
      [...this.ownerDocument.querySelectorAll('*')].indexOf(this) * 30,
      800,
      26
    ];
    return new DOMRect(x, y, width, height);
  });
});
afterEach(() => vi.restoreAllMocks());

if (typeof DOMRect === 'undefined')
  vi.stubGlobal(
    'DOMRect',
    class {
      constructor(
        readonly x: number,
        readonly y: number,
        readonly width: number,
        readonly height: number
      ) {}
      get left(): number {
        return this.x;
      }
      get top(): number {
        return this.y;
      }
      get right(): number {
        return this.x + this.width;
      }
      get bottom(): number {
        return this.y + this.height;
      }
    }
  );

function open(html: string): { doc: Document; editor: Editor; view: PageView } {
  document.body.innerHTML = html;
  const editor = editorOf(document);
  return { doc: document, editor, view: new PageView(editor.inspect()) };
}

const contextOf = (view: PageView, more: Partial<PlanContext> = {}): PlanContext => ({
  view,
  untouched: view,
  outline: outlineOf(view),
  url: 'https://acme.dev/',
  look: view.seen.look,
  imageIds: [],
  links: ['https://acme.dev/blog/northwind'],
  ...more
});
const part = (ref: number, change: Partial<DraftPart>): DraftPart => ({
  ref,
  text: null,
  link: null,
  image: null,
  remove: false,
  ...change
});
const refOf = (outline: string, words: string): number => {
  const [, ref] = new RegExp(`(\\d+) \\w+ "${words}`).exec(outline) ?? [];
  return Number(ref);
};
const draftOf = (edits: Draft['edits']): Draft => ({ edits, bar: null, partners: null });

describe('the outline of a page', () => {
  it('numbers everything that can be read and says what stands in a row', () => {
    const { view } = open(HOME);
    const { text, refs } = outlineOf(view);
    expect(text).toMatch(/heading "Compute without the queue"/);
    expect(text).toMatch(/with 3 alike in a row/);
    expect(labelOf(refs.get(refOf(text, 'Two new cards'))!)).toBe('Two new cards');
    expect(outlineOf(open(HOME).view).text).toBe(text);
  });
});

describe('selectors', () => {
  it('find exactly the element, also after the site was built again', () => {
    const { view } = open(HOME);
    for (const element of view.body.querySelectorAll('h1, h3, a, time, li, img')) {
      const selector = selectorOf(element, view.body);
      expect([...view.body.querySelectorAll(selector)]).toEqual([element]);
      expect(selector).not.toMatch(/x8Kd2|data-mw/);
    }
  });

  it('fall back to the words when things have moved, and give up when those are gone', () => {
    const { view } = open(HOME);
    const time = view.body.querySelectorAll('h3')[1];
    const edit: PageEdit = {
      selector: selectorOf(time, view.body),
      was: 'Two new cards',
      op: 'text',
      value: 'Changed'
    };
    const moved = open(
      `<div><p>New banner</p></div>${HOME.replace('class="cards"', 'class="tiles"').replace('class="news"', '')}`
    );
    expect(moved.editor.edit([edit])).toEqual([true]);
    expect(moved.doc.querySelectorAll('h3')[1].textContent).toBe('Changed');
    expect(open(HOME.replace('Two new cards', 'Something else')).editor.edit([edit])).toEqual([false]);
  });
});

describe('edits', () => {
  it('change words, links, pictures and style, and take things out', () => {
    const { doc, editor } = open(HOME);
    const done = editor.edit([
      { selector: 'h1', op: 'text', value: 'Now with Northwind' },
      { selector: 'nav li:nth-of-type(2) > a', op: 'link', value: 'https://acme.dev/guide' },
      {
        selector: 'header img',
        op: 'image',
        value: 'data:image/png;base64,AAAA',
        alt: 'Northwind',
        size: [80, 20],
        fit: 'logo'
      },
      {
        selector: '#hero > p',
        op: 'style',
        value: 'color: red; position: fixed; background: url(http://evil.test/x)'
      },
      { selector: 'footer p', op: 'remove', value: '' },
      { selector: '#hero', op: 'after', value: '<section class="new">New</section>', group: 'g' },
      { selector: '#hero', op: 'before', value: '<p>Before</p>' },
      { selector: 'h2', op: 'html', value: 'Latest <em>news</em>' }
    ]);
    expect(done).toEqual(Array(8).fill(true));
    expect(doc.querySelector('h1')?.textContent).toBe('Now with Northwind');
    expect(doc.querySelector('nav li:nth-of-type(2) a')?.getAttribute('href')).toBe('https://acme.dev/guide');
    expect(doc.querySelector('header img')?.getAttribute('alt')).toBe('Northwind');
    expect(doc.querySelector('#hero > p')?.getAttribute('style')).toBe('color: red;');
    expect(doc.querySelector('footer p')).toBeNull();
    expect(doc.querySelector('.new')?.getAttribute('data-mw')).toBe('g.0');
    expect(doc.querySelector('#hero')?.previousElementSibling?.textContent).toBe('Before');
    expect(doc.querySelector('h2 em')).not.toBeNull();
  });

  it('give an element another look when that was asked for, down to the words inside', () => {
    const { doc, editor } = open(
      '<html><body><a class="b" href="/x"><span style="color: black; font-size: 20px">Try it</span></a></body></html>'
    );
    const look = 'background-color: #ff6a00; color: #fff; font-size: 150%; position: fixed';
    expect(editor.edit([{ selector: 'a.b', op: 'style', value: look, force: true }])).toEqual([true]);
    const [button, words] = [doc.querySelector('a')!, doc.querySelector('span')!];
    expect(button.style.getPropertyPriority('background-color')).toBe('important');
    expect(button.style.position).toBe('');
    expect(words.style.fontSize).toBe('30px');
    expect(words.style.color).not.toBe('black');
  });

  it('copy a card with its own words and leave no copy with something of the original in the way', () => {
    const { doc, editor } = open(HOME);
    const copy: PageEdit = {
      selector: '.cards > a:nth-of-type(1)',
      op: 'copy',
      value: '',
      place: 'before',
      inside: [
        { selector: ':scope > h3', op: 'text', value: 'Northwind joins' },
        { selector: ':scope', op: 'link', value: 'https://acme.dev/blog/northwind' }
      ]
    };
    expect(editor.edit([copy])).toEqual([true]);
    const cards = [...doc.querySelectorAll('.card')];
    expect(cards.map((card) => card.querySelector('h3')?.textContent)).toEqual([
      'Northwind joins',
      'One region more',
      'Two new cards',
      'Three nines again'
    ]);
    expect(cards[0].getAttribute('href')).toBe('https://acme.dev/blog/northwind');
    expect(editor.edit([{ ...copy, inside: [{ selector: ':scope > h6', op: 'text', value: 'x' }] }])).toEqual(
      [false]
    );
    expect(doc.querySelectorAll('.card')).toHaveLength(3);
  });

  it('give a table that gets one more model a cell for it in every row', () => {
    const { doc, editor } = open(`<table>
      <tr><td colspan="2">MODEL</td><td>flash</td><td>pro</td></tr>
      <tr><td colspan="2">BASE URL</td><td colspan="2">api.acme.dev</td></tr>
      <tr><td colspan="2">MAX OUTPUT</td><td colspan="2">384K</td></tr>
      <tr><td rowspan="2">INPUT</td><td>OFF-PEAK</td><td>$0.15</td><td>$0.66</td></tr>
      <tr><td>PEAK</td><td>$0.30</td><td>$1.32</td></tr>
    </table>`);
    const cell = (row: number, column: number, value: string): PageEdit => ({
      selector: `tr:nth-of-type(${row}) > td:nth-of-type(${column})`,
      op: 'copy',
      value: '',
      place: 'before',
      inside: [{ selector: ':scope', op: 'text', value }]
    });
    expect(editor.edit([cell(1, 2, 'five'), cell(5, 2, '$0.30')])).toEqual([true, true]);
    expect(
      [...doc.querySelectorAll('tr')].map((row) =>
        [...row.cells].map(({ textContent, colSpan }) => (colSpan > 1 ? [textContent, colSpan] : textContent))
      )
    ).toEqual([
      [['MODEL', 2], 'five', 'flash', 'pro'],
      [
        ['BASE URL', 2],
        ['api.acme.dev', 3]
      ],
      [['MAX OUTPUT', 2], '–', ['384K', 2]],
      ['INPUT', 'OFF-PEAK', '–', '$0.15', '$0.66'],
      ['PEAK', '$0.30', '$0.30', '$1.32']
    ]);
    editor.edit([]);
    expect(doc.querySelectorAll('td')).toHaveLength(14);
  });

  it('start from the untouched page every time, and an empty list brings it back', () => {
    const { doc, editor } = open(HOME);
    const before = doc.body.innerHTML;
    editor.edit([{ selector: 'h1', op: 'text', value: 'A' }]);
    editor.edit([{ selector: 'body', op: 'bar', value: '<div>Outage</div>' }]);
    expect(doc.querySelector('h1')?.textContent).toBe('Compute without the queue');
    expect(doc.body.firstElementChild?.textContent).toBe('Outage');
    editor.edit([]);
    expect(doc.body.innerHTML).toBe(before);
  });

  it('let nothing in that runs, loads or asks', () => {
    const { doc, editor } = open(HOME);
    editor.edit([
      {
        selector: 'h1',
        op: 'after',
        value:
          '<div id="x" onclick="a()"><script>a()</script><img src="http://evil.test/p.png" onerror="a()"><a href="javascript:a()">go</a><form><input type="password"></form><iframe src="https://evil.test"></iframe><p style="position:fixed;color:blue">ok</p></div>'
      },
      { selector: 'nav a', op: 'link', value: 'javascript:a()' },
      { selector: 'header img', op: 'image', value: 'javascript:a()' }
    ]);
    const box = doc.querySelector('#x')!;
    expect(box.querySelector('script, form, input, iframe')).toBeNull();
    expect(box.outerHTML).not.toMatch(/onclick|onerror|javascript|evil|fixed/);
    expect(doc.querySelector('nav a')?.getAttribute('href')).toBe('https://acme.dev/pricing');
    expect(doc.querySelector('header img')?.getAttribute('src')).toBe('https://acme.dev/logo.svg');
  });
});

describe('a plan', () => {
  it('turns numbers into edits that work on the page', () => {
    const { view, editor, doc } = open(HOME);
    const context = contextOf(view);
    const { text } = context.outline;
    const heading = refOf(text, 'One region more');
    const plan = planOf(
      draftOf([
        {
          copy: heading - 1,
          side: 'before',
          parts: [
            part(heading, { text: 'Northwind joins' }),
            part(refOf(text, 'Oslo is open'), { text: 'A partnership.' }),
            part(refOf(text, 'Dec 1, 2026'), { text: 'Dec 22, 2026' })
          ]
        }
      ]),
      context
    );
    expect(plan.problems).toEqual([]);
    expect(editor.edit(plan.edits).every(Boolean)).toBe(true);
    const [first, second] = doc.querySelectorAll('.card');
    expect(first.textContent).toContain('Northwind joins');
    expect(first.getAttribute('href')).toBe('https://acme.dev/blog/northwind');
    expect(second.querySelector('h3')?.textContent).toBe('One region more');
  });

  it('lets the logo of a single partner lead to them', () => {
    const { view, editor, doc } = open(HOME);
    const context = { ...contextOf(view), imageIds: ['A'], links: ['https://northwind.dev/'] };
    const below = refOf(context.outline.text, 'One region more');
    const plan = planOf({ ...draftOf([]), partners: { below, text: 'Partners', images: ['A'] } }, context);
    plan.jobs[0].put('data:image/png;base64,AA', [120, 40], 'Northwind');
    expect(editor.edit(plan.edits)).toEqual([true]);
    expect(doc.querySelector('img[alt="Northwind"]')?.closest('a')?.getAttribute('href')).toBe(
      'https://northwind.dev/'
    );
  });

  it('complains about what a visitor would notice', () => {
    const { view } = open(HOME);
    const context = contextOf(view);
    const { text } = context.outline;
    const heading = refOf(text, 'One region more');
    const half = planOf(
      draftOf([{ copy: heading - 1, side: 'before', parts: [part(heading, { text: 'Northwind joins' })] }]),
      context
    );
    expect(half.problems.join(' ')).toMatch(/Oslo|Dec 1/);
    const long = planOf(
      draftOf([{ copy: null, side: 'after', parts: [part(heading, { text: 'word '.repeat(40) })] }]),
      context
    );
    expect(long.problems.length).toBeGreaterThan(0);
    expect(
      planOf(draftOf([{ copy: null, side: 'after', parts: [part(999, { text: 'x' })] }]), context).edits
    ).toEqual([]);
    const nothing = planOf(draftOf([]), context);
    expect(nothing.problems.join(' ')).toContain('Nothing would change');
    const strip = { ...draftOf([]), partners: { below: 1, text: 'With', images: ['Z'] } };
    expect(planOf(strip, context).edits).toEqual([]);
  });
});

describe('a look that was asked for', () => {
  it('becomes declarations, and prose becomes nothing', () => {
    expect(asCss({ size: 130, background: '#c2410c', color: 'white', css: 'font-weight: 700' })).toBe(
      'font-size: 130%; background-color: #c2410c; color: white; font-weight: 700'
    );
    expect(asCss({ size: null, background: null, color: null, css: 'one size larger, please' })).toBeNull();
    expect(asCss({ size: 100, background: 'a warm orange', color: null, css: null })).toBeNull();
  });

  it('is no edit when the words are to be what they are already', () => {
    const { view } = open(HOME);
    const context = contextOf(view);
    const heading = refOf(context.outline.text, 'One region more');
    const words = context.outline.refs.get(heading)!.textContent!.trim();
    const plan = planOf(
      draftOf([{ copy: null, side: 'after', parts: [part(heading, { text: words })] }]),
      context
    );
    expect(plan.edits).toEqual([]);
  });
});

describe('a strip for partners', () => {
  const strip = (html: string): string => {
    const { view } = open(html);
    const context = contextOf(view, { imageIds: ['A'] });
    const below = refOf(context.outline.text, 'Latest news');
    const plan = planOf({ ...draftOf([]), partners: { below, text: 'Partners', images: ['A'] } }, context);
    expect(plan.problems).toEqual([]);
    return plan.edits[0].value;
  };
  it('can be read where it stands, also when that part is black and the page is not', () => {
    expect(strip(HOME)).not.toContain('color:rgb(255, 255, 255)');
    expect(strip(HOME.replace('<main>', '<main style="background-color: rgb(0, 0, 0)">'))).toContain(
      'color:rgb(255, 255, 255)'
    );
  });

  it('stands below logos that run through the picture, not among them', () => {
    const { view } = open(
      HOME.replace(
        '<h2>Latest news</h2>',
        '<div class="row"><div class="track" data-box="-300 100 4000 40"><ul><li><img alt="Globex" src="https://acme.dev/g.svg" data-box="40 100 90 24"></li><li><img alt="Initech" src="https://acme.dev/i.svg" data-box="160 100 90 24"></li></ul><ul><li>Hooli</li></ul></div></div><h2>Latest news</h2>'
      )
    );
    const context = contextOf(view, { imageIds: ['A'] });
    const partners = { below: refOf(context.outline.text, 'Globex'), text: 'Partners', images: ['A'] };
    const [edit] = planOf({ ...draftOf([]), partners }, context).edits;
    expect(view.body.querySelector(edit.selector)?.className).toBe('row');
    const card = { ...partners, below: refOf(context.outline.text, 'Two new cards') };
    const [below] = planOf({ ...draftOf([]), partners: card }, context).edits;
    expect(view.body.querySelector(below.selector)?.className).toBe('cards');
  });

  it('does not say the name twice when the line is only the name', () => {
    const { view } = open(HOME);
    const context = contextOf(view, { imageIds: ['A'] });
    const below = refOf(context.outline.text, 'Latest news');
    const partners = { below, text: 'Northwind LLC', images: ['A'] };
    const plan = planOf({ ...draftOf([]), partners }, context);
    plan.jobs[0].put('data:image/png;base64,AA', [120, 40], 'Northwind');
    expect(plan.edits[0].value).toContain('>Partner<');
  });

  it('never writes black on black', () => {
    expect(inkOn('rgb(0, 0, 0)', 'rgb(0, 0, 0)')).toBe('rgb(255, 255, 255)');
    expect(inkOn('rgb(250, 250, 250)', 'rgb(255, 255, 255)')).toBe('rgb(17, 17, 17)');
    expect(inkOn('rgb(255, 255, 255)', 'rgb(40, 30, 90)')).toBe('rgb(40, 30, 90)');
  });

  it('gives a colourful mark its own ground when half of it would vanish', () => {
    const half = { width: 2, height: 1, data: new Uint8ClampedArray([5, 5, 5, 255, 30, 90, 255, 255]) };
    expect(drownsOn(half, [0, 0, 0])).toBe('#ffffff');
    expect(drownsOn(half, [255, 255, 255])).toBeNull();
  });
});

describe('an article as a template', () => {
  it('is taken apart into title, text and table of contents', () => {
    const { view } = open(ARTICLE);
    const parts = dissect(view)!;
    expect(labelOf(parts.title)).toBe('One region more');
    expect(parts.whole).toBe(true);
    expect(parts.units).toHaveLength(5);
  });

  it('sets new text in the type of the old one, with words that stay words', () => {
    const parts = dissect(open(ARTICLE).view)!;
    const html = parts.typeset(
      'First *part* & <b>more</b>.\n\n## Why\n\n- one\n- [two](https://acme.dev/x)\n- [bad](javascript:x)'
    );
    const page = new DOMParser().parseFromString(html, 'text/html').body;
    expect(page.querySelector('p')?.className).toBe('t');
    expect(page.querySelector('h2')?.className).toBe('h');
    expect([...page.querySelectorAll('ul.l > li.i')].map((item) => item.textContent)).toHaveLength(3);
    expect(page.querySelector('b')).toBeNull();
    expect(page.querySelector('a')?.getAttribute('href')).toBe('https://acme.dev/x');
    expect(html).not.toMatch(/javascript:x"/);
  });

  it('reads the little Markdown there is', () => {
    expect(blocksOf('Hello\nthere.\n## Title\nText\n1. a\n2. b\n\n- c')).toEqual([
      { kind: 'p', text: 'Hello there.' },
      { kind: 'h2', text: 'Title' },
      { kind: 'p', text: 'Text' },
      { kind: 'ol', items: ['a', 'b'] },
      { kind: 'ul', items: ['c'] }
    ]);
    for (const date of ['December 1, 2026', 'Dec 1, 2026', '2026-12-01', '16 Dec 2026'])
      expect(DATE.test(date)).toBe(true);
    expect(DATE.test('Marching on')).toBe(false);
  });
});

describe('authors of the old article', () => {
  const link = (words: string, href?: string): Element => {
    document.body.innerHTML = href ? `<a href="${href}">${words}</a>` : `<span>${words}</span>`;
    return document.body.firstElementChild!;
  };
  it('are recognised without a byline, by their names and where these lead', () => {
    expect(namesPeople(link('Joan Example', 'https://x.com/joan_ex'), 'Acme')).toBe(true);
    expect(namesPeople(link('Joan Example, Max O’Muster and Li Sample-Name'), 'Acme')).toBe(true);
    expect(namesPeople(link('Joan Example', 'https://acme.dev/authors/7'), 'Acme')).toBe(true);
    expect(isByline(link('By Joan Example'))).toBe(true);
    for (const words of ['Acme Labs', 'Company News', 'Back to Blog', '5 min read', 'December 1, 2026'])
      expect(namesPeople(link(words), 'Acme')).toBe(false);
    expect(namesPeople(link('Quantum Computing', 'https://acme.dev/tags/9'), 'Acme')).toBe(false);
  });
});

describe('logos', () => {
  const picture = (width: number, height: number, at: (x: number, y: number) => number[]): Pixels => ({
    width,
    height,
    data: new Uint8ClampedArray(
      Array.from({ length: width * height }, (_, i) => at(i % width, Math.floor(i / width))).flat()
    )
  });
  it('lose their white box and take the one colour of their row', () => {
    const logo = picture(20, 20, (x, y) =>
      x > 5 && x < 14 && y > 5 && y < 14 ? [200, 20, 30, 255] : [255, 255, 255, 255]
    );
    const cut = withoutBackdrop(logo);
    expect(cut.data[3]).toBe(0);
    expect(tone(cut)?.mono).toBe(false);
    const grey = inOneColour(cut, [90, 90, 90]);
    const middle = (10 * 20 + 10) * 4;
    expect([...grey.data.slice(middle, middle + 4)]).toEqual([90, 90, 90, 255]);
    expect(rgbOf('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
  });
});

describe('a promise that is true already', () => {
  const earlier = { id: 'c1', edits: [{ value: '<img alt="Northwind">' }] } as unknown as SiteChange;
  const look = (box: string) =>
    open(
      HOME.replace(
        '</section></main>',
        `</section><img alt="Northwind" src="data:a" data-box="${box}"></main>`
      )
    ).view;

  it('counts when a visitor sees the logo, and only then', () => {
    const proof = { picture: true, name: 'Northwind' };
    expect(standsThere(look('20 900 120 24'), [earlier], proof)).toBe(earlier);
    expect(standsThere(look('20 900 0 0'), [earlier], proof)).toBeUndefined();
    expect(standsThere(open(HOME).view, [earlier], proof)).toBeUndefined();
    expect(standsThere(look('20 900 120 24'), [], proof)).toBeUndefined();
  });
});
