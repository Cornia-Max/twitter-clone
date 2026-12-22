/* The key derivation OpenSSH protects private key files with: PBKDF2 built on SHA-512 and an expensive Blowfish setup. */

/** Blowfish starts from the first 33,344 fractional bits of pi: 18 round keys, then four tables of 256 words. */
let start: { p: Uint32Array; s: Uint32Array } | undefined;
function piWords(): { p: Uint32Array; s: Uint32Array } {
  if (start) return start;
  const words = 18 + 4 * 256;
  const guard = 64n;
  const one = 1n << (BigInt(words * 32) + guard);
  const arctan = (inverse: bigint): bigint => {
    const square = inverse * inverse;
    let term = one / inverse;
    let sum = term;
    for (let n = 3n, sign = -1n; term; n += 2n, sign = -sign) {
      term /= square;
      sum += (sign * term) / n;
    }
    return sum;
  };
  const pi = 4n * (4n * arctan(5n) - arctan(239n));
  const digits = ((pi - 3n * one) >> guard).toString(16).padStart(words * 8, '0');
  const all = Uint32Array.from({ length: words }, (_, i) => parseInt(digits.slice(i * 8, i * 8 + 8), 16));
  return (start = { p: all.slice(0, 18), s: all.slice(18) });
}

class Blowfish {
  private readonly p = piWords().p.slice();
  private readonly s = piWords().s.slice();
  private left = 0;
  private right = 0;

  private encrypt(): void {
    const { p, s } = this;
    let l = this.left;
    let r = this.right;
    for (let i = 0; i < 16; i += 2) {
      l ^= p[i];
      r ^=
        (((s[l >>> 24] + s[256 + ((l >>> 16) & 255)]) ^ s[512 + ((l >>> 8) & 255)]) + s[768 + (l & 255)]) | 0;
      r ^= p[i + 1];
      l ^=
        (((s[r >>> 24] + s[256 + ((r >>> 16) & 255)]) ^ s[512 + ((r >>> 8) & 255)]) + s[768 + (r & 255)]) | 0;
    }
    this.left = r ^ p[17];
    this.right = l ^ p[16];
  }
  /** Mixes a key, and optionally a salt, into the tables. Both are 16 big-endian words that repeat. */
  expand(key: Uint32Array, salt?: Uint32Array): void {
    const { p, s } = this;
    for (let i = 0; i < 18; i++) p[i] ^= key[i & 15];
    this.left = 0;
    this.right = 0;
    let at = 0;
    for (const table of [p, s])
      for (let i = 0; i < table.length; i += 2) {
        if (salt) {
          this.left ^= salt[at & 15];
          this.right ^= salt[(at + 1) & 15];
          at += 2;
        }
        this.encrypt();
        table[i] = this.left;
        table[i + 1] = this.right;
      }
  }
  block(data: Uint32Array, at: number): void {
    this.left = data[at];
    this.right = data[at + 1];
    this.encrypt();
    data[at] = this.left;
    data[at + 1] = this.right;
  }
}

const wordsOf = (bytes: Uint8Array): Uint32Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Uint32Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(i * 4));
};
const MAGIC = wordsOf(new TextEncoder().encode('OxychromaticBlowfishSwatDynamite'));

function bcryptHash(password: Uint8Array, salt: Uint8Array): Uint8Array {
  const [key, extra] = [wordsOf(password), wordsOf(salt)];
  const cipher = new Blowfish();
  cipher.expand(key, extra);
  for (let i = 0; i < 64; i++) {
    cipher.expand(extra);
    cipher.expand(key);
  }
  const data = MAGIC.slice();
  for (let i = 0; i < 64; i++) for (let at = 0; at < 8; at += 2) cipher.block(data, at);
  const out = new Uint8Array(32);
  const view = new DataView(out.buffer);
  data.forEach((word, i) => view.setUint32(i * 4, word, true));
  return out;
}

const sha512 = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-512', data.slice()));

/** `pause` runs between rounds, so that the page stays alive during the work. */
export async function bcryptPbkdf(
  password: Uint8Array,
  salt: Uint8Array,
  length: number,
  rounds: number,
  pause?: () => Promise<void>
): Promise<Uint8Array> {
  const key = new Uint8Array(length);
  const stride = Math.ceil(length / 32);
  const amount = Math.ceil(length / stride);
  const secret = await sha512(password);
  for (let count = 1; count <= stride; count++) {
    const counted = new Uint8Array(salt.length + 4);
    counted.set(salt);
    new DataView(counted.buffer).setUint32(salt.length, count);
    let block = bcryptHash(secret, await sha512(counted));
    const sum = block.slice();
    for (let i = 1; i < rounds; i++) {
      block = bcryptHash(secret, await sha512(block));
      for (let j = 0; j < 32; j++) sum[j] ^= block[j];
      if (i % 4 === 0) await pause?.();
    }
    for (let i = 0; i < amount; i++) {
      const at = i * stride + count - 1;
      if (at < length) key[at] = sum[i];
    }
  }
  return key;
}
