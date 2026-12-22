import { dirname } from '@/kernel/vfs';
import { Fatal, options } from '../../host/proc';
import { toBase64 } from '../text';
import { fromHome } from './config';
import { reason } from '../../host/errors';
import {
  fingerprint,
  generateKey,
  keyBits,
  parsePublic,
  publicLine,
  randomart,
  readPrivate,
  typeName,
  writePrivate
} from './keys';
import { findMachine, isAddress, isLocal, resolveHost } from '../../host/network';
import { hostKeyOf } from './connect';
import type { KeyType, SshKey } from './keys';
import type { Proc, Program } from '../../host/proc';

/** ssh-keygen -R: forgets a machine, for instance one whose address now belongs to another. */
async function forget(p: Proc, name: string, file: string): Promise<number> {
  const text = await p.fs.readText(file).catch(() => null);
  if (text === null) throw new Fatal(`Cannot stat ${file}: No such file or directory`, 255, false);
  const lines = text.split('\n').filter(Boolean);
  const named = (line: string): boolean => line.split(' ')[0].split(',').includes(name);
  const found = lines.flatMap((line, i) => (named(line) ? [i + 1] : []));
  if (!found.length) throw new Fatal(`Host ${name} not found in ${file}`, 1, false);
  await p.fs.write(`${file}.old`, text);
  await p.fs.write(
    file,
    lines
      .filter((l) => !named(l))
      .map((l) => `${l}\n`)
      .join('')
  );
  p.line(
    `${found.map((n) => `# Host ${name} found: line ${n}`).join('\n')}\n${file} updated.\nOriginal contents retained as ${file}.old`
  );
  return 0;
}

async function askNew(p: Proc, first: string): Promise<string> {
  for (;;) {
    const one = (await p.ask(first, { secret: true })) ?? '';
    const two = (await p.ask('Enter same passphrase again: ', { secret: true })) ?? '';
    if (one === two && one.length && one.length < 5)
      p.line('Passphrase is too short (minimum five characters).  Try again.');
    else if (one === two) return one;
    else p.line('Passphrases do not match.  Try again.');
  }
}

async function unlock(p: Proc, path: string, given?: string | true): Promise<SshKey> {
  const text = await p.fs.readText(path).catch((error: unknown) => {
    throw new Fatal(`${path}: ${reason(error)}`, 255, false);
  });
  const file = readPrivate(text);
  if (!file) throw new Fatal(`Load key "${path}": error in libcrypto`, 255, false);
  const key =
    (await file.unlock()) ??
    (await file.unlock(
      typeof given === 'string'
        ? given
        : ((await p.ask(`Enter passphrase for "${path}": `, { secret: true })) ?? '')
    ));
  if (!key)
    throw new Fatal(`Load key "${path}": incorrect passphrase supplied to decrypt private key`, 255, false);
  return key;
}

/** Makes the pair and writes both files; everything ssh-keygen says about it goes to the terminal. */
async function create(
  p: Proc,
  input: { type: KeyType; bits: number; file?: string; phrase?: string; comment: string; quiet: boolean }
): Promise<number> {
  const { type, bits, comment, quiet } = input;
  if (!quiet) p.line(`Generating public/private ${type} key pair.`);
  const standard = `${p.host.home}/.ssh/id_${type}`;
  const typed =
    input.file ?? ((await p.ask(`Enter file in which to save the key (${standard}): `)) ?? '').trim();
  const shown = typed || standard;
  const file = p.path(fromHome(p, shown));
  if (await p.fs.exists(file)) {
    p.line(`${shown} already exists.`);
    if (!/^y/i.test((await p.ask('Overwrite (y/n)? ')) ?? 'n')) return 1;
  }
  const dir = dirname(file);
  if (!(await p.fs.exists(dir))) {
    if (dir !== `${p.host.home}/.ssh`)
      throw new Fatal(`Saving key "${shown}" failed: No such file or directory`, 1, false);
    await p.fs.mkdir(dir, { parents: true });
    await p.fs.chmod(dir, 0o700);
    if (!quiet) p.line(`Created directory '${dir}'.`);
  }
  const phrase =
    input.phrase ?? (await askNew(p, `Enter passphrase for "${shown}" (empty for no passphrase): `));
  const key = await p.race(generateKey(type, bits, comment));
  const text = await writePrivate(key, phrase, () => p.sleep(0));
  try {
    await p.fs.write(file, text);
    await p.fs.chmod(file, 0o600);
    await p.fs.write(`${file}.pub`, `${publicLine(key)}\n`);
  } catch (error) {
    throw new Fatal(`Saving key "${shown}" failed: ${reason(error)}`, 1, false);
  }
  if (!quiet)
    p.line(
      `Your identification has been saved in ${shown}\nYour public key has been saved in ${shown}.pub\nThe key fingerprint is:\n${await fingerprint(key.blob)} ${comment}\nThe key's randomart image is:\n${await randomart(key)}`
    );
  return 0;
}

export const sshKeygen: Program = async (p) => {
  const { opts } = options(p, 't:b:C:f:N:lyqR:F:E:P:pcAvo', {});
  const { home } = p.host;
  const text = (name: string): string | undefined =>
    typeof opts[name] === 'string' ? (opts[name] as string) : undefined;
  const hosts = p.path(fromHome(p, text('f') ?? `${home}/.ssh/known_hosts`));
  if (text('R')) return forget(p, text('R') as string, hosts);
  if (text('F')) {
    const lines = (await p.fs.readText(hosts).catch(() => '')).split('\n');
    const at = lines.findIndex((l) =>
      l
        .split(' ')[0]
        .split(',')
        .includes(text('F') as string)
    );
    if (at < 0) return 1;
    return p.line(`# Host ${text('F')} found: line ${at + 1}\n${lines[at]}`);
  }

  const chosen = async (): Promise<string> => {
    if (text('f')) return fromHome(p, text('f') as string);
    const standard = `${home}/.ssh/id_ed25519`;
    return fromHome(
      p,
      ((await p.ask(`Enter file in which the key is (${standard}): `)) ?? '').trim() || standard
    );
  };
  if (opts.l) {
    const file = await chosen();
    const content = await p.textOf(file);
    const locked = readPrivate(content);
    const beside = locked ? parsePublic(await p.fs.readText(`${p.path(file)}.pub`).catch(() => '')) : null;
    const keys = locked
      ? [{ ...locked, comment: beside?.comment ?? '' }]
      : content.split('\n').flatMap((l) => parsePublic(l) ?? []);
    if (!keys.length) throw new Fatal(`${file} is not a public key file.`, 255, false);
    for (const key of keys) {
      p.line(
        `${keyBits(key)} ${await fingerprint(key.blob)} ${key.comment || 'no comment'} (${typeName(key.algorithm)})`
      );
      if (opts.v) p.line(await randomart(key));
    }
    return 0;
  }
  if (opts.y) return p.line(publicLine(await unlock(p, p.path(await chosen()), opts.P)));
  if (opts.p || opts.c) {
    const file = await chosen();
    const path = p.path(file);
    const key = await unlock(p, path, opts.P);
    let phrase = text('N');
    if (opts.c) {
      p.line(key.comment ? `Old comment: ${key.comment}` : 'No existing comment');
      key.comment = text('C') ?? ((await p.ask('New comment: ')) ?? '').trim();
      phrase = text('P') ?? '';
      await p.fs.write(`${path}.pub`, `${publicLine(key)}\n`);
    } else {
      if (key.comment) p.line(`Key has comment '${key.comment}'`);
      phrase ??= await askNew(p, 'Enter new passphrase (empty for no passphrase): ');
    }
    await p.fs.write(path, await writePrivate(key, phrase, () => p.sleep(0)));
    await p.fs.chmod(path, 0o600);
    return p.line(
      opts.c
        ? `Comment '${key.comment}' applied`
        : 'Your identification has been saved with the new passphrase.'
    );
  }

  const type = text('t') ?? 'ed25519';
  if (!/^(ed25519|rsa|ecdsa)$/.test(type)) throw new Fatal(`unknown key type ${type}`, 255, false);
  const bits = Number(text('b') ?? (type === 'rsa' ? 3072 : 256));
  if (type === 'rsa' && !(bits >= 1024 && bits <= 16_384 && bits % 8 === 0))
    throw new Fatal(
      bits < 1024 ? 'Invalid RSA key length: minimum is 1024 bits' : 'Invalid RSA key length',
      255,
      false
    );
  if (type === 'ecdsa' && ![256, 384, 521].includes(bits))
    throw new Fatal('Invalid ECDSA key length: valid lengths are 256, 384 or 521 bits', 255, false);
  return create(p, {
    type: type as KeyType,
    bits,
    file: text('f'),
    phrase: text('N'),
    comment: text('C') ?? `${p.host.user}@${p.host.name}`,
    quiet: Boolean(opts.q)
  });
};

/** Asks machines for their public keys, mostly to put them into known_hosts before the first login. */
export const sshKeyscan: Program = async (p) => {
  const { opts, rest } = options(p, '46cDHqvO:p:T:t:f:');
  const port = Number(opts.p ?? 22);
  const names = [
    ...rest.flatMap((r) => r.split(',')),
    ...(typeof opts.f === 'string'
      ? (await p.textOf(opts.f)).split('\n').flatMap((l) => l.trim().split(/\s+/)[0] || [])
      : [])
  ];
  if (!names.length)
    throw new Fatal(
      'usage: ssh-keyscan [-46cDHqv] [-f file] [-O option] [-p port] [-T timeout]\n                   [-t type] [host | addrlist namelist]',
      1,
      false
    );
  for (const name of names) {
    const machine = findMachine(name, port);
    const address = isAddress(name) ? name : await p.race(resolveHost(p.host, name));
    if (!address) {
      p.err(`getaddrinfo ${name}: Name or service not known\n`);
      continue;
    }
    if (!machine) {
      if (isLocal(name)) continue;
      // Other people's servers cannot be asked from a browser, and a made-up key would be worse than none.
      await p.sleep(Number(opts.T ?? 5) * 1000);
      continue;
    }
    if (typeof opts.t === 'string' && !opts.t.split(',').includes('ed25519')) continue;
    const label = port === 22 ? name : `[${name}]:${port}`;
    if (!opts.q) p.err(`# ${label} SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.14\n`);
    p.line(`${label} ssh-ed25519 ${toBase64(await hostKeyOf(machine.id))}`);
  }
};
