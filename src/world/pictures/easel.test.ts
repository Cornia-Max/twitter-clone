import { describe, expect, it } from 'vitest';
import { cleanCss, readDraft } from './easel';

const page = (body: string, css = ''): string =>
  `<!DOCTYPE html><html><head><title>Two lines  on\nwhite</title><style>${css}</style></head><body class="grain">${body}</body></html>`;

describe('the page of a picture', () => {
  it('keeps every line and curve that was drawn', () => {
    const svg =
      '<svg width="400" height="300" viewBox="0 0 400 300" preserveAspectRatio="none"><polyline points="0,200 66,170" fill="none" stroke="#4472c4" stroke-width="2" vector-effect="non-scaling-stroke"></polyline><path d="M0 0 L200 200" stroke="red" stroke-dasharray="4 2" transform="rotate(4 10 10)"></path><circle cx="4" cy="5" r="6"></circle></svg>';
    const draft = readDraft(`Here it is:\n\`\`\`html\n${page(svg)}\n\`\`\``);
    expect(draft?.body.innerHTML.trim()).toBe(svg);
    expect(draft?.title).toBe('Two lines on white');
    expect(draft?.body.className).toBe('grain');
  });

  it('keeps our own material and takes out everything from elsewhere', () => {
    const draft = readDraft(
      page(
        '<img src="ref:2" alt="a: b" data-print="ink"><img src="logo:openai" data-colour="#fff"><img src="https://example.com/x.png"><a href="javascript:alert(1)">a</a><script>alert(1)</script><p onclick="alert(1)" style="color:red;background:url(https://example.com/y.png)">text</p><svg><use href="#mark"></use><image href="//example.com/z.png"></image></svg>',
        '@import "https://example.com/a.css";.a{background:url("ref:1")}.b{background:url(//example.com/b.png)}'
      )
    )!;
    const { body, css } = draft;
    expect([...body.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([
      'ref:2',
      'logo:openai',
      null
    ]);
    expect(body.innerHTML).not.toMatch(/example\.com|script|alert|onclick/);
    expect(body.querySelector('use')?.getAttribute('href')).toBe('#mark');
    expect(css).toContain('url("ref:1")');
    expect(css).not.toContain('example.com');
  });

  it('finds no page in a refusal', () => {
    expect(readDraft('NO')).toBeNull();
    expect(readDraft('')).toBeNull();
    expect(readDraft(page(''))).toBeNull();
  });
});

describe('cleanCss', () => {
  it('leaves gradients and filters alone', () => {
    const css =
      '.a{background:linear-gradient(90deg,#fff 0 1px,transparent 1px);filter:url(#mw-hand) blur(2px)}';
    expect(cleanCss(css)).toBe(css);
  });
  it('drops typefaces and files from outside', () => {
    expect(
      cleanCss(
        '@font-face{font-family:x;src:url(https://example.com/x.woff2)}/* a */.b{background:url( "x.png" )}'
      )
    ).toBe('.b{background:none}');
  });
});
