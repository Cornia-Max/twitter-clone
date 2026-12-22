import { clock } from '@/kernel/clock';
import { reason } from '../host/errors';
import { Fatal } from '../host/proc';
import { concat, toBytes, toText } from '../host/streams';
import { fromBase64, md5, toBase64 } from './text';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';

/** openssl over the browser's own cryptography: what it encrypts and signs, the real one opens and verifies. */

type Bytes = Uint8Array<ArrayBuffer>;
const plain = (data: Uint8Array): Bytes => Uint8Array.from(data);
const hexOf = (data: Uint8Array): string => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): Bytes =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const folded = (data: Uint8Array): string => toBase64(data).replace(/.{1,64}/g, '$&\n');
const fail = (text: string, status = 1): never => {
  throw new Fatal(text, status, false);
};
const missing = (what: string): never =>
  fail(`[mirrorworld] openssl ${what} does not exist on this machine.`);

const DIGESTS: Record<string, string> = {
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha384: 'SHA-384',
  sha512: 'SHA-512'
};
const digest = async (kind: string, data: Uint8Array): Promise<Bytes> =>
  kind === 'md5' ? unhex(md5(data)) : new Uint8Array(await crypto.subtle.digest(DIGESTS[kind], plain(data)));

/** Arguments as openssl takes them: one dash, whole words. */
function read(args: string[], valued: string): { opts: Record<string, string>; rest: string[] } {
  const takes = new Set(valued.split(' '));
  const opts: Record<string, string> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--?/, '');
    if (!args[i].startsWith('-') || args[i] === '-') rest.push(args[i]);
    else if (!takes.has(name)) opts[name] = '';
    else if (args[i + 1] === undefined) fail(`${name}: Option -${name} needs a value`);
    else opts[name] = args[++i];
  }
  return { opts, rest };
}

async function input(p: Proc, name?: string): Promise<Uint8Array> {
  if (!name || name === '-') return p.stdin.bytes();
  return p.fs
    .read(p.path(name))
    .catch((error: unknown) =>
      fail(`Can't open "${name}" for reading, ${reason(error)}\n${ioProblem(name, 'r', error)}`)
    );
}
const ioProblem = (name: string, mode: string, error: unknown): string =>
  `40E7A1B2C37F0000:error:80000002:system library:BIO_new_file:${reason(error)}:../crypto/bio/bss_file.c:67:calling fopen(${name}, ${mode}b)`;
async function output(
  p: Proc,
  name: string | undefined,
  data: string | Uint8Array,
  secret = false
): Promise<void> {
  if (!name || name === '-') return void p.out(data);
  try {
    await p.fs.write(p.path(name), data);
    if (secret) await p.fs.chmod(p.path(name), 0o600);
  } catch (error) {
    fail(`Can't open "${name}" for writing, ${reason(error)}\n${ioProblem(name, 'w', error)}`);
  }
}

/** -pass pass:x, env:X, file:x, stdin */
async function password(p: Proc, from: string): Promise<string> {
  const at = from.indexOf(':');
  const kind = at < 0 ? from : from.slice(0, at);
  const value = from.slice(at + 1);
  if (kind === 'pass') return value;
  if (kind === 'env')
    return p.env[value] ?? fail(`Can't read environment variable ${value}\nError getting password`);
  if (kind === 'file') return toText(await input(p, value)).split('\n')[0];
  if (kind === 'stdin') return (await p.stdin.readLine()) ?? '';
  return fail(`Invalid password argument, missing ':' within the first 5 chars\nError getting password`);
}

/* ------------------------------------------------------- ciphers --------------------------------------------------- */

/** How the key comes from a password when nobody asks for PBKDF2: hash after hash. */
async function bytesToKey(secret: Uint8Array, salt: Uint8Array, kind: string, size: number): Promise<Bytes> {
  let made: Bytes = new Uint8Array();
  let last: Bytes = new Uint8Array();
  while (made.length < size) {
    last = await digest(kind, concat([last, secret, salt]));
    made = plain(concat([made, last]));
  }
  return made.slice(0, size);
}

async function enc(p: Proc, args: string[], named?: string): Promise<number | void> {
  const { opts } = read(args, 'in out pass k kfile K iv S md iter bufsize saltlen');
  if ('list' in opts || 'ciphers' in opts)
    return p.line(
      'Supported ciphers:\n-aes-128-cbc               -aes-128-ctr               -aes-256-cbc\n-aes-256-ctr               -aes128                    -aes256'
    );
  const decrypt = 'd' in opts;
  const base64 = 'a' in opts || 'base64' in opts || named === 'base64';
  const words = Object.keys(opts).filter((o) =>
    /^(aes|des|chacha|camellia|aria|bf|rc|sm4|id-aes|cast|seed)/i.test(o)
  );
  const cipher = (named && named !== 'base64' ? named : words.at(-1))?.toLowerCase();
  let data = await input(p, opts.in);
  const encoded = (bytes: Uint8Array): string | Uint8Array =>
    base64 && !decrypt ? ('A' in opts ? toBase64(bytes) : folded(bytes)) : bytes;
  if (decrypt && base64) data = fromBase64(toText(data).replace(/\s/g, ''));
  if (!cipher) return output(p, opts.out, encoded(data));

  const kind = /^aes-?(128|256)(?:-(\w+))?$/.exec(cipher);
  const mode = kind?.[2] ?? 'cbc';
  if (mode === 'gcm' || mode === 'ccm') fail('enc: AEAD ciphers not supported');
  if (!kind || !/^(cbc|ctr)$/.test(mode)) return missing(`enc -${cipher}`);
  const keySize = Number(kind[1]) / 8;
  let key: Bytes;
  let iv: Bytes;
  let salt: Bytes | null = null;
  if (opts.K !== undefined) {
    if (opts.iv === undefined) fail('iv undefined');
    if (!/^[0-9a-f]*$/i.test(opts.K + opts.iv)) fail('non-hex digit\ninvalid hex key value');
    key = unhex(opts.K.padEnd(keySize * 2, '0').slice(0, keySize * 2));
    iv = unhex(opts.iv.padEnd(32, '0').slice(0, 32));
  } else {
    let secret = opts.k;
    if (opts.kfile) secret = toText(await input(p, opts.kfile)).split('\n')[0];
    if (opts.pass) secret = await password(p, opts.pass);
    if (secret === undefined) {
      const what = `${kind[0]
        .replace(/^aes-?/, 'AES-')
        .replace(/-?(cbc|ctr)?$/, `-${mode}`)
        .toUpperCase()} ${decrypt ? 'decryption' : 'encryption'} password:`;
      secret = (await p.ask(`enter ${what}`, { secret: true })) ?? '';
      if (!secret) fail('bad password read');
      if (!decrypt && (await p.ask(`Verifying - enter ${what}`, { secret: true })) !== secret)
        fail('Verify failure\nbad password read');
    }
    if (opts.S) salt = unhex(opts.S.padEnd(16, '0').slice(0, 16));
    else if (!('nosalt' in opts)) {
      if (!decrypt) salt = crypto.getRandomValues(new Uint8Array(8));
      else if (toText(data.slice(0, 8)) !== 'Salted__') fail('bad magic number');
      else {
        salt = plain(data.slice(8, 16));
        data = data.slice(16);
      }
    }
    const hash = opts.md ?? 'sha256';
    if (!DIGESTS[hash] && hash !== 'md5') fail(`enc: Unknown option or message digest: ${hash}`);
    const slow = 'pbkdf2' in opts || opts.iter !== undefined;
    if (!slow)
      p.err('*** WARNING : deprecated key derivation used.\nUsing -iter or -pbkdf2 would be better.\n');
    let made: Bytes;
    if (slow) {
      if (hash === 'md5') return missing('enc -pbkdf2 -md md5');
      const from = await crypto.subtle.importKey('raw', plain(toBytes(secret)), 'PBKDF2', false, [
        'deriveBits'
      ]);
      const iterations = Number(opts.iter ?? 10_000);
      if (!(iterations > 0)) fail(`enc: Non-positive number "${opts.iter}" for option -iter`);
      made = new Uint8Array(
        await crypto.subtle.deriveBits(
          { name: 'PBKDF2', hash: DIGESTS[hash], salt: salt ?? new Uint8Array(), iterations },
          from,
          (keySize + 16) * 8
        )
      );
    } else made = await bytesToKey(toBytes(secret), salt ?? new Uint8Array(), hash, keySize + 16);
    key = made.slice(0, keySize);
    iv = made.slice(keySize);
    if (opts.iv) iv = unhex(opts.iv.padEnd(32, '0').slice(0, 32));
  }
  if ('p' in opts || 'P' in opts) {
    if (salt) p.line(`salt=${hexOf(salt).toUpperCase()}`);
    p.line(`key=${hexOf(key).toUpperCase()}\niv =${hexOf(iv).toUpperCase()}`);
    if ('P' in opts) return 0;
  }
  const name = mode === 'cbc' ? 'AES-CBC' : 'AES-CTR';
  const with_ = await crypto.subtle.importKey('raw', key, name, false, ['encrypt', 'decrypt']);
  const how = mode === 'cbc' ? { name, iv } : { name, counter: iv, length: 128 };
  if (decrypt) {
    const open = await crypto.subtle.decrypt(how, with_, plain(data)).catch(() => null);
    if (!open)
      return fail(
        data.length % 16 && mode === 'cbc'
          ? 'bad decrypt\n40E7A1B2C37F0000:error:1C80006B:Provider routines:ossl_cipher_generic_block_final:wrong final block length:../providers/implementations/ciphers/ciphercommon.c:429:'
          : 'bad decrypt\n40E7A1B2C37F0000:error:1C800064:Provider routines:ossl_cipher_unpadblock:bad decrypt:../providers/implementations/ciphers/ciphercommon_block.c:124:'
      );
    return output(p, opts.out, new Uint8Array(open));
  }
  const closed = new Uint8Array(await crypto.subtle.encrypt(how, with_, plain(data)));
  const header = salt && opts.S === undefined ? concat([toBytes('Salted__'), salt]) : new Uint8Array();
  return output(p, opts.out, encoded(concat([header, closed])));
}

/* ------------------------------------------------------- DER and PEM ----------------------------------------------- */

function der(tag: number, ...parts: Uint8Array[]): Bytes {
  const body = concat(parts);
  const size =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : body.length < 65_536
          ? [0x82, body.length >> 8, body.length & 255]
          : [0x83, body.length >> 16, (body.length >> 8) & 255, body.length & 255];
  return plain(concat([Uint8Array.from([tag, ...size]), body]));
}
const sequence = (...parts: Uint8Array[]): Bytes => der(0x30, ...parts);
const integer = (data: Uint8Array): Bytes => der(2, data[0] & 0x80 ? concat([Uint8Array.of(0), data]) : data);
const bits = (data: Uint8Array): Bytes => der(3, Uint8Array.of(0), data);
function oid(text: string): Bytes {
  const [a, b, ...more] = text.split('.').map(Number);
  const out = [a * 40 + b];
  for (const n of more) {
    const seven = [n & 127];
    for (let left = Math.floor(n / 128); left; left = Math.floor(left / 128))
      seven.unshift((left & 127) | 128);
    out.push(...seven);
  }
  return der(6, Uint8Array.from(out));
}
interface Node {
  tag: number;
  raw: Uint8Array;
  body: Uint8Array;
}
/** The values one after the other in a piece of DER. */
function nodes(data: Uint8Array): Node[] {
  const out: Node[] = [];
  for (let at = 0; at < data.length;) {
    let size = data[at + 1];
    let head = 2;
    if (size & 128) {
      const count = size & 127;
      size = 0;
      for (let i = 0; i < count; i++) size = size * 256 + data[at + 2 + i];
      head += count;
    }
    if (!Number.isFinite(size) || at + head + size > data.length) throw new Error('not DER');
    out.push({
      tag: data[at],
      raw: data.slice(at, at + head + size),
      body: data.slice(at + head, at + head + size)
    });
    at += head + size;
  }
  return out;
}
const pem = (label: string, data: Uint8Array): string =>
  `-----BEGIN ${label}-----\n${folded(data)}-----END ${label}-----\n`;
const unpem = (text: string, label: RegExp): Bytes | null => {
  for (const [, name, body] of text.matchAll(/-----BEGIN ([^-]+)-----([\s\S]*?)-----END \1-----/g))
    if (label.test(name)) return plain(fromBase64(body.replace(/\s/g, '')));
  return null;
};

/* ------------------------------------------------------- keys ------------------------------------------------------ */

const RSA = '1.2.840.113549.1.1.1';
const CURVES: Record<string, string> = {
  prime256v1: 'P-256',
  secp384r1: 'P-384',
  secp521r1: 'P-521',
  'P-256': 'P-256',
  'P-384': 'P-384'
};
interface KeyPair {
  priv: CryptoKey;
  pub: CryptoKey;
  kind: 'RSA' | 'EC' | 'ED25519';
}
async function newKey(kind: KeyPair['kind'], detail: string): Promise<KeyPair> {
  const how =
    kind === 'RSA'
      ? {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: Number(detail),
          publicExponent: Uint8Array.of(1, 0, 1),
          hash: 'SHA-256'
        }
      : kind === 'EC'
        ? { name: 'ECDSA', namedCurve: detail }
        : { name: 'Ed25519' };
  const { privateKey, publicKey } = (await crypto.subtle.generateKey(how, true, [
    'sign',
    'verify'
  ])) as CryptoKeyPair;
  return { priv: privateKey, pub: publicKey, kind };
}
/** Reads a private key file; the public half is computed from it. */
async function loadKey(text: string, name: string, hash = 'SHA-256'): Promise<KeyPair> {
  const bad = (): never => fail(`Could not find private key from ${name}`);
  if (/ENCRYPTED/.test(text)) return missing('with a private key that is locked with a password');
  let data = unpem(text, /^PRIVATE KEY$/);
  const old = unpem(text, /^RSA PRIVATE KEY$/);
  if (!data && old) data = sequence(integer(Uint8Array.of(0)), sequence(oid(RSA), der(5)), der(4, old));
  if (!data) return bad();
  try {
    const algorithm = nodes(nodes(nodes(data)[0].body)[1].body);
    const id = hexOf(algorithm[0].raw);
    const kind = id === hexOf(oid(RSA)) ? 'RSA' : id === hexOf(oid('1.3.101.112')) ? 'ED25519' : 'EC';
    const curve = { '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521' };
    const how =
      kind === 'RSA'
        ? { name: 'RSASSA-PKCS1-v1_5', hash }
        : kind === 'ED25519'
          ? { name: 'Ed25519' }
          : {
              name: 'ECDSA',
              namedCurve:
                Object.entries(curve).find(([o]) => hexOf(oid(o)) === hexOf(algorithm[1].raw))?.[1] ?? 'P-256'
            };
    const priv = await crypto.subtle.importKey('pkcs8', data, how, true, ['sign']);
    const {
      d: _,
      p: _p,
      q: _q,
      dp: _dp,
      dq: _dq,
      qi: _qi,
      key_ops: _ops,
      ...open
    } = await crypto.subtle.exportKey('jwk', priv);
    return { priv, pub: await crypto.subtle.importKey('jwk', open, how, true, ['verify']), kind };
  } catch {
    return bad();
  }
}
const exported = async (key: CryptoKey, format: 'pkcs8' | 'spki'): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.exportKey(format, key));
const privatePem = async (key: KeyPair): Promise<string> =>
  pem('PRIVATE KEY', await exported(key.priv, 'pkcs8'));
const publicPem = async (key: KeyPair): Promise<string> => pem('PUBLIC KEY', await exported(key.pub, 'spki'));

/** The browser gives r and s side by side; files hold them as DER. */
function signatureDer(raw: Uint8Array): Bytes {
  const trim = (data: Uint8Array): Uint8Array =>
    data.slice(Math.max(0, Math.min(data.findIndex(Boolean), data.length - 1)));
  const half = raw.length / 2;
  return sequence(integer(trim(raw.slice(0, half))), integer(trim(raw.slice(half))));
}
function signatureRaw(data: Uint8Array, size: number): Bytes {
  const out = new Uint8Array(size * 2);
  nodes(nodes(data)[0].body).forEach(({ body }, i) => {
    const number = body.slice(Math.max(0, body.length - size));
    out.set(number, (i + 1) * size - number.length);
  });
  return out;
}
const curveSize = (key: CryptoKey): number =>
  ({ 'P-256': 32, 'P-384': 48, 'P-521': 66 })[(key.algorithm as EcKeyAlgorithm).namedCurve] ?? 32;
async function sign(key: KeyPair, data: Uint8Array, hash = 'SHA-256'): Promise<Bytes> {
  const how =
    key.kind === 'EC'
      ? { name: 'ECDSA', hash }
      : { name: key.kind === 'RSA' ? 'RSASSA-PKCS1-v1_5' : 'Ed25519' };
  const made = new Uint8Array(await crypto.subtle.sign(how, key.priv, plain(data)));
  return key.kind === 'EC' ? signatureDer(made) : made;
}

/* ------------------------------------------------------- certificates ---------------------------------------------- */

const NAMES: Record<string, string> = {
  C: '2.5.4.6',
  ST: '2.5.4.8',
  L: '2.5.4.7',
  O: '2.5.4.10',
  OU: '2.5.4.11',
  CN: '2.5.4.3',
  emailAddress: '1.2.840.113549.1.9.1'
};
const subjectDer = (subject: string): Bytes =>
  sequence(
    ...subject
      .split(/(?<!\\)\//)
      .filter(Boolean)
      .map((part) => {
        const [name, ...value] = part.split('=');
        if (!NAMES[name]) return new Uint8Array();
        const kind = name === 'C' ? 0x13 : name === 'emailAddress' ? 0x16 : 0x0c;
        return der(0x31, sequence(oid(NAMES[name]), der(kind, toBytes(value.join('=').replace(/\\/g, '')))));
      })
  );
const subjectText = (name: Uint8Array): string =>
  nodes(name)
    .map(({ body }) => {
      const [id, value] = nodes(nodes(body)[0].body);
      const known = Object.entries(NAMES).find(([, o]) => hexOf(oid(o)) === hexOf(id.raw))?.[0];
      return `${known ?? 'UNDEF'} = ${toText(value.body)}`;
    })
    .join(', ');
const timeDer = (at: number): Bytes => {
  const text = new Date(at).toISOString().replace(/[-:T]|\.\d+/g, '');
  return Number(text.slice(0, 4)) < 2050 ? der(0x17, toBytes(text.slice(2))) : der(0x18, toBytes(text));
};
const timeOf = ({ tag, body }: Node): number => {
  const text = toText(body);
  const full = tag === 0x17 ? `${Number(text.slice(0, 2)) < 50 ? '20' : '19'}${text}` : text;
  return Date.parse(full.replace(/^(....)(..)(..)(..)(..)(..)Z$/, '$1-$2-$3T$4:$5:$6Z'));
};
const algorithmOf = (key: KeyPair): Bytes =>
  key.kind === 'RSA'
    ? sequence(oid('1.2.840.113549.1.1.11'), der(5))
    : sequence(oid(key.kind === 'EC' ? '1.2.840.10045.4.3.2' : '1.3.101.112'));
const altNames = (text: string): Bytes =>
  sequence(
    ...text.split(',').map((one) => {
      const [kind, ...value] = one.trim().split(':');
      const name = value.join(':');
      if (kind === 'DNS') return der(0x82, toBytes(name));
      if (kind === 'IP' && !name.includes(':')) return der(0x87, Uint8Array.from(name.split('.'), Number));
      if (kind === 'email') return der(0x81, toBytes(name));
      return missing(`with subjectAltName ${one.trim()}`);
    })
  );

const REQ =
  'in out key keyout newkey days subj addext config extensions set_serial passout passin CA CAkey CAserial extfile pkeyopt nameopt checkend signkey reqexts section';
async function keyFromSpec(spec: string, options = ''): Promise<KeyPair> {
  const [kind, size] = spec.toLowerCase().split(':');
  if (kind === 'rsa') return newKey('RSA', /rsa_keygen_bits:(\d+)/.exec(options)?.[1] ?? size ?? '2048');
  if (kind === 'ed25519') return newKey('ED25519', '');
  if (kind === 'ec') {
    const curve = CURVES[/ec_paramgen_curve:([\w-]+)/.exec(options)?.[1] ?? 'prime256v1'];
    return curve ? newKey('EC', curve) : missing(`with the curve in ${options}`);
  }
  return missing(`keys of the kind ${kind}`);
}

async function req(p: Proc, args: string[]): Promise<number | void> {
  const { opts } = read(args, REQ);
  if (opts.in !== undefined && !('new' in opts)) return missing('req -in');
  let key: KeyPair;
  if (opts.newkey !== undefined || opts.key === undefined) {
    if (!('nodes' in opts || 'noenc' in opts))
      return fail(
        '[mirrorworld] Private keys locked with a password do not exist on this machine. Give -nodes for one without.'
      );
    p.err('-----\n');
    key = await keyFromSpec(opts.newkey ?? 'rsa:2048', opts.pkeyopt);
    await output(p, opts.keyout ?? 'privkey.pem', await privatePem(key), true);
  } else key = await loadKey(toText(await input(p, opts.key)), opts.key);
  let { subj } = opts;
  if (subj === undefined) {
    subj = '';
    for (const [name, question, usual] of [
      ['C', 'Country Name (2 letter code) [AU]:', 'AU'],
      ['ST', 'State or Province Name (full name) [Some-State]:', 'Some-State'],
      ['L', 'Locality Name (eg, city) []:', ''],
      ['O', 'Organization Name (eg, company) [Internet Widgits Pty Ltd]:', 'Internet Widgits Pty Ltd'],
      ['CN', 'Common Name (e.g. server FQDN or YOUR name) []:', '']
    ]) {
      const value = (await p.ask(question)) || usual;
      if (value) subj += `/${name}=${value}`;
    }
  }
  if (!subj.startsWith('/'))
    fail(
      'req: subject name is expected to be in the format /type0=value0/type1=value1/type2=... This name is not in that format'
    );
  const name = subjectDer(subj);
  const spki = await exported(key.pub, 'spki');
  const alt = opts.addext?.startsWith('subjectAltName')
    ? altNames(opts.addext.split('=').slice(1).join('='))
    : null;
  const altExtension = alt ? [sequence(oid('2.5.29.17'), der(4, alt))] : [];
  if (!('x509' in opts)) {
    const wants = alt
      ? der(0xa0, sequence(oid('1.2.840.113549.1.9.14'), der(0x31, sequence(...altExtension))))
      : der(0xa0);
    const info = sequence(integer(Uint8Array.of(0)), name, spki, wants);
    return output(
      p,
      opts.out,
      pem('CERTIFICATE REQUEST', sequence(info, algorithmOf(key), bits(await sign(key, info))))
    );
  }
  const id = await digest('sha1', nodes(nodes(spki)[0].body)[1].body.slice(1));
  const serial = crypto.getRandomValues(new Uint8Array(20));
  serial[0] = (serial[0] & 0x7f) | 0x10;
  const now = clock.now();
  const info = sequence(
    der(0xa0, integer(Uint8Array.of(2))),
    integer(serial),
    algorithmOf(key),
    name,
    sequence(timeDer(now), timeDer(now + Number(opts.days ?? 30) * 86_400_000)),
    name,
    spki,
    der(
      0xa3,
      sequence(
        sequence(oid('2.5.29.14'), der(4, der(4, id))),
        sequence(oid('2.5.29.35'), der(4, sequence(der(0x80, id)))),
        sequence(oid('2.5.29.19'), der(1, Uint8Array.of(255)), der(4, sequence(der(1, Uint8Array.of(255))))),
        ...altExtension
      )
    )
  );
  return output(
    p,
    opts.out,
    pem('CERTIFICATE', sequence(info, algorithmOf(key), bits(await sign(key, info))))
  );
}

async function x509(p: Proc, args: string[]): Promise<number | void> {
  const { opts } = read(args, REQ);
  if ('req' in opts || opts.CA !== undefined || opts.signkey !== undefined)
    return missing('x509 as an authority that signs');
  const text = toText(await input(p, opts.in));
  const data = unpem(text, /CERTIFICATE$/);
  if (!data) return fail(`Could not find certificate from ${opts.in ?? '<stdin>'}`);
  const all = nodes(nodes(nodes(data)[0].body)[0].body);
  const [serial, , issuer, validity, subject] = all[0].tag === 0xa0 ? all.slice(1) : all;
  const [from, to] = nodes(validity.body).map(timeOf);
  const day = (at: number): string =>
    `${stamp(p.host, '%b %e %H:%M:%S %Y', at - p.host.zone.offsetMinutes * 60_000)} GMT`;
  const number = hexOf(serial.body[0] ? serial.body : serial.body.slice(1)).toUpperCase();
  if (opts.checkend !== undefined) {
    const over = to < clock.now() + Number(opts.checkend) * 1000;
    p.line(over ? 'Certificate will expire' : 'Certificate will not expire');
    return over ? 1 : 0;
  }
  if ('text' in opts)
    p.line(
      `Certificate:\n    Data:\n        Version: 3 (0x2)\n        Serial Number:\n            ${number.toLowerCase().replace(/..(?=.)/g, '$&:')}\n        Issuer: ${subjectText(issuer.body)}\n        Validity\n            Not Before: ${day(from)}\n            Not After : ${day(to)}\n        Subject: ${subjectText(subject.body)}`
    );
  const kind = ['sha256', 'sha384', 'sha512'].find((k) => k in opts) ?? 'sha1';
  // In the order they were asked for, as openssl does.
  for (const name of Object.keys(opts)) {
    if (name === 'serial') p.line(`serial=${number}`);
    if (name === 'issuer') p.line(`issuer=${subjectText(issuer.body)}`);
    if (name === 'subject') p.line(`subject=${subjectText(subject.body)}`);
    if (name === 'startdate' || name === 'dates') p.line(`notBefore=${day(from)}`);
    if (name === 'enddate' || name === 'dates') p.line(`notAfter=${day(to)}`);
    if (name === 'fingerprint')
      p.line(
        `${kind} Fingerprint=${hexOf(await digest(kind, data))
          .toUpperCase()
          .replace(/..(?=.)/g, '$&:')}`
      );
  }
  if (!('noout' in opts)) await output(p, opts.out, pem('CERTIFICATE', data));
}

/* ------------------------------------------------------- digests --------------------------------------------------- */

async function dgst(p: Proc, args: string[], named?: string): Promise<number | void> {
  const { opts, rest } = read(args, 'hmac sign verify signature out mac macopt');
  const kind = named ?? ['md5', ...Object.keys(DIGESTS)].find((k) => k in opts) ?? 'sha256';
  if (kind !== 'md5' && !DIGESTS[kind]) return missing(kind);
  const label = kind === 'md5' ? 'MD5' : kind === 'sha1' ? 'SHA1' : `SHA2-${kind.slice(3)}`;
  if (opts.sign !== undefined) {
    if (kind === 'md5') return missing('dgst -md5 -sign');
    const key = await loadKey(toText(await input(p, opts.sign)), opts.sign, DIGESTS[kind]);
    return output(p, opts.out, await sign(key, await input(p, rest[0]), DIGESTS[kind]));
  }
  if (opts.verify !== undefined) {
    const spki = unpem(toText(await input(p, opts.verify)), /^PUBLIC KEY$/);
    if (!spki || kind === 'md5') return fail(`Could not find public key from ${opts.verify}`);
    const id = hexOf(nodes(nodes(nodes(spki)[0].body)[0].body)[0].raw);
    const rsa = id === hexOf(oid(RSA));
    const signature = await input(p, opts.signature);
    const data = plain(await input(p, rest[0]));
    let good = false;
    for (const how of rsa
      ? [{ name: 'RSASSA-PKCS1-v1_5', hash: DIGESTS[kind] }]
      : ['P-256', 'P-384', 'P-521'].map((namedCurve) => ({ name: 'ECDSA', namedCurve, hash: DIGESTS[kind] })))
      try {
        const key = await crypto.subtle.importKey('spki', spki, how, true, ['verify']);
        const raw = rsa ? plain(signature) : signatureRaw(signature, curveSize(key));
        good ||= await crypto.subtle.verify(how, key, raw, data);
      } catch {
        // Another curve, or no signature at all.
      }
    p.line(good ? 'Verified OK' : 'Verification failure');
    return good ? 0 : 1;
  }
  let status = 0;
  for (const file of rest.length ? rest : [undefined]) {
    let made: Uint8Array;
    try {
      const data = await input(p, file);
      if (opts.hmac === undefined) made = await digest(kind, data);
      else {
        if (kind === 'md5') return missing('dgst -md5 -hmac');
        const how = { name: 'HMAC', hash: DIGESTS[kind] };
        const key = await crypto.subtle.importKey('raw', plain(toBytes(opts.hmac)), how, false, ['sign']);
        made = new Uint8Array(await crypto.subtle.sign('HMAC', key, plain(data)));
      }
    } catch (error) {
      if (!(error instanceof Fatal) || rest.length < 2) throw error;
      p.err(`${error.message}\n`);
      status = 1;
      continue;
    }
    if ('binary' in opts) await output(p, opts.out, made);
    else
      await output(
        p,
        opts.out,
        'r' in opts
          ? `${hexOf(made)} *${file ?? 'stdin'}\n`
          : `${opts.hmac === undefined ? '' : 'HMAC-'}${label}(${file ?? 'stdin'})= ${hexOf(made)}\n`
      );
  }
  return status;
}

export const openssl: Program = async (p) => {
  const [command, ...args] = p.args;
  switch (command) {
    case 'version':
      p.line('OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)');
      if (args.includes('-d') || args.includes('-a')) p.line('OPENSSLDIR: "/usr/lib/ssl"');
      return;
    case 'rand': {
      const { opts, rest } = read(args, 'out rand writerand');
      const count = Number(rest[0]);
      if (!count) return fail('Usage: rand [options] num[K|M|G|T]');
      const data = new Uint8Array(count);
      for (let i = 0; i < count; i += 65_536) crypto.getRandomValues(data.subarray(i, i + 65_536));
      return output(p, opts.out, 'hex' in opts ? `${hexOf(data)}\n` : 'base64' in opts ? folded(data) : data);
    }
    case 'enc':
      return enc(p, args);
    case 'dgst':
      return dgst(p, args);
    case 'genrsa': {
      const { opts, rest } = read(args, 'out passout');
      if (Object.keys(opts).some((o) => /^(aes|des|camellia)/.test(o)))
        return missing('genrsa with a password on the key');
      const size = Number(rest[0] ?? 2048);
      if (!(size >= 1024 && size <= 8192))
        return fail(`genrsa: ${rest[0]} bits is not a size this machine makes`);
      return output(p, opts.out, await privatePem(await newKey('RSA', String(size))), true);
    }
    case 'genpkey': {
      const { opts } = read(args, 'out algorithm pkeyopt pass');
      if (!opts.algorithm) return fail('genpkey: Error: no algorithm given');
      return output(p, opts.out, await privatePem(await keyFromSpec(opts.algorithm, opts.pkeyopt)), true);
    }
    case 'ecparam': {
      const { opts } = read(args, 'name out');
      if (!('genkey' in opts) || !CURVES[opts.name]) return missing(`ecparam ${args.join(' ')}`);
      return output(p, opts.out, await privatePem(await newKey('EC', CURVES[opts.name])), true);
    }
    case 'rsa':
    case 'pkey':
    case 'ec': {
      const { opts } = read(args, 'in out passin');
      const key = await loadKey(toText(await input(p, opts.in)), opts.in ?? '<stdin>');
      if ('check' in opts) p.line(command === 'rsa' ? 'RSA key ok' : 'Key is valid');
      if (command !== 'pkey') p.err(`writing ${command === 'rsa' ? 'RSA' : 'EC'} key\n`);
      if ('noout' in opts) return;
      return output(
        p,
        opts.out,
        'pubout' in opts ? await publicPem(key) : await privatePem(key),
        !('pubout' in opts)
      );
    }
    case 'req':
      return req(p, args);
    case 'x509':
      return x509(p, args);
    case 'help':
    case undefined:
      return p.line(
        'help:\n\nStandard commands\ndgst              ec                ecparam           enc               \ngenpkey           genrsa            pkey              rand              \nreq               rsa               version           x509              '
      );
  }
  if (DIGESTS[command] || command === 'md5') return dgst(p, args, command);
  if (command === 'base64' || /^aes/.test(command)) return enc(p, args, command);
  if (
    /^(s_client|s_server|ca|pkcs12|pkcs8|pkeyutl|passwd|verify|crl|cms|smime|ts|ocsp|dhparam|speed|ciphers|list|prime)$/.test(
      command
    )
  )
    return missing(command);
  return fail(`Invalid command '${command}'; type "help" for a list.`);
};
