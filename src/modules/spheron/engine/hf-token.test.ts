import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '@/modules/runtime/shell/host/login';
import { hideTokens, tokenIn, withToken } from './hf-token';
import { parseStartup } from './startup';

const A = `hf_${'a'.repeat(34)}`;
const B = `hf_${'b'.repeat(34)}`;
const lines = (token: string): string[] => [
  `export HF_TOKEN=${token}`,
  'echo "HF_TOKEN=$HF_TOKEN" >> /etc/environment'
];

describe('a Hugging Face token in the startup script', () => {
  it('makes a script of its own, and leaves nothing behind', () => {
    const script = withToken('', A);
    expect(parseStartup(script).runcmd).toEqual(lines(A));
    expect(tokenIn(script)).toBe(A);
    expect(withToken(script, '')).toBe('');
  });

  it('goes in front of what a script does, once', () => {
    const script = '#!/bin/bash\npip install trl\npython train.py\n';
    const twice = withToken(withToken(script, A), B);
    expect(parseStartup(twice).runcmd).toEqual([...lines(B), 'pip install trl', 'python train.py']);
    expect(withToken(twice, '')).toBe(script);
  });

  it('is the first command of a cloud-config', () => {
    const config = '#cloud-config\npackages:\n  - git\n\nruncmd:\n  - nvidia-smi';
    const { packages, runcmd } = parseStartup(withToken(config, A));
    expect(packages).toEqual(['git']);
    expect(runcmd).toEqual([...lines(A), 'nvidia-smi']);
    expect(parseStartup(withToken('#cloud-config\npackages:\n  - git', A)).runcmd).toEqual(lines(A));
  });

  it('is not shown again', () => expect(hideTokens(withToken('', A))).toContain('HF_TOKEN=hf_...aaaa'));
});

describe('/etc/environment', () => {
  it('is read the way pam_env does', () =>
    expect(
      parseEnvironment('PATH="/usr/bin:/bin"\nexport HF_TOKEN=hf_x\n# a comment\nA=\'b c\'\n nonsense')
    ).toEqual({ PATH: '/usr/bin:/bin', HF_TOKEN: 'hf_x', A: 'b c' }));
});
