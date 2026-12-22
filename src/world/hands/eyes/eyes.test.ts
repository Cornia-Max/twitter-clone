import { describe, expect, it } from 'vitest';
import { covers } from './paint';
import { deviceOf } from './device';
import { addressOf } from './tools';

describe('addressOf', () => {
  it('opens addresses and searches for everything else', () => {
    expect(addressOf('huggingface.co/openai/whisper-large-v3')).toBe(
      'https://huggingface.co/openai/whisper-large-v3'
    );
    expect(addressOf(' <https://x.com/karpathy> ')).toBe('https://x.com/karpathy');
    expect(addressOf('localhost')).toContain('google.com/search?q=localhost');
    expect(addressOf('why is my loss nan')).toBe('https://www.google.com/search?q=why+is+my+loss+nan');
    expect(addressOf('is node.js fast?')).toContain('/search?q=');
  });
});

describe('deviceOf', () => {
  it('belongs to a person and stays the same', () => {
    const maya = { id: 'actor_maya', traits: undefined } as unknown as Parameters<typeof deviceOf>[0];
    expect(deviceOf(maya)).toEqual(deviceOf(maya));
  });
  it('gives different people different windows', () => {
    const looks = Array.from({ length: 40 }, (_, i) =>
      deviceOf({ id: `actor_${i}`, traits: undefined } as unknown as Parameters<typeof deviceOf>[0])
    );
    expect(new Set(looks.map(({ terminal }) => terminal)).size).toBe(3);
    expect(new Set(looks.map(({ dark }) => dark)).size).toBe(2);
  });
});

describe('covers', () => {
  it('knows which file of a typeface has the letters of a page', () => {
    expect(covers('U+0000-00FF, U+0131', 'Hello')).toBe(true);
    expect(covers('U+0400-045F', 'Hello')).toBe(false);
    expect(covers('U+4??', 'Привет')).toBe(true);
    expect(covers('', 'Hello')).toBe(true);
  });
});
