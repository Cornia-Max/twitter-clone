/** Library files v0 puts into a project that keeps something: plain code the player can open, read and change. */

export const DB = String.raw`import own from '../db/tables';
import { coreTables } from './core-tables';

export type Value = string | number | null;

const address = (process.env.TURSO_DATABASE_URL ?? '').replace(/^libsql:/, 'https:').replace(/\/$/, '');

type Cell = { type: string; value?: string | number };
type Answer = { type: string; error?: { message: string }; response?: { result?: { cols: { name: string }[]; rows: Cell[][] } } };

const wire = (value: Value) =>
  value === null || value === undefined
    ? { type: 'null' }
    : typeof value === 'number'
      ? Number.isInteger(value) ? { type: 'integer', value: String(value) } : { type: 'float', value }
      : { type: 'text', value: String(value) };

const plain = (cell: Cell): Value =>
  cell.type === 'null' ? null : cell.type === 'integer' || cell.type === 'float' ? Number(cell.value) : String(cell.value);

async function send(statements: { sql: string; args?: Value[] }[]): Promise<Answer[]> {
  if (!address) throw new Error('The database is not connected yet. TURSO_DATABASE_URL is missing.');
  const response = await fetch(address + '/v2/pipeline', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + process.env.TURSO_AUTH_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({
      requests: [
        ...statements.map(({ sql, args = [] }) => ({ type: 'execute', stmt: { sql, args: args.map(wire) } })),
        { type: 'close' }
      ]
    })
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error ?? 'The database did not answer.');
  const results: Answer[] = answer.results;
  const failed = results.find((result) => result.type === 'error');
  if (failed) throw new Error(failed.error?.message);
  return results;
}

let prepared: Promise<unknown> | undefined;
/** Creates the tables that are missing. Once per running instance. */
const ready = () => {
  prepared ??= send([...coreTables, ...own].map((sql) => ({ sql })));
  prepared.catch(() => (prepared = undefined));
  return prepared;
};

/** Every row the statement gives back. Values go into the ? marks, never into the text. */
export async function query<T = Record<string, Value>>(sql: string, args: Value[] = []): Promise<T[]> {
  await ready();
  const [answer] = await send([{ sql, args }]);
  const result = answer.response?.result;
  return (result?.rows ?? []).map(
    (row) => Object.fromEntries(row.map((cell, i) => [result!.cols[i].name, plain(cell)])) as T
  );
}

export async function one<T = Record<string, Value>>(sql: string, args: Value[] = []): Promise<T | undefined> {
  return (await query<T>(sql, args))[0];
}

export const newId = () => crypto.randomUUID();
`;

export const OWN_TABLES = String.raw`/** The tables of this site, besides accounts and subscriptions. */
const tables: string[] = [];

export default tables;
`;

const USERS = [
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS resets (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)'
];
const SUBSCRIPTIONS = [
  'CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL, price TEXT NOT NULL, status TEXT NOT NULL, customer TEXT, ends_at INTEGER, updated_at INTEGER NOT NULL)'
];

const ORDERS = [
  'CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, number INTEGER NOT NULL, product TEXT NOT NULL, amount INTEGER NOT NULL, quantity INTEGER NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, address TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER, token TEXT)'
];

const MESSAGES = [
  'CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, about TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, fields TEXT NOT NULL, created_at INTEGER NOT NULL)'
];

export const coreTables = (kits: string[]): string => {
  const list = [
    ...(kits.includes('auth') ? USERS : []),
    ...(kits.includes('billing') ? SUBSCRIPTIONS : []),
    ...(kits.includes('shop') ? ORDERS : []),
    ...(kits.includes('inbox') ? MESSAGES : [])
  ];
  return `/** Accounts${kits.includes('billing') ? ' and subscriptions' : ''}${kits.includes('shop') ? ' and orders' : ''}. Written by the sign-up and payment code. */\nexport const coreTables: string[] = [\n${list.map((sql) => `  '${sql}'`).join(',\n')}\n];\n`;
};

export const CRYPTO = String.raw`/** SHA-256 and what is built on it, in plain code: it runs the same everywhere. */
const K: number[] = [];
const H0: number[] = [];
{
  const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) | 0;
  for (let n = 2; K.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (H0.length < 8) H0.push(frac(Math.sqrt(n)));
    K.push(frac(Math.cbrt(n)));
  }
}

const bytes = (text: string) => new TextEncoder().encode(text);
export const hex = (data: Uint8Array) => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');

export function sha256(data: Uint8Array): Uint8Array {
  const size = ((data.length + 8) >> 6 << 6) + 64;
  const block = new Uint8Array(size);
  block.set(data);
  block[data.length] = 0x80;
  const view = new DataView(block.buffer);
  view.setUint32(size - 8, Math.floor((data.length * 8) / 2 ** 32));
  view.setUint32(size - 4, (data.length * 8) >>> 0);
  const h = [...H0];
  const w = new Int32Array(64);
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (x + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, x].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  const out = new Uint8Array(32);
  h.forEach((v, i) => new DataView(out.buffer).setInt32(i * 4, v));
  return out;
}

export function hmac(key: Uint8Array, data: Uint8Array): Uint8Array {
  const k = new Uint8Array(64);
  k.set(key.length > 64 ? sha256(key) : key);
  const inner = new Uint8Array(64 + data.length);
  inner.set(k.map((b) => b ^ 0x36));
  inner.set(data, 64);
  const outer = new Uint8Array(96);
  outer.set(k.map((b) => b ^ 0x5c));
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

export const sign = (secret: string, text: string) => hex(hmac(bytes(secret), bytes(text)));
export const digest = (text: string) => hex(sha256(bytes(text)));

export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

const ROUNDS = 4000;
function stretch(password: string, salt: string): string {
  const key = bytes(password);
  let u = hmac(key, bytes(salt + '\0\0\0\x01'));
  const out = u.slice();
  for (let i = 1; i < ROUNDS; i++) {
    u = hmac(key, u);
    for (let j = 0; j < 32; j++) out[j] ^= u[j];
  }
  return hex(out);
}

/** Passwords are kept as salt and hash, never as they were typed. */
export function hashPassword(password: string): string {
  const salt = randomToken().slice(0, 32);
  return salt + ':' + stretch(password, salt);
}
export function checkPassword(password: string, kept: string): boolean {
  const [salt, hash] = kept.split(':');
  return same(stretch(password, salt), hash);
}
export function same(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
`;

export const MAIL = String.raw`import { site } from './site';

/** Sends a letter through Resend. */
export async function sendMail({ to, subject, text }: { to: string; subject: string; text: string }) {
  if (!process.env.RESEND_API_KEY) throw new Error('Mail is not connected yet. RESEND_API_KEY is missing.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: site.name + ' <onboarding@resend.dev>', to: [to], subject, text })
  });
  if (!response.ok) throw new Error((await response.json()).message ?? 'The mail could not be sent.');
}
`;
