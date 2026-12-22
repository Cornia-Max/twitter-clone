/** SQLite itself, compiled for the browser (sql.js, 650 kB, cached afterwards). */

export type SqlValue = string | number | Uint8Array | null;

export interface Statement {
  bind(values?: SqlValue[] | Record<string, SqlValue>): boolean;
  step(): boolean;
  get(): SqlValue[];
  getColumnNames(): string[];
  free(): boolean;
}
export interface Database {
  prepare(sql: string): Statement;
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[];
  getRowsModified(): number;
  export(): Uint8Array;
  close(): void;
}
export interface Sqlite {
  Database: new (data?: Uint8Array) => Database;
}

const BASE = 'https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist';

let loading: Promise<Sqlite> | undefined;

export function sqlite(): Promise<Sqlite> {
  loading ??= (async () => {
    const response = await fetch(`${BASE}/sql-wasm.js`);
    if (!response.ok) throw new Error('The database engine could not be loaded.');
    // The package is CommonJS; a module around it gives back what it exports. It assigns to `module` later on.
    const source = `let module = { exports: {} }; let exports = module.exports;\n${await response.text()}\nexport default module.exports;`;
    const address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const { default: init } = (await import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ address
    )) as { default: (options: { locateFile: (file: string) => string }) => Promise<Sqlite> };
    URL.revokeObjectURL(address);
    return init({ locateFile: (file) => `${BASE}/${file}` });
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}

/** Tests bring their own. */
export function setSqlite(engine: Sqlite | undefined): void {
  loading = engine && Promise.resolve(engine);
}
