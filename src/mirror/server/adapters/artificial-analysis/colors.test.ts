import { describe, expect, it } from 'vitest';
import { lighter, secondTone, textOn } from './colors';

describe('colours', () => {
  it('get lighter by points of lightness, up to white', () => {
    expect(lighter('#cc785c', 0)).toBe('#cc785c');
    expect(lighter('#000000', 50)).toBe('#808080');
    expect(lighter('#f00', 25)).toBe('#ff8080');
    expect(lighter('#cc785c', 90)).toBe('#ffffff');
  });

  it('carry white text unless that would be too faint', () => {
    expect(['#1f1f1f', '#cc785c', '#f1bf00', '#ffffff'].map(textOn)).toEqual([
      'white',
      'white',
      'black',
      'black'
    ]);
  });

  it('have a second tone for patterns that stands out on dark and on light ones', () => {
    expect(secondTone('#1f1f1f', 'checkered')).toBe(lighter('#1f1f1f', 12));
    expect(secondTone('#f5f5f5', 'checkered')).toBe(lighter('#f5f5f5', -3));
  });

  it('are grey where the page has none', () => {
    expect(lighter('', 0)).toBe('#808080');
  });
});
