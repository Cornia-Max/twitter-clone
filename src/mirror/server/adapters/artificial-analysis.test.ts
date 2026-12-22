import { describe, expect, it } from 'vitest';
import { openDocument } from '../dom';
import { artificialAnalysis } from './artificial-analysis';
import { samplePage } from './artificial-analysis/sample';

const url = new URL('https://artificialanalysis.ai/');
const page = samplePage();
const script = artificialAnalysis(page, url);

const all = (selector: string): Element[] => [...page.querySelectorAll(selector)];
const given = (selector: string, ...names: string[]): (string | null)[][] =>
  all(selector).map((element) => names.map((name) => element.getAttribute(name)));
const textsOf = (selector: string): string[] => all(selector).map(({ textContent }) => textContent!.trim());

describe('artificialAnalysis', () => {
  it('draws a bar for every model with a number, the best one first', () => {
    const chart = '#artificial-analysis-intelligence-index-chart';
    expect(given(`${chart} .aa-bar`, 'data-model', 'data-value')).toEqual([
      ['heron-5', '65'],
      ['tern-2', '58'],
      ['plover-7b', '22']
    ]);
    expect(textsOf(`${chart} .aa-bar a`)).toEqual(['Heron 5 (max)', 'Tern 2 (high)', 'Plover 7B']);
    const [first] = all(`${chart} .aa-bar`);
    expect(first.getAttribute('style')).toContain('--value:64.82;--color:#cc785c');
    expect(first.querySelector('img')?.getAttribute('src')).toBe('/img/logos/heron.svg');
    expect(first.querySelector('a')?.getAttribute('href')).toBe('/models/heron-5');
  });

  it('hatches those without a public API', () => {
    expect(given('#intelligence .aa-bar[style*="--checkered"]', 'data-model')).toEqual([['tern-2']]);
  });

  it('draws the highlights once for each choice of their switch', () => {
    expect(given('[data-aa-option]', 'data-aa-option', 'hidden')).toEqual([
      ['highest', null],
      ['low', '']
    ]);
    expect(given('[data-aa-option=highest] [data-measure="Cost per Task"] .aa-bar', 'data-value')).toEqual([
      ['$9.84'],
      ['$5.25'],
      ['$0.07']
    ]);
    expect(textsOf('[data-aa-option=low] [data-measure=Intelligence] a')).toEqual(['Heron 5 (Low)']);
  });

  it('stacks the parts of a sum', () => {
    const [last] = all('#cost-per-task-chart .aa-bar').slice(-1);
    expect(last.getAttribute('data-model')).toBe('heron-5');
    expect([...last.querySelectorAll('i')].map(({ textContent }) => textContent)).toEqual([
      '$0.98',
      '$2.95',
      '$0.98',
      '$1.97',
      '$2.95'
    ]);
  });

  it('fills the tabs that were empty, and takes off those it has nothing for', () => {
    expect(given('#intelligence-vs-time-per-task-chart .aa-point', 'data-model', 'data-x')).toEqual([
      ['plover-7b', '3.6 min'],
      ['heron-5', '26.1 min'],
      ['tern-2', '16.4 min']
    ]);
    expect(textsOf('[role=tab]')).toEqual(['cost', 'time']);
  });

  it('leaves no hole where the page brings no numbers', () => {
    expect(all('#progress, a[href="#progress"]')).toEqual([]);
    expect(all('[data-chart-scroll] > div:empty')).toEqual([]);
  });

  it('names the rows and cells of the leaderboard', () => {
    expect(given('tbody tr', 'data-model')).toEqual([['heron-5'], ['tern-2'], ['plover-7b'], ['tern-next']]);
    expect(textsOf('[data-model=heron-5] [data-part]')).toEqual(['Heron 5', 'Max']);
    expect(textsOf('[data-model=heron-5] [data-column=cost-per-task]')).toEqual(['$9.84']);
    expect(textsOf('[data-model=tern-next] [data-column=intelligence-index]')).toEqual(['--']);
  });

  it('puts the buttons into the header that wait for a script', () => {
    expect(textsOf('nav a')).toEqual(['Premium', 'Log in']);
  });

  it('sends a script that cannot end before its time', () => {
    expect(script).toContain('Heron Labs');
    expect(script).not.toMatch(/<\/script|<!--/i);
  });

  it('has nothing to do on a page without data', () => {
    const other = openDocument('<h1>Terms of Use</h1>');
    const before = other.documentElement.outerHTML;
    expect(artificialAnalysis(other, url)).toBe('');
    expect(other.documentElement.outerHTML).toBe(before);
  });
});
