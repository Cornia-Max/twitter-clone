import { describe, expect, it } from 'vitest';
import { keyProblem, looksLikeEnv, parseEnv } from './env';
import { addUp, exhausted, onDemandCents, overageCents, weigh } from './usage';
import type { HostingProject } from '@/contracts/web';

describe('.env', () => {
  it('reads quotes, comments, exports and several lines', () => {
    const text = `# keys\nexport STRIPE_KEY=sk_test_1 # test\nTITLE="My \\"site\\"\\nline two"\nRAW='a # b'\nPEM="-----BEGIN\nabc\n-----END"\nEMPTY=\n`;
    expect(parseEnv(text)).toEqual([
      { key: 'STRIPE_KEY', value: 'sk_test_1' },
      { key: 'TITLE', value: 'My "site"\nline two' },
      { key: 'RAW', value: 'a # b' },
      { key: 'PEM', value: '-----BEGIN\nabc\n-----END' },
      { key: 'EMPTY', value: '' }
    ]);
  });
  it('lets the last of two equal names win and keeps = in values', () => {
    expect(parseEnv('A=1\nA=x=y==')).toEqual([{ key: 'A', value: 'x=y==' }]);
  });
  it('tells a pasted file from a pasted name', () => {
    expect(looksLikeEnv('OPENAI_API_KEY')).toBe(false);
    expect(looksLikeEnv('OPENAI_API_KEY=1')).toBe(true);
  });
  it('refuses names a build could not use', () => {
    expect(keyProblem('OPENAI_API_KEY')).toBeNull();
    expect(keyProblem('')).toMatch(/required/);
    expect(keyProblem('1A')).toMatch(/number/);
    expect(keyProblem('A-B')).toMatch(/invalid/);
    expect(keyProblem('AWS_REGION')).toMatch(/reserved/);
  });
});

const project = {
  productionId: 'd',
  deployments: [{ id: 'd', output: { files: 4, bytes: 400_000, functions: [] } }]
} as unknown as HostingProject;

describe('usage', () => {
  it('weighs first visits with all files and later pages with few', () => {
    expect(weigh(project, { visitors: 10, pageviews: 15 })).toMatchObject({
      requests: 10 * 4 + 5 * 2,
      transfer: 50 * 100_000
    });
  });
  it('charges only what the monthly credit does not cover', () => {
    const used = { transfer: 1_100e9, requests: 12_000_000, invocations: 0, builds: 0 };
    expect(onDemandCents(used)).toBe(1500 + 400);
    expect(overageCents(used)).toBe(0);
    expect(overageCents(addUp([used, { transfer: 100e9, requests: 0, invocations: 0, builds: 0 }]))).toBe(
      1400
    );
  });
  it('finds the limit a free account has reached', () => {
    expect(exhausted({ transfer: 0, requests: 999_999, invocations: 0, builds: 0 })).toBeUndefined();
    expect(exhausted({ transfer: 0, requests: 1_000_000, invocations: 0, builds: 0 })?.id).toBe('requests');
  });
});
