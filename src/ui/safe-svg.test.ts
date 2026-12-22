import { describe, expect, it } from 'vitest';
import { cleanSvg, svgDataUrl } from './safe-svg';

describe('cleanSvg', () => {
  it('finds the drawing in a chatty answer and gives it a size', () => {
    const out = cleanSvg(
      'Sure!\n```svg\n<svg viewBox="0 0 120 80"><rect width="10" height="10"/></svg>\n```'
    );
    expect(out).toMatch(/^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(out).toMatch(/width="120"/);
    expect(out).toMatch(/height="80"/);
  });
  it('drops scripts, handlers and everything that loads from elsewhere', () => {
    const out = cleanSvg(
      `<svg width="10" height="10" onload="x()"><script>1</script><style>@import url(https://a.b); .a{fill:url(#g);background:url(https://a.b/x)}</style><image href="https://a.b/t.png"/><use href="#g"/><rect class="a" fill="url(https://a.b#x)"/><foreignObject><iframe/></foreignObject></svg>`
    );
    expect(out).not.toMatch(/a\.b|onload|script|foreignObject|iframe/i);
    expect(out).toContain('url(#g)');
    expect(out).toContain('viewBox="0 0 10 10"');
  });
  it('closes what was cut off', () =>
    expect(cleanSvg('<svg viewBox="0 0 1 1"><g><rect/>')).toMatch(/<\/svg>$/));
  it('answers nothing for nothing', () => {
    expect(cleanSvg('no drawing')).toBeNull();
    expect(svgDataUrl('')).toBe('');
  });
});
