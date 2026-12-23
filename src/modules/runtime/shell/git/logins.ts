import { KEYRING } from '@/contracts/runtime';
import type { Proc } from '../host/proc';

/** What git finds without asking: the lines of `credential.helper store`, then those the machine keeps itself. */
export async function savedLogins(p: Proc): Promise<string[]> {
  const files = await Promise.all(
    [`${p.env.HOME || p.host.home}/.git-credentials`, KEYRING].map((path) =>
      p.fs.readText(path).catch(() => '')
    )
  );
  return files.flatMap((text) => text.split('\n')).filter(Boolean);
}
