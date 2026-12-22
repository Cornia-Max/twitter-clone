import { Fatal, options } from '../host/proc';
import type { Proc, Program } from '../host/proc';

const ARMOR = /-----BEGIN PGP (PUBLIC KEY BLOCK|SIGNATURE|MESSAGE)-----([\s\S]*?)-----END PGP \1-----/g;

/** The bytes inside armored text, or null. The checksum line at the end is not part of them. */
export function dearmor(text: string): Uint8Array | null {
  const parts: number[] = [];
  let found = false;
  for (const [, , body] of text.matchAll(ARMOR)) {
    const clean = body
      .replace(/\r/g, '')
      .replace(/^\n?(?:[A-Za-z-]+: .*\n)*\n/, '')
      .replace(/\n=[A-Za-z0-9+/]{4}\n?$/, '')
      .replace(/\s+/g, '');
    try {
      for (const c of atob(clean)) parts.push(c.charCodeAt(0));
      found = true;
    } catch {
      return null;
    }
  }
  return found ? Uint8Array.from(parts) : null;
}
const armor = (data: Uint8Array): string => {
  let crc = 0xb704ce;
  let binary = '';
  for (const byte of data) {
    binary += String.fromCharCode(byte);
    crc ^= byte << 16;
    for (let i = 0; i < 8; i++) crc = (crc << 1) ^ (crc & 0x800000 ? 0x1864cfb : 0);
  }
  const sum = btoa(String.fromCharCode((crc >> 16) & 255, (crc >> 8) & 255, crc & 255));
  return `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${(btoa(binary).match(/.{1,64}/g) ?? []).join('\n')}\n=${sum}\n-----END PGP PUBLIC KEY BLOCK-----\n`;
};

/** Names and fingerprints of the keys in a binary keyring: version 4 public key packets and the user ids after them. */
async function keysIn(data: Uint8Array): Promise<{ id: string; users: string[]; created: string }[]> {
  const out: { id: string; users: string[]; created: string }[] = [];
  for (let at = 0; at < data.length;) {
    const head = data[at++];
    if (!(head & 0x80)) break;
    let tag: number;
    let size: number;
    if (head & 0x40) {
      tag = head & 0x3f;
      const first = data[at++];
      if (first < 192) size = first;
      else if (first < 224) size = ((first - 192) << 8) + data[at++] + 192;
      else {
        size = ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0;
        at += 4;
      }
    } else {
      tag = (head >> 2) & 15;
      const width = [1, 2, 4, 0][head & 3];
      size = width ? 0 : data.length - at;
      for (let i = 0; i < width; i++) size = size * 256 + data[at++];
    }
    const body = data.subarray(at, at + size);
    at += size;
    if (tag === 6 && body[0] === 4) {
      const print = new Uint8Array(
        await crypto.subtle.digest('SHA-1', Uint8Array.from([0x99, size >> 8, size & 255, ...body]))
      );
      const made = ((body[1] << 24) | (body[2] << 16) | (body[3] << 8) | body[4]) >>> 0;
      out.push({
        id: [...print]
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase(),
        users: [],
        created: new Date(made * 1000).toISOString().slice(0, 10)
      });
    } else if (tag === 13) out.at(-1)?.users.push(new TextDecoder().decode(body));
  }
  return out;
}

export const gpg: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'o:aKkqvdeur:c',
    {
      'output:': 'o',
      dearmor: 'dearmor',
      dearmour: 'dearmor',
      enarmor: 'enarmor',
      armor: 'a',
      import: 'import',
      export: 'export',
      batch: 'batch',
      yes: 'yes',
      no: 'no',
      quiet: 'q',
      verbose: 'v',
      'no-tty': 'x',
      'homedir:': 'home',
      'no-default-keyring': 'nodefault',
      'keyring:': 'ring',
      'primary-keyring:': 'ring',
      'keyserver:': 'server',
      'keyserver-options:': 'x',
      'recv-keys': 'recv',
      'receive-keys': 'recv',
      'list-keys': 'k',
      'list-secret-keys': 'K',
      'show-keys': 'show',
      fingerprint: 'k',
      'with-fingerprint': 'x',
      'import-options:': 'x',
      'trust-model:': 'x',
      verify: 'verify',
      'no-permission-warning': 'x',
      'with-colons': 'colons',
      version: 'version'
    },
    { status: 2 }
  );
  const { fs } = p;
  if (opts.version)
    return p.line(
      'gpg (GnuPG) 2.4.4\nlibgcrypt 1.10.3\nCopyright (C) 2024 g10 Code GmbH\nLicense GNU GPL-3.0-or-later <https://gnu.org/licenses/gpl.html>\nThis is free software: you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.'
    );
  const home = typeof opts.home === 'string' ? p.path(opts.home) : `${p.env.HOME ?? p.host.home}/.gnupg`;
  const ring =
    typeof opts.ring === 'string'
      ? opts.ring.includes('/')
        ? p.path(opts.ring)
        : `${home}/${opts.ring}`
      : `${home}/pubring.kbx`;
  const input = async (): Promise<Uint8Array> =>
    rest[0] && rest[0] !== '-'
      ? fs.read(p.path(rest[0])).catch(() => {
          throw new Fatal(`gpg: can't open '${rest[0]}': No such file or directory`, 2, false);
        })
      : p.stdin.bytes();
  const output = async (data: Uint8Array | string): Promise<number> => {
    if (typeof opts.o !== 'string' || opts.o === '-') {
      p.out(data);
      return 0;
    }
    const path = p.path(opts.o);
    if ((await fs.exists(path)) && !opts.yes) {
      if (opts.batch || !p.tty)
        throw new Fatal(
          opts.batch
            ? `gpg: dearmoring failed: File exists`
            : `gpg: cannot open '/dev/tty': No such device or address`,
          2,
          false
        );
      const answer = await p.ask(`File '${opts.o}' exists. Overwrite? (y/N) `);
      if (!/^y/i.test(answer ?? '')) throw new Fatal('gpg: signal Interrupt caught ... exiting', 2, false);
    }
    try {
      await fs.write(path, data);
    } catch (error) {
      const why =
        (error as { code?: string }).code === 'EACCES' ? 'Permission denied' : 'No such file or directory';
      throw new Fatal(`gpg: can't create '${opts.o}': ${why}\ngpg: dearmoring failed: ${why}`, 2, false);
    }
    return 0;
  };
  if (opts.dearmor) {
    const data = await input();
    const bytes = dearmor(new TextDecoder().decode(data));
    if (!bytes) {
      if (typeof opts.o === 'string') await output('');
      throw new Fatal('gpg: no valid OpenPGP data found.', 2, false);
    }
    return output(bytes);
  }
  if (opts.enarmor) return output(armor(await input()));
  const load = async (): Promise<Uint8Array> => {
    const data = await input();
    return dearmor(new TextDecoder().decode(data)) ?? data;
  };
  if (opts.import) {
    const data = await load();
    const keys = await keysIn(data);
    if (!keys.length)
      throw new Fatal('gpg: no valid OpenPGP data found.\ngpg: Total number processed: 0', 2, false);
    if (!(await fs.exists(ring))) p.err(`gpg: keybox '${ring}' created\n`);
    const before = await fs.read(ring).catch(() => new Uint8Array());
    const joined = new Uint8Array(before.length + data.length);
    joined.set(before);
    joined.set(data, before.length);
    await fs.save(ring, joined);
    for (const key of keys)
      p.err(`gpg: key ${key.id.slice(-16)}: public key "${key.users[0] ?? ''}" imported\n`);
    p.err(`gpg: Total number processed: ${keys.length}\ngpg:               imported: ${keys.length}\n`);
    return 0;
  }
  if (opts.recv) {
    const { lookupDns } = await import('../host/network');
    const server = String(opts.server ?? 'hkps://keys.openpgp.org')
      .replace(/^\w+:\/\//, '')
      .replace(/[:/].*$/, '');
    if (!(await p.race(lookupDns(server, 'A'))))
      throw new Fatal('gpg: keyserver receive failed: Server indicated a failure', 2, false);
    throw new Fatal('gpg: keyserver receive failed: No keyserver available', 2, false);
  }
  if (opts.show || opts.k || opts.K) {
    const data = opts.show ? await load() : await fs.read(ring).catch(() => new Uint8Array());
    if (opts.K) return 0;
    const keys = await keysIn(data);
    if (!opts.show && keys.length) p.line(`${ring}\n${'-'.repeat(ring.length)}`);
    for (const key of keys)
      p.line(
        opts.colons
          ? `pub:-:4096:1:${key.id.slice(-16)}:::::::\nfpr:::::::::${key.id}:\n${key.users.map((u) => `uid:-::::::::${u}:`).join('\n')}`
          : `pub   rsa4096 ${key.created} [SCEA]\n      ${key.id}\n${key.users.map((u) => `uid           [ unknown] ${u}`).join('\n')}\n`
      );
    return 0;
  }
  if (opts.export)
    return output(
      opts.a
        ? armor(await fs.read(ring).catch(() => new Uint8Array()))
        : await fs.read(ring).catch(() => new Uint8Array())
    );
  if (opts.verify) {
    await input();
    throw new Fatal(
      `gpg: Signature made by a key this machine does not have\ngpg: Can't check signature: No public key`,
      2,
      false
    );
  }
  p.err(
    'gpg: WARNING: no command supplied.  Trying to guess what you mean ...\ngpg: Go ahead and type your message ...\n'
  );
  await p.stdin.text();
  throw new Fatal('gpg: processing message failed: eof', 2, false);
};
export const gpgconf: Program = (p: Proc) =>
  p.args.includes('--kill')
    ? 0
    : p.line('gpg:OpenPGP:/usr/bin/gpg\ngpg-agent:Private Keys:/usr/bin/gpg-agent');
