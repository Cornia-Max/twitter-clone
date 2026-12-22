import { describe, expect, it } from 'vitest';
import { parseStartup, startupFile, toCloudConfig } from './startup';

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

  it('runs as one file, with the shell the operator uses', () => {
    const config = parseStartup('A=1\necho $A');
    expect(startupFile(config, 'spheron-ai')).toBe('#!/bin/sh\nA=1\necho $A');
    expect(startupFile(config, 'data-crunch')).toBe('#!/bin/bash\nset -e\nA=1\necho $A');
  });

  it('keeps every line of what comes in through the API', () => {
    const config = {
      packages: ['git'],
      runcmd: ["echo 'a: b'", 'cat > /etc/motd <<EOF\nhello\n\n  there\nEOF']
    };
    expect(parseStartup(toCloudConfig(config))).toEqual(config);
  });
});
