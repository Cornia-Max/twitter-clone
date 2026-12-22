import { useEffect, useState } from 'react';
import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { newId, newToken } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { sqlite } from './sqlite';
import type { Id, Ms } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Database, SqlValue } from './sqlite';

/**
 * Turso: databases of this world. Real SQLite files, one volume each, answered over the same HTTP protocol the real service
 * speaks, so `@libsql/client` and plain `fetch` both work.
 */
export interface TursoDb {
  id: Id;
  /** 'larkfield' */
  name: string;
  /** 'larkfield-alexr.turso.io' */
  host: string;
  createdAt: Ms;
  /** Keys that open it. Taken back ones are gone from here. */
  tokens: { id: Id; secret: string; at: Ms }[];
}

export const turso = createSlice('turso', () => ({ databases: {} as Record<Id, TursoDb> }));

const volumeOf = (id: Id): string => `db_${id}`;
const FILE = '/data.sqlite';

/** Looks like the tokens Turso hands out: three parts, the first one always the same. */
const newJwt = (): string => `eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.${newToken('', 96)}.${newToken('', 86)}`;

export function createDatabase(name: string, org: string): TursoDb {
  const taken = new Set(Object.values(turso.get().databases).map(({ host }) => host));
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'app';
  let free = base;
  for (let i = 2; taken.has(`${free}-${org}.turso.io`); i++) free = `${base}-${i}`;
  const db: TursoDb = {
    id: newId('db'),
    name: free,
    host: `${free}-${org}.turso.io`,
    createdAt: clock.now(),
    tokens: []
  };
  turso.set((s) => void (s.databases[db.id] = db));
  return db;
}

export function createDbToken(id: Id): { id: Id; secret: string } {
  const token = { id: newId('tok'), secret: newJwt(), at: clock.now() };
  turso.set((s) => void s.databases[id]?.tokens.push(token));
  return token;
}
export const revokeDbToken = (id: Id, token: Id): void =>
  turso.set((s) => {
    const db = s.databases[id];
    if (db) db.tokens = db.tokens.filter((one) => one.id !== token);
  });

export const databaseAt = (address: string | undefined): TursoDb | undefined => {
  const host = address
    ?.replace(/^\w+:\/\//, '')
    .split(/[/?]/)[0]
    .toLowerCase();
  return host ? Object.values(turso.get().databases).find((db) => db.host === host) : undefined;
};

/* -------------------------------------------------------- files --------------------------------------------------- */

interface Open {
  db: Database;
  saving?: ReturnType<typeof setTimeout>;
}
const opened = new Map<Id, Promise<Open>>();
const watchers = new Map<Id, Set<() => void>>();

function open(id: Id): Promise<Open> {
  let found = opened.get(id);
  if (!found) {
    found = (async () => {
      const { Database } = await sqlite();
      const saved = (await vfs.exists(volumeOf(id), FILE)) ? await vfs.read(volumeOf(id), FILE) : undefined;
      return { db: new Database(saved?.length ? saved : undefined) };
    })();
    opened.set(id, found);
    found.catch(() => opened.delete(id));
  }
  return found;
}

const save = async (id: Id, one: Open): Promise<void> => {
  clearTimeout(one.saving);
  one.saving = undefined;
  await vfs.write(volumeOf(id), FILE, one.db.export());
};

function changed(id: Id, one: Open): void {
  // Written soon, not at once: a sign-up is several statements.
  one.saving ??= setTimeout(() => void save(id, one), 250);
  for (const tell of watchers.get(id) ?? []) tell();
}

export interface Result {
  columns: string[];
  rows: SqlValue[][];
  affected: number;
  lastId: number;
}

const WRITES =
  /^\s*(insert|update|delete|replace|create|drop|alter|begin|commit|rollback|vacuum|reindex|with)/i;

/** Runs one statement. Throws SQLite's own message. */
export async function run(
  id: Id,
  sql: string,
  args: SqlValue[] | Record<string, SqlValue> = []
): Promise<Result> {
  const one = await open(id);
  const statement = one.db.prepare(sql);
  try {
    statement.bind(args);
    const columns = statement.getColumnNames();
    const rows: SqlValue[][] = [];
    while (statement.step()) rows.push(statement.get());
    const writes = WRITES.test(sql);
    const lastId = writes ? Number(one.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] ?? 0) : 0;
    const affected = writes ? one.db.getRowsModified() : 0;
    if (writes) changed(id, one);
    return { columns, rows, affected, lastId };
  } finally {
    statement.free();
  }
}

export async function runScript(id: Id, sql: string): Promise<void> {
  const one = await open(id);
  one.db.exec(sql);
  changed(id, one);
}

export async function removeDatabase(id: Id): Promise<void> {
  const one = await opened.get(id)?.catch(() => undefined);
  clearTimeout(one?.saving);
  one?.db.close();
  opened.delete(id);
  turso.set((s) => void delete s.databases[id]);
  await vfs.removeVolume(volumeOf(id));
}

/* -------------------------------------------------------- tables -------------------------------------------------- */

export interface Column {
  name: string;
  type: string;
  key: boolean;
  required: boolean;
}
export interface Table {
  name: string;
  columns: Column[];
  count: number;
}

export const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`;

export async function tablesOf(id: Id): Promise<Table[]> {
  const { rows } = await run(
    id,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
  );
  const tables: Table[] = [];
  for (const [name] of rows) {
    const table = String(name);
    const { rows: columns } = await run(id, `PRAGMA table_info(${quoted(table)})`);
    const { rows: counted } = await run(id, `SELECT count(*) FROM ${quoted(table)}`);
    tables.push({
      name: table,
      columns: columns.map(([, column, type, required, , key]) => ({
        name: String(column),
        type: String(type ?? ''),
        required: !!required,
        key: !!key
      })),
      count: Number(counted[0]?.[0] ?? 0)
    });
  }
  return tables;
}

/** Calls again whenever somebody wrote into the database, a visitor of the site included. */
export function useDatabase<T>(id: Id | undefined, read: (id: Id) => Promise<T>, key = ''): T | undefined {
  const [found, setFound] = useState<{ of: string; value: T | undefined }>();
  const of = `${id}:${key}`;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = (): void =>
      void read(id).then(
        (value) => alive && setFound({ of, value }),
        () => alive && setFound({ of, value: undefined })
      );
    const mine = watchers.get(id) ?? new Set();
    watchers.set(id, mine.add(load));
    load();
    return () => {
      alive = false;
      mine.delete(load);
    };
    // `read` is written inline; `key` says when it asks for something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of]);
  // Rows of one table never stand under the columns of another.
  return id && found?.of === of ? found.value : undefined;
}

/* --------------------------------------------------- the HTTP protocol -------------------------------------------- */

interface Wire {
  type: 'null' | 'integer' | 'float' | 'text' | 'blob';
  value?: string | number;
  base64?: string;
}
interface Stmt {
  sql?: string;
  sql_id?: number;
  args?: Wire[];
  named_args?: { name: string; value: Wire }[];
}
interface Condition {
  type: 'ok' | 'error' | 'not' | 'and' | 'or' | 'is_autocommit';
  step?: number;
  cond?: Condition;
  conds?: Condition[];
}
interface Ask {
  type: string;
  stmt?: Stmt;
  sql?: string;
  sql_id?: number;
  batch?: { steps: { stmt: Stmt; condition?: Condition }[] };
}

const fromWire = ({ type, value, base64 }: Wire): SqlValue =>
  type === 'null'
    ? null
    : type === 'integer' || type === 'float'
      ? Number(value)
      : type === 'blob'
        ? Uint8Array.from(atob(base64 ?? ''), (c) => c.charCodeAt(0))
        : String(value);

const toWire = (value: SqlValue): Wire =>
  value === null
    ? { type: 'null' }
    : typeof value === 'number'
      ? Number.isInteger(value)
        ? { type: 'integer', value: String(value) }
        : { type: 'float', value }
      : typeof value === 'string'
        ? { type: 'text', value }
        : { type: 'blob', base64: btoa(String.fromCharCode(...value)) };

const shape = ({ columns, rows, affected, lastId }: Result): Record<string, unknown> => ({
  cols: columns.map((name) => ({ name, decltype: null })),
  rows: rows.map((row) => row.map(toWire)),
  affected_row_count: affected,
  last_insert_rowid: String(lastId),
  replication_index: null,
  rows_read: rows.length,
  rows_written: affected,
  query_duration_ms: 0.2
});

const failed = (error: unknown): { message: string; code: string } => ({
  message: `SQLite error: ${error instanceof Error ? error.message : String(error)}`,
  code: /constraint/i.test(String(error)) ? 'SQLITE_CONSTRAINT' : 'SQLITE_ERROR'
});

const json = (status: number, body: unknown): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json', server: 'turso' },
  body: JSON.stringify(body)
});

export async function answerTurso(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const db = databaseAt(url.hostname);
  if (!db) return json(404, { error: `Namespace \`${url.hostname.split('.')[0]}\` doesn't exist` });
  const authorization = request.headers.authorization ?? request.headers.Authorization ?? '';
  const secret = authorization.replace(/^Bearer /i, '');
  if (!db.tokens.some((token) => token.secret === secret))
    return json(401, {
      error: 'Unauthorized: the auth token is missing, expired or belongs to another database'
    });
  if (!/^\/(v2|v3)\/pipeline$/.test(url.pathname) || request.method !== 'POST')
    return url.pathname === '/v2' || url.pathname === '/v3'
      ? { status: 200, headers: {}, body: '' }
      : json(404, { error: 'Not found' });

  const { requests = [] } = JSON.parse(request.body || '{}') as { requests?: Ask[] };
  const stored = new Map<number, string>();
  const execute = ({ sql, sql_id, args = [], named_args = [] }: Stmt): Promise<Result> =>
    run(
      db.id,
      sql ?? stored.get(sql_id ?? -1) ?? '',
      named_args.length
        ? Object.fromEntries(
            named_args.map(({ name, value }) => [/^[:@$]/.test(name) ? name : `:${name}`, fromWire(value)])
          )
        : args.map(fromWire)
    );
  const results: unknown[] = [];
  for (const ask of requests)
    try {
      let result: unknown;
      if (ask.type === 'execute') result = shape(await execute(ask.stmt ?? {}));
      else if (ask.type === 'batch') {
        const done: (Record<string, unknown> | null)[] = [];
        const errors: ({ message: string } | null)[] = [];
        const holds = (cond?: Condition): boolean =>
          !cond ||
          (cond.type === 'ok'
            ? !!done[cond.step!]
            : cond.type === 'error'
              ? !!errors[cond.step!]
              : cond.type === 'not'
                ? !holds(cond.cond)
                : cond.type === 'and'
                  ? !!cond.conds?.every(holds)
                  : cond.type === 'or'
                    ? !!cond.conds?.some(holds)
                    : true);
        for (const { stmt, condition } of ask.batch?.steps ?? []) {
          let good: Record<string, unknown> | null = null;
          let bad: { message: string; code: string } | null = null;
          if (holds(condition))
            try {
              good = shape(await execute(stmt));
            } catch (error) {
              bad = failed(error);
            }
          done.push(good);
          errors.push(bad);
        }
        result = { step_results: done, step_errors: errors, replication_index: null };
      } else if (ask.type === 'sequence')
        await runScript(db.id, ask.sql ?? stored.get(ask.sql_id ?? -1) ?? '');
      else if (ask.type === 'store_sql') stored.set(ask.sql_id ?? 0, ask.sql ?? '');
      else if (ask.type === 'get_autocommit') result = undefined;
      results.push({
        type: 'ok',
        response: {
          type: ask.type,
          ...(result !== undefined && { result }),
          ...(ask.type === 'get_autocommit' && { is_autocommit: true })
        }
      });
    } catch (error) {
      results.push({ type: 'error', error: failed(error) });
    }
  return json(200, { baton: null, base_url: null, results });
}
