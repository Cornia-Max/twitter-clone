/**
 * Node's crypto for functions. The stand-in of esm.sh has no hashes and no HMAC, so nobody could check a signature or a
 * password with it.
 */
export const NODE_CRYPTO = `
import * as rest from 'https://esm.sh/node/crypto.mjs';
import { Buffer } from 'https://esm.sh/node/buffer.mjs';
import { hmac } from 'https://esm.sh/@noble/hashes@1.8.0/hmac?target=es2022';
import { sha224, sha256, sha384, sha512 } from 'https://esm.sh/@noble/hashes@1.8.0/sha2?target=es2022';
import { md5, sha1 } from 'https://esm.sh/@noble/hashes@1.8.0/legacy?target=es2022';
import { pbkdf2 as derive } from 'https://esm.sh/@noble/hashes@1.8.0/pbkdf2?target=es2022';
import { scrypt as stretch } from 'https://esm.sh/@noble/hashes@1.8.0/scrypt?target=es2022';

const KINDS = { md5, sha1, sha224, sha256, sha384, sha512 };
const kind = (name) => {
  const found = KINDS[String(name).toLowerCase().replace(/^rsa-/, '').replace('-', '')];
  if (!found) throw new Error('Digest method not supported');
  return found;
};
const bytes = (data, encoding) =>
  typeof data === 'string'
    ? Uint8Array.from(Buffer.from(data, encoding || 'utf8'))
    : ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
const wrap = (state) => {
  let done = false;
  const self = {
    update(data, encoding) {
      if (done) throw new Error('Digest already called');
      state.update(bytes(data, encoding));
      return self;
    },
    digest(encoding) {
      if (done) throw new Error('Digest already called');
      done = true;
      const out = Buffer.from(state.digest());
      return encoding && encoding !== 'buffer' ? out.toString(encoding) : out;
    }
  };
  return self;
};
const later = (work) => (...args) => {
  const callback = args.pop();
  let out, error = null;
  try { out = work(...args); } catch (e) { error = e; }
  queueMicrotask(() => callback(error, out));
};
export const getHashes = () => Object.keys(KINDS);
export const createHash = (name) => wrap(kind(name).create());
export const createHmac = (name, key) => wrap(hmac.create(kind(name), bytes(key)));
export const hash = (name, data, encoding = 'hex') => createHash(name).update(data).digest(encoding);
export const timingSafeEqual = (a, b) => {
  const [x, y] = [bytes(a), bytes(b)];
  if (x.length !== y.length) throw new RangeError('Input buffers must have the same byte length');
  let differs = 0;
  for (let i = 0; i < x.length; i++) differs |= x[i] ^ y[i];
  return differs === 0;
};
export const randomBytes = (size, callback) => {
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i += 65536) globalThis.crypto.getRandomValues(out.subarray(i, i + 65536));
  return callback ? void queueMicrotask(() => callback(null, out)) : out;
};
export const randomInt = (min, max) => {
  if (max === undefined) [min, max] = [0, min];
  return min + Math.floor((randomBytes(6).readUIntBE(0, 6) / 2 ** 48) * (max - min));
};
export const randomUUID = () => globalThis.crypto.randomUUID();
export const pbkdf2Sync = (password, salt, c, dkLen, name) =>
  Buffer.from(derive(kind(name), bytes(password), bytes(salt), { c, dkLen }));
export const pbkdf2 = later(pbkdf2Sync);
export const scryptSync = (password, salt, dkLen, options = {}) =>
  Buffer.from(
    stretch(bytes(password), bytes(salt), {
      N: options.N ?? options.cost ?? 16384,
      r: options.r ?? options.blockSize ?? 8,
      p: options.p ?? options.parallelization ?? 1,
      dkLen
    })
  );
export const scrypt = later(scryptSync);
export const webcrypto = globalThis.crypto;
export const subtle = globalThis.crypto.subtle;
export * from 'https://esm.sh/node/crypto.mjs';
export default {
  ...rest.default, getHashes, createHash, createHmac, hash, timingSafeEqual, randomBytes, randomInt, randomUUID,
  pbkdf2, pbkdf2Sync, scrypt, scryptSync, webcrypto, subtle
};
`;

/**
 * Stripe's package comes in its build for browsers and workers, which can check a webhook only with
 * constructEventAsync. In Node, where the player's functions run, constructEvent works too.
 */
export const asInNode = (url: string, text: string): string => {
  if (!url.startsWith('https://esm.sh/stripe@')) return text;
  const found = text.replace(
    /computeHMACSignature\((\w+),(\w+)\)\{throw new \w+\("SubtleCryptoProvider[^"]*"\)\}/,
    "computeHMACSignature($1,$2){return stripeHmac('sha256',$2).update($1,'utf8').digest('hex')}"
  );
  return found === text ? text : `import{createHmac as stripeHmac}from"crypto";${found}`;
};
