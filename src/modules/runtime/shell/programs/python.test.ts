import { expect, it } from 'vitest';
import { testShell } from '../harness';

it('torchrun reads its own options in both spellings and leaves those of the script alone', async () => {
  const { $ } = testShell();
  await $(`mkdir -p /opt/bin; printf '#!/bin/sh\\necho "$WORLD_SIZE" "$@"\\n' > /opt/bin/python3`);
  await $('chmod +x /opt/bin/python3; touch train.py');
  for (const option of ['--nproc_per_node=1', '--nproc-per-node 1', '--nproc_per_node 1'])
    expect(
      (await $(`PATH=/opt/bin:$PATH torchrun --standalone ${option} train.py --eval_iters=5 --a-b`)).out
    ).toBe('1 train.py --eval_iters=5 --a-b\n');
  expect((await $('torchrun --nope train.py')).status).toBe(2);
});
