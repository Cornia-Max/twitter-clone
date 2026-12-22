import { describe, expect, it, vi } from 'vitest';
import { wakeStyles } from './css';
import { openDocument } from './dom';
import { withDrawings } from './drawings';

const files: Record<string, string> = {
  'https://cdn.example/icons.svg':
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="menu" viewBox="0 0 24 24"><path d="M0 0h24"/><script>steal()</script></symbol><g id="bare" onclick="steal()"><path d="M1 1"/></g></svg>',
  'https://cdn.example/arrow.svg': '<svg viewBox="0 0 8 8"><path d="M0 0"/></svg>'
};
vi.mock('./http', () => ({
  request: (url: string) =>
    files[url]
      ? Promise.resolve({ status: 200, contentType: 'image/svg+xml', text: () => files[url] })
      : Promise.reject(new Error('gone'))
}));

describe('drawings from another address', () => {
  it('are put into the page, behind everything that is counted', async () => {
    const html = await withDrawings(
      '<body><svg><use href="https://cdn.example/icons.svg#menu"></use></svg><i style="mask: url(https://cdn.example/arrow.svg)"></i><p>Last</p></body>'
    );
    expect(html).toContain('<use href="#mirror-symbol-1">');
    expect(html).toMatch(/<symbol[^>]*id="mirror-symbol-1"/);
    expect(html).not.toContain('steal');
    expect(html).toContain('mask: url(data:image/svg+xml;base64,');
    expect(html.indexOf('mirror-symbol-1"', html.indexOf('Last'))).toBeGreaterThan(0);
  });
  it('are found in the variables that masks are made of', async () => {
    const html = await withDrawings(
      '<body><a style="--ExternalLink_iconUrl:url(https://cdn.example/arrow.svg)">Rent</a></body>'
    );
    expect(html).toContain('--ExternalLink_iconUrl:url(data:image/svg+xml;base64,');
  });
  it('stay as they were when their file cannot be had', async () => {
    const html = '<body><svg><use href="https://cdn.example/none.svg#x"></use></svg></body>';
    expect(await withDrawings(html)).toBe(html);
    expect(await withDrawings('<body><p>None</p></body>')).toBe('<body><p>None</p></body>');
  });
});

describe('style sheets that wait for a script', () => {
  it('are switched on, others are left alone', () => {
    const document = openDocument(`<head>
      <link id="a" rel="stylesheet" media="print" onload="this.media='all'" href="a.css">
      <link id="b" rel="preload" as="style" onload="this.onload=null;this.rel='stylesheet'" href="b.css">
      <link id="c" rel="stylesheet" media="print" href="c.css"></head><body></body>`);
    wakeStyles(document);
    const link = (id: string) => document.querySelector(`#${id}`)!;
    expect(link('a').getAttribute('media')).toBe('all');
    expect(link('b').getAttribute('rel')).toBe('stylesheet');
    expect(link('c').getAttribute('media')).toBe('print');
  });
});
