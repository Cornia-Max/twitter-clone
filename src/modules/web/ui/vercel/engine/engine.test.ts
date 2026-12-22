import { describe, expect, it } from 'vitest';
import { keyProblem, looksLikeEnv, parseEnv } from './env';
import { addUp, exhausted, onDemandCents, overageCents, warningFor, weigh } from './usage';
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
    expect(weigh(project, { visitors: 10, pageviews: 15, signups: 0 })).toMatchObject({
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
  it('warns before the limit on Hobby, and at each step of the bill on Pro', () => {
    const none = { transfer: 0, requests: 0, invocations: 0, builds: 0 };
    expect(warningFor('hobby', { ...none, transfer: 74e9 })).toBeUndefined();
    expect(warningFor('hobby', { ...none, transfer: 75e9 })?.text).toContain('75% of the 100 GB');
    expect(warningFor('pro', { ...none, transfer: 1_100e9 })).toBeUndefined();
    expect(warningFor('pro', { ...none, transfer: 1_140e9 })?.id).toBe('pro:credit');
    expect(warningFor('pro', { ...none, transfer: 1_900e9 })?.text).toContain('$115.00 of your $200.00');
    expect(warningFor('pro', { ...none, transfer: 9_000e9 })?.id).toBe('pro:1');
  });
  it('finds the limit a free account has reached', () => {
    expect(exhausted({ transfer: 0, requests: 999_999, invocations: 0, builds: 0 })).toBeUndefined();
    expect(exhausted({ transfer: 0, requests: 1_000_000, invocations: 0, builds: 0 })?.id).toBe('requests');
  });
});
