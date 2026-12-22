import { describe, expect, it } from 'vitest';
import { excerpt, parseStartup, toCloudConfig, userData } from './startup';

describe('startup scripts', () => {
  it('takes the non-empty lines of a script and drops comments', () => {
    expect(parseStartup('#!/bin/bash\n\n# prepare\n  apt-get update\npip install torch\n').runcmd).toEqual([
      'apt-get update',
      'pip install torch'
    ]);
  });

  it('reads packages and runcmd of a cloud-config, and nothing else', () => {
    const text = `#cloud-config
users:
  - name: me
packages:
  - git
  - "htop"
runcmd:
  - echo "hello: world"
  - [mkdir, -p, /workspace/data]
  - |
    cd /workspace
    git clone https://github.com/karpathy/nanoGPT
  - nvidia-smi
`;
    expect(parseStartup(text)).toMatchObject({
      packages: ['git', 'htop'],
      runcmd: [
        'echo "hello: world"',
        'mkdir -p /workspace/data',
        'cd /workspace\ngit clone https://github.com/karpathy/nanoGPT',
        'nvidia-smi'
      ]
    });
  });

  it('gives the machine the text as it is', () => {
    const script = '#!/bin/bash\n# a comment\n  cat > /etc/x <<EOF\n    indented\n\nEOF\r\n';
    expect(userData(script)).toBe(script);
    expect(userData('#cloud-config\npackages: [git]')).toBe('#cloud-config\npackages: [git]');
    expect(userData('A=1\necho $A')).toBe('#!/bin/bash\nA=1\necho $A');
  });

  it('keeps long scripts out of the record of the machine', () => {
    const long = `#!/bin/bash\n${'echo hello\n'.repeat(90_000)}`;
    expect(excerpt(long).length).toBeLessThan(5000);
    expect(excerpt(long)).toContain('more characters');
    expect(excerpt('#!/bin/bash\nls')).toBe('#!/bin/bash\nls');
  });

  it('keeps every line of what comes in through the API', () => {
    const config = {
      packages: ['git'],
      runcmd: ["echo 'a: b'", 'cat > /etc/motd <<EOF\nhello\n\n  there\nEOF']
    };
    expect(parseStartup(toCloudConfig(config))).toEqual(config);
  });
});
