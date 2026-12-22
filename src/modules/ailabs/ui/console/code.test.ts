import { describe, expect, it } from 'vitest';
import { codeFor } from './code';
import { pageOf, PATHS, pathTo } from './vendor';
import type { LabModel } from '@/contracts/race';
import type { Vendor } from '../../engine/dev/orgs';

const model = { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6' } as LabModel;
const ask = {
  model,
  system: "Don't guess",
  turns: [
    { role: 'user' as const, content: "What's 2 + 2?" },
    { role: 'assistant' as const, content: '' }
  ],
  maxTokens: 512
};

describe('console', () => {
  it('writes a cURL command whose body survives the shell', () => {
    for (const vendor of ['anthropic', 'openai', 'google'] as Vendor[]) {
      const body = /-d '([\s\S]*)'\n$/.exec(codeFor(vendor, 'curl', ask))?.[1].replace(/'\\''/g, "'") ?? '';
      const text = JSON.stringify(JSON.parse(body));
      expect(text).toContain("What's 2 + 2?");
      expect(text).toContain("Don't guess");
      expect(text).toContain('512');
    }
  });

  it('names the model as the API does and leaves empty messages out', () => {
    const code = codeFor('anthropic', 'python', ask);
    expect(code).toContain('model="claude-opus-5-6"');
    expect(code).not.toContain('assistant');
  });

  it('finds every page again under its own address', () => {
    for (const vendor of Object.keys(PATHS) as Vendor[])
      for (const page of Object.keys(PATHS[vendor]) as (keyof (typeof PATHS)[Vendor])[])
        expect(pageOf(vendor, `${pathTo(vendor, page)}?tab=1`)).toBe(page);
    expect(pageOf('anthropic', '/nowhere')).toBe('home');
  });
});
