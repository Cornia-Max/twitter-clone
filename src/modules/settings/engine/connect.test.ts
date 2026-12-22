import { describe, expect, it } from 'vitest';
import { explain, keyMistake, maskKey } from './connect';

describe('keyMistake', () => {
  it('catches what can be seen without asking Anthropic', () => {
    expect(keyMistake('  ')).toMatch(/Paste/);
    expect(keyMistake('sk-proj-123')).toMatch(/start with sk-ant-/);
    expect(keyMistake('sk-ant-admin01-abc')).toMatch(/admin key/);
    expect(keyMistake('sk-ant-api03-ab cd')).toMatch(/space/);
    expect(keyMistake(' sk-ant-api03-abcd\n')).toBeNull();
  });
});

describe('maskKey', () => {
  it('never shows more than the end', () => {
    expect(maskKey('sk-ant-api03-secretsecretWXYZ')).toBe('sk-ant-\u2026WXYZ');
    expect(maskKey('')).toBe('');
  });
});

describe('explain', () => {
  it('sends people without credit to billing, not back to the key', () => {
    expect(explain('no_credit').link?.url).toContain('billing');
    expect(explain('network', 'overloaded').text).toBe('overloaded');
    expect(explain('network', '529 {"type":"error","error":{"message":"Overloaded"}}').text).toBe(
      'Overloaded'
    );
  });
});
