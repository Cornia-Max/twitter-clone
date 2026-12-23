import { describe, expect, it } from 'vitest';
import { asLetter } from './letter';

const body =
  'We chose you because you finish what you start and say out loud what others keep to themselves. The board expects a plan for the next 18 months by the end of January. Nobody will tell you this, but two of us voted for somebody else. They will watch the first quarter closely. Your contract is on its way: it pays 3.5 percent less than your predecessor had, and more in shares. Come to me before you come to the press.';

describe('a letter that arrived as one block', () => {
  it('gets its greeting, paragraphs and name back', () => {
    const lines = asLetter(`Dear Alex, ${body} Best regards, Margaret Hale`, 'Margaret Hale').split('\n\n');
    expect(lines[0]).toBe('Dear Alex,');
    expect(lines.at(-1)).toBe('Best regards,\nMargaret Hale');
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.slice(1, -1).join(' ')).toBe(body);
  });

  it('leaves alone what was set by its writer, and short notes', () => {
    const set = `Dear Alex,\n\n${body}`;
    expect(asLetter(set, 'Margaret Hale')).toBe(set);
    expect(asLetter('Alex, call me. Margaret', 'Margaret Hale')).toBe('Alex, call me. Margaret');
  });
});
