import { dirname } from '@/kernel/vfs';
import { Fatal, options } from '../host/proc';
import type { Proc } from '../host/proc';

/* The tokens `hf auth login` has saved on a machine, in the file huggingface_hub reads too. */

export const tokenPath = (p: Proc): string => `${p.env.HF_HOME ?? `${p.host.home}/.cache/huggingface`}/token`;
const storePath = (p: Proc): string => `${dirname(tokenPath(p))}/stored_tokens`;
const fromEnv = (p: Proc): string | undefined => p.env.HF_TOKEN ?? p.env.HUGGING_FACE_HUB_TOKEN;
const active = async (p: Proc): Promise<string> => (await p.fs.readText(tokenPath(p)).catch(() => '')).trim();

async function stored(p: Proc): Promise<Map<string, string>> {
  const text = await p.fs.readText(storePath(p)).catch(() => '');
  return new Map(
    [...text.matchAll(/^\[(.+)\]\s*\n(?:(?!\[).*\n)*?hf_token\s*=\s*(\S+)/gm)].map(([, name, token]) => [
      name,
      token
    ])
  );
}
async function save(p: Proc, path: string, text: string): Promise<void> {
  await p.fs.save(path, text);
  await p.fs.chmod(path, 0o600);
}
const write = (p: Proc, tokens: Map<string, string>): Promise<void> =>
  save(
    p,
    storePath(p),
    [...tokens]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, token]) => `[${name}]\nhf_token = ${token}\n\n`)
      .join('')
  );

/** Remembers a token under its name and makes it the one that is used. */
export async function keepHubToken(p: Proc, name: string, token: string): Promise<void> {
  await write(p, (await stored(p)).set(name, token));
  await save(p, tokenPath(p), token);
}

export async function switchToken(p: Proc, args: string[]): Promise<number> {
  const { opts } = options(
    p,
    '',
    { 'token-name:': 'name', 'add-to-git-credential': 'git' },
    { args, status: 2 }
  );
  const tokens = await stored(p);
  const names = [...tokens.keys()];
  let name = typeof opts.name === 'string' ? opts.name : '';
  if (!name) {
    if (!names.length) {
      p.err('No stored tokens found. Please login first.\n');
      p.line('No token name provided. Aborting.');
      return 0;
    }
    p.line(`? Select a token to switch to:\n${names.map((one, i) => `  ${i + 1}. ${one}`).join('\n')}`);
    while (!name) {
      const said = await p.ask('Choice [1]: ');
      if (said === null) throw new Fatal('\nAborted!', 1, false);
      name = names[said.trim() ? Number(said) - 1 : 0] ?? '';
      if (!name) p.line(`Invalid choice. Enter a number between 1 and ${names.length}.`);
    }
  }
  const token = tokens.get(name);
  if (!token) throw new Fatal(`Error: Access token ${name} not found in ${storePath(p)}`, 1, false);
  await save(p, tokenPath(p), token);
  p.line(`The current active token is: ${name}`);
  if (fromEnv(p) && fromEnv(p) !== token)
    p.err(
      "The environment variable `HF_TOKEN` is set and will override the access token you've just switched to.\n"
    );
  return 0;
}

export async function listTokens(p: Proc): Promise<number> {
  const tokens = await stored(p);
  const now = fromEnv(p) ?? (await active(p));
  if (!tokens.size) {
    p.line(fromEnv(p) ? 'No stored access tokens found.' : 'No access tokens found.');
    if (fromEnv(p)) p.err('Note: Environment variable `HF_TOKEN` is set and is the current active token.\n');
    return 0;
  }
  const wide = Math.max(4, ...[...tokens.keys()].map((name) => name.length));
  p.line(`  ${'name'.padEnd(wide)} token\n- ${'-'.repeat(wide)} -----------`);
  for (const [name, token] of tokens)
    p.line(`${token === now ? '*' : ' '} ${name.padEnd(wide)} ${token.slice(0, 3)}****${token.slice(-4)}`);
  if (fromEnv(p))
    p.err(
      '\nNote: Environment variable `HF_TOKEN` is set and is the current active token independently from the stored tokens listed above.\n'
    );
  else if (![...tokens.values()].includes(now))
    p.err(
      '\nNote: No active token is set and no environment variable `HF_TOKEN` is found. Use `hf auth login` to log in.\n'
    );
  return 0;
}

export async function logout(p: Proc, args: string[]): Promise<number> {
  const { opts } = options(p, '', { 'token-name:': 'name' }, { args, status: 2 });
  const tokens = await stored(p);
  const now = await active(p);
  if (!tokens.size && !now) {
    p.line('Not logged in!');
    return 0;
  }
  if (typeof opts.name === 'string') {
    const token = tokens.get(opts.name);
    if (token) {
      tokens.delete(opts.name);
      await write(p, tokens);
      if (token === now) {
        p.err(`Active token '${opts.name}' has been deleted.\n`);
        await p.fs.rm(tokenPath(p));
      }
    }
    p.line(`Successfully logged out from access token: ${opts.name}.`);
  } else {
    for (const path of [tokenPath(p), storePath(p)]) if (await p.fs.exists(path)) await p.fs.rm(path);
    p.line('Successfully logged out from all access tokens.');
  }
  if (fromEnv(p))
    throw new Fatal(
      'OSError: Token has been deleted from your machine but you are still logged in.\nTo log out, you must clear out both `HF_TOKEN` and `HUGGING_FACE_HUB_TOKEN` environment variables.',
      1,
      false
    );
  return 0;
}
