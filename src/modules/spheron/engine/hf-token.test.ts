import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '@/modules/runtime/shell/host/login';
import { hideTokens, edited, keepToken, tokenIn, withToken } from './hf-token';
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

  it('leaves the lines about the token alone that the script itself has', () => {
    const script = `#!/bin/bash\r\nif [[ -n "\${1:-}" ]]; then\r\n  export HF_TOKEN="$1"\r\nfi\r\nexport HF_TOKEN=${B}\n`;
    expect(tokenIn(script)).toBe('');
    const filled = withToken(script, A);
    expect(filled).toContain('  export HF_TOKEN="$1"');
    expect(tokenIn(filled)).toBe(A);
    expect(withToken(filled, '')).toBe(script);
  });

  it('is not shown again', () => expect(hideTokens(withToken('', A))).toContain('HF_TOKEN=hf_...aaaa'));
});

describe('/etc/environment', () => {
  it('is read the way pam_env does', () =>
    expect(
      parseEnvironment('PATH="/usr/bin:/bin"\nexport HF_TOKEN=hf_x\n# a comment\nA=\'b c\'\n nonsense')
    ).toEqual({ PATH: '/usr/bin:/bin', HF_TOKEN: 'hf_x', A: 'b c' }));
});

it('goes along when another script takes the place of the one in the form', () => {
  const token = `hf_${'k'.repeat(34)}`;
  const before = withToken('#!/bin/bash\necho a\n', token);
  expect(tokenIn(keepToken('#!/bin/bash\npython train.py\n', before))).toBe(token);
  expect(keepToken('', before)).toBe(withToken('', token));
  const own = `#!/bin/bash\nexport HF_TOKEN="hf_${'z'.repeat(34)}"\n`;
  expect(keepToken(own, before)).toBe(own);
  expect(keepToken('#!/bin/bash\nls\n', '#!/bin/bash\n')).toBe('#!/bin/bash\nls\n');
});

it('stays when a script is put over it without a word from the keyboard, and goes when somebody takes it out', () => {
  const token = `hf_${'k'.repeat(34)}`;
  const before = withToken('#!/bin/bash\necho a\n', token);
  const mine = '#!/bin/bash\nset -e\npython3 train.py\n';
  expect(tokenIn(edited(mine, before))).toBe(token);
  expect(tokenIn(edited('bash /root/corx_all.sh', before))).toBe(token);
  expect(edited('#!/bin/bash\necho a\n', before)).toBe('#!/bin/bash\necho a\n');
  expect(edited(before.replace(token, token.slice(0, -1)), before)).not.toContain(token);
  expect(edited('', before)).toBe('');
  expect(tokenIn(edited(mine, '', token))).toBe(token);
  expect(edited('#', '', token)).toBe('#');
});
