import { describe, expect, it } from 'vitest';
import { parseMarkdown, safeStyle, slug, splitFrontmatter } from './markdown-parse';

const html = (text: string): string => parseMarkdown(text).innerHTML.trim();

describe('parseMarkdown', () => {
  it('removes everything active', () => {
    const out = html(
      '<script>x</script><iframe src="https://a.b"></iframe><form><input name=q></form><img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) <a href="data:text/html,x">b</a><style>*{}</style><object data=x></object>'
    );
    expect(out).not.toMatch(/script|iframe|<form|onerror|data:text|<style|<object/i);
  });
  it('keeps the HTML people use in READMEs', () =>
    expect(
      html(
        '<p align="center"><img src="a.png" width="80%"></p>\n\n<details><summary>S</summary>\n\n**b**\n\n</details>'
      )
    ).toMatch(/align="center".*width="80%"[\s\S]*<details>[\s\S]*<strong>b/));
  it('leaves math alone and prices too', () => {
    expect(html('$a_1 * b_2 * c$')).toBe('<p><span data-math="">$a_1 * b_2 * c$</span></p>');
    expect(html('costs $5 and *not* $10')).toBe('<p>costs $5 and <em>not</em> $10</p>');
  });
  it('takes formulas out of the text before anything else reads them', () => {
    expect(html('$$\nL = a\n+ b_i\n$$')).toBe('<p><span data-math="">$$\nL = a\n+ b_i\n$$</span></p>');
    expect(html('for \\(x_i\\) and $n$')).toBe(
      '<p>for <span data-math="">\\(x_i\\)</span> and <span data-math="">$n$</span></p>'
    );
    expect(html('an \\[escaped\\] bracket')).toBe('<p>an [escaped] bracket</p>');
  });
  it('renders alerts, also with text on the next line', () => {
    expect(html('> [!NOTE]\n> Mind **this**.')).toBe(
      '<div data-alert="note"><p>Mind <strong>this</strong>.</p>\n</div>'
    );
    expect(html('> plain')).toMatch(/^<blockquote>/);
  });
  it('numbers footnotes by use', () => {
    const out = html('One[^b] two[^a] three[^b] four[^x].\n\n[^a]: First\n[^b]: Second *note*');
    expect(out).toContain('One<sup><a href="#fn-1" id="fnref-1">1</a></sup> two<sup><a href="#fn-2"');
    expect(out).toContain('four[^x]');
    expect(out).toMatch(/data-footnotes[\s\S]*fn-1[\s\S]*Second <em>note<\/em>[\s\S]*fn-2[\s\S]*First/);
  });
  it('gives headings stable, unique anchors', () => {
    expect(html('## Quick `start` & more\n## Quick start\n## Quick start')).toMatch(
      /id="quick-start--more"[\s\S]*id="quick-start"[\s\S]*id="quick-start-1"/
    );
    expect(slug('Über uns!')).toBe('über-uns');
  });
  it('is quick on long documents', () => {
    const long =
      '# Title\n\nSome *text* with `code` and [a link](https://a.b).\n\n| a | b |\n|--|--|\n| 1 | 2 |\n\n'.repeat(
        800
      );
    const start = performance.now();
    parseMarkdown(long);
    expect(long.length).toBeGreaterThan(70_000);
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});

it('splits frontmatter only when it is metadata', () => {
  expect(splitFrontmatter('---\nlicense: mit\n---\n# Hi')).toEqual({
    frontmatter: 'license: mit',
    body: '# Hi'
  });
  expect(splitFrontmatter('---\njust a rule\n---\nx').frontmatter).toBeNull();
});

it('lets layout styles through and nothing that escapes', () => {
  expect(safeStyle('text-align:center; margin-top: 4px')).toEqual({ textAlign: 'center', marginTop: '4px' });
  expect(
    safeStyle('position:fixed;inset:0;background:url(https://a.b);margin:-900px;z-index:9')
  ).toBeUndefined();
});

describe('themed pictures', () => {
  const srcset = (url: string): string | null | undefined =>
    parseMarkdown(
      `<p>\n<picture>\n<source media="(prefers-color-scheme: dark)" srcset="${url}">\n<img src="https://a.com/l.png">\n</picture>\n</p>`
    )
      .querySelector('source')
      ?.getAttribute('srcset');

  it('keeps remote, relative and inline sources', () => {
    expect(srcset('https://a.com/dark.png')).toBe('https://a.com/dark.png');
    expect(srcset('assets/dark.png')).toBe('assets/dark.png');
    expect(srcset('data:image/svg+xml,%3Csvg%3E')).toBe('data:image/svg+xml,%3Csvg%3E');
  });
  it('drops sources that could run', () => {
    expect(srcset('javascript:alert(1)')).toBeFalsy();
    expect(srcset('data:text/html,x')).toBeFalsy();
  });
});
