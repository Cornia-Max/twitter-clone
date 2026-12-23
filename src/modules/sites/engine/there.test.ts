import { describe, expect, it } from 'vitest';
import { isMissing, readPage } from './there';

const page = (title: string, lines: string[], more: object = {}): string =>
  `<html><head><script data-info='${JSON.stringify({ title, ...more })}'></script></head><body>${lines
    .map((line) => `<p>${line}</p>`)
    .join('')}</body></html>`;
const HOME = [
  'Products',
  'Research',
  'Start now',
  'Chat with it for free',
  'API',
  'Jobs',
  'Imprint',
  'Privacy'
];

describe('a page the real site does not have', () => {
  const home = readPage(page('Lab', HOME));
  it('is known by the front page that comes in its place', () => {
    expect(isMissing(readPage(page('Lab', HOME)), home)).toBe(true);
    expect(isMissing(readPage(page('Pricing | Lab', HOME)), home)).toBe(false);
    expect(isMissing(readPage(page('Lab', [...HOME, 'A', 'BB', 'CC', 'DD', 'EE'])), home)).toBe(false);
  });
  it('is known by what the site says about it', () => {
    expect(isMissing(readPage(page('Lab', ['Anything at all'], { missing: true })), home)).toBe(true);
    expect(isMissing(readPage(page('404: This page could not be found.', [])), home)).toBe(true);
  });
  it('is not one that merely cannot be shown', () => {
    expect(isMissing(readPage(page('Lab', [], { error: 'needs-js' })), home)).toBe(false);
    expect(isMissing(readPage(page('Lab', [])), home)).toBe(false);
  });
});
