import { concat, toBytes, toText } from '../../host/streams';
import { fromBase64, toBase64 } from '../text';
import { bcryptPbkdf } from './bcrypt-pbkdf';

/* Real key pairs in the file formats of OpenSSH: what ssh-keygen writes here works in any other ssh, and the other way round. */

export type KeyType = 'ed25519' | 'rsa' | 'ecdsa';
export interface SshKey {
  /** 'ssh-ed25519', 'ssh-rsa', 'ecdsa-sha2-nistp256', … */
  algorithm: string;
  /** Public key as it travels over the wire; its base64 is the middle of a .pub line. */
  blob: Uint8Array;
  /** Private half: the fields of the key file between the algorithm and the comment. */
  secret: Uint8Array;
  comment: string;
}

const field = (data: string | Uint8Array): Uint8Array => {
  const bytes = toBytes(data);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.length);
  return concat([size, bytes]);
};
/** Big number, big endian, without leading zeros but never looking negative. */
const number = (bytes: Uint8Array): Uint8Array => {
  let from = 0;
  while (from < bytes.length - 1 && !bytes[from]) from++;
  const trimmed = bytes.subarray(from);
  return field(trimmed[0] & 0x80 ? concat([new Uint8Array(1), trimmed]) : trimmed);
};
const uint32 = (n: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
};

class Fields {
  at = 0;
  constructor(readonly bytes: Uint8Array) {}
  uint32(): number {
    if (this.at + 4 > this.bytes.length) throw new Error('truncated');
    const value = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.at, 4).getUint32(0);
    this.at += 4;
    return value;
  }
  next(): Uint8Array {
    const size = this.uint32();
    if (this.at + size > this.bytes.length) throw new Error('truncated');
    this.at += size;
    return this.bytes.subarray(this.at - size, this.at);
  }
}

const fromUrl = (text = ''): Uint8Array => fromBase64(text.replace(/-/g, '+').replace(/_/g, '/'));

export async function generateKey(type: KeyType, bits: number, comment: string): Promise<SshKey> {
  if (type === 'ed25519') {
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const point = fromUrl(jwk.x);
    return {
      algorithm: 'ssh-ed25519',
      blob: concat([field('ssh-ed25519'), field(point)]),
      secret: concat([field(point), field(concat([fromUrl(jwk.d), point]))]),
      comment
    };
  }
  if (type === 'ecdsa') {
    const curve = bits === 521 ? 'P-521' : bits === 384 ? 'P-384' : 'P-256';
    const name = `nistp${curve.slice(2)}`;
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: curve }, true, [
      'sign',
      'verify'
    ]);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const point = concat([new Uint8Array([4]), fromUrl(jwk.x), fromUrl(jwk.y)]);
    const algorithm = `ecdsa-sha2-${name}`;
    return {
      algorithm,
      blob: concat([field(algorithm), field(name), field(point)]),
      secret: concat([field(name), field(point), number(fromUrl(jwk.d))]),
      comment
    };
  }
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: bits,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    true,
    ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const [n, e, d, qi, p, q] = [jwk.n, jwk.e, jwk.d, jwk.qi, jwk.p, jwk.q].map((v) => number(fromUrl(v)));
  return {
    algorithm: 'ssh-rsa',
    blob: concat([field('ssh-rsa'), e, n]),
    secret: concat([n, e, d, qi, p, q]),
    comment
  };
}

export const publicLine = ({
  algorithm,
  blob,
  comment
}: Pick<SshKey, 'algorithm' | 'blob' | 'comment'>): string =>
  `${algorithm} ${toBase64(blob)}${comment ? ` ${comment}` : ''}`;

/** A line of a .pub or authorized_keys file; options in front of the key are skipped. */
export function parsePublic(line: string): Pick<SshKey, 'algorithm' | 'blob' | 'comment'> | null {
  const match = /(?:^|\s)((?:sk-)?(?:ssh|ecdsa)-[\w@.-]+)\s+([A-Za-z0-9+/=]+)(?:\s+(.*))?$/.exec(line.trim());
  if (!match) return null;
  try {
    const blob = fromBase64(match[2]);
    return toText(new Fields(blob).next()) === match[1]
      ? { algorithm: match[1], blob, comment: match[3] ?? '' }
      : null;
  } catch {
    return null;
  }
}

const MAGIC = toBytes('openssh-key-v1\0');
/** OpenSSH's default since 9.4. */
const ROUNDS = 24;

async function cipher(
  data: Uint8Array,
  passphrase: string,
  salt: Uint8Array,
  rounds: number,
  pause?: () => Promise<void>
): Promise<Uint8Array> {
  const material = await bcryptPbkdf(toBytes(passphrase), salt, 48, rounds, pause);
  const key = await crypto.subtle.importKey('raw', material.slice(0, 32), 'AES-CTR', false, ['encrypt']);
  const counter = material.slice(32);
  return new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 128 }, key, data.slice())
  );
}

export async function writePrivate(
  key: SshKey,
  passphrase = '',
  pause?: () => Promise<void>
): Promise<string> {
  const check = crypto.getRandomValues(new Uint8Array(4));
  let inner = concat([check, check, field(key.algorithm), key.secret, field(key.comment)]);
  const size = passphrase ? 16 : 8;
  inner = concat([
    inner,
    Uint8Array.from({ length: (size - (inner.length % size)) % size }, (_, i) => i + 1)
  ]);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  if (passphrase) inner = await cipher(inner, passphrase, salt, ROUNDS, pause);
  const file = concat([
    MAGIC,
    field(passphrase ? 'aes256-ctr' : 'none'),
    field(passphrase ? 'bcrypt' : 'none'),
    field(passphrase ? concat([field(salt), uint32(ROUNDS)]) : ''),
    uint32(1),
    field(key.blob),
    field(inner)
  ]);
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${toBase64(file).replace(/.{1,70}/g, '$&\n')}-----END OPENSSH PRIVATE KEY-----\n`;
}

export interface KeyFile {
  /** Readable without the passphrase. */
  algorithm: string;
  blob: Uint8Array;
  encrypted: boolean;
  /** null when the passphrase is wrong. */
  unlock: (passphrase?: string, pause?: () => Promise<void>) => Promise<SshKey | null>;
}

/** null when the text is not a private key of OpenSSH. */
export function readPrivate(text: string): KeyFile | null {
  const body = /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]*?)-----END OPENSSH PRIVATE KEY-----/.exec(
    text
  )?.[1];
  if (!body) return null;
  try {
    const bytes = fromBase64(body.replace(/\s+/g, ''));
    if (toText(bytes.subarray(0, MAGIC.length)) !== toText(MAGIC)) return null;
    const file = new Fields(bytes.subarray(MAGIC.length));
    const [method, kdf, kdfOptions] = [toText(file.next()), toText(file.next()), file.next()];
    if (file.uint32() !== 1) return null;
    const blob = file.next();
    const sealed = file.next();
    const encrypted = method !== 'none';
    if (encrypted && (method !== 'aes256-ctr' || kdf !== 'bcrypt')) return null;
    return {
      algorithm: toText(new Fields(blob).next()),
      blob,
      encrypted,
      unlock: async (passphrase = '', pause) => {
        let inner = sealed;
        if (encrypted) {
          if (!passphrase) return null;
          const settings = new Fields(kdfOptions);
          inner = await cipher(sealed, passphrase, settings.next(), settings.uint32(), pause);
        }
        const fields = new Fields(inner);
        if (fields.uint32() !== fields.uint32()) return null;
        const algorithm = toText(fields.next());
        const from = fields.at;
        for (let i = 0; i < (algorithm === 'ssh-rsa' ? 6 : algorithm === 'ssh-ed25519' ? 2 : 3); i++)
          fields.next();
        const secret = inner.slice(from, fields.at);
        return { algorithm, blob, secret, comment: toText(fields.next()) };
      }
    };
  } catch {
    return null;
  }
}

/* --------------------------------------------------- fingerprints ------------------------------------------------- */

/** 'ED25519', 'RSA', 'ECDSA' as ssh-keygen names them. */
export const typeName = (algorithm: string): string =>
  algorithm.startsWith('ecdsa') ? 'ECDSA' : algorithm.replace(/^ssh-/, '').toUpperCase();

export function keyBits({ algorithm, blob }: Pick<SshKey, 'algorithm' | 'blob'>): number {
  if (algorithm === 'ssh-ed25519') return 256;
  const fields = new Fields(blob);
  fields.next();
  if (algorithm.startsWith('ecdsa')) return Number(toText(fields.next()).slice(5));
  fields.next();
  const modulus = fields.next();
  const first = modulus.findIndex((b) => b !== 0);
  return (modulus.length - first) * 8 - Math.clz32(modulus[first]) + 24;
}

const sha256 = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice()));

export const fingerprint = async (blob: Uint8Array): Promise<string> =>
  `SHA256:${toBase64(await sha256(blob)).replace(/=+$/, '')}`;

/** The picture ssh-keygen draws: a bishop that walks over the board, two bits a step (the "drunken bishop"). */
export async function randomart(key: Pick<SshKey, 'algorithm' | 'blob'>): Promise<string> {
  const [w, h] = [17, 9];
  const board = Array.from({ length: h }, () => new Array<number>(w).fill(0));
  let [x, y] = [8, 4];
  for (const byte of await sha256(key.blob))
    for (let i = 0; i < 4; i++) {
      const step = (byte >> (i * 2)) & 3;
      x = Math.max(0, Math.min(w - 1, x + (step & 1 ? 1 : -1)));
      y = Math.max(0, Math.min(h - 1, y + (step & 2 ? 1 : -1)));
      board[y][x]++;
    }
  const symbols = ' .o+=*BOX@%&#/^';
  const rows = board.map((row, r) => {
    const cells = row.map((n, c) =>
      r === y && c === x ? 'E' : r === 4 && c === 8 ? 'S' : symbols[Math.min(n, symbols.length - 1)]
    );
    return `|${cells.join('')}|`;
  });
  const border = (text: string): string => {
    const left = Math.floor((w - text.length) / 2);
    return `+${'-'.repeat(left)}${text}${'-'.repeat(w - text.length - left)}+`;
  };
  return [border(`[${typeName(key.algorithm)} ${keyBits(key)}]`), ...rows, border('[SHA256]')].join('\n');
}
