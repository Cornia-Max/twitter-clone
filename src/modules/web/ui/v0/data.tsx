import { useState } from 'react';
import cn from 'clsx';
import { Database, Plus, Trash2 } from 'lucide-react';
import { databaseAt, quoted, run, tablesOf, useDatabase } from '../../engine/v0/turso';
import { Button, IconButton, Input } from '../vercel/kit/controls';
import { Empty, Modal } from '../vercel/kit/surface';
import type { HostingProject } from '@/contracts/web';
import type { Table } from '../../engine/v0/turso';

type Cell = string | number | null;
const PAGE = 50;
/** Hashes are of no use to anybody, the owner included. */
const HIDDEN = /^(password|token|secret)$/;

function shown(column: string, value: Cell): string {
  if (value === null) return '';
  if (HIDDEN.test(column)) return '••••••••';
  if (/_at$/.test(column) && typeof value === 'number' && value > 1e12)
    return new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  return String(value);
}

function Row({
  table,
  row,
  id,
  onClose
}: {
  table: Table;
  /** Undefined for a new one. */
  row?: { rowid: number; values: Cell[] };
  id: string;
  onClose: () => void;
}): React.JSX.Element {
  const [values, setValues] = useState(() =>
    Object.fromEntries(table.columns.map(({ name }, i) => [name, row ? String(row.values[i] ?? '') : '']))
  );
  const [error, setError] = useState<string>();
  const save = async (): Promise<void> => {
    const columns = table.columns.filter(({ name }) => !row || !HIDDEN.test(name));
    const typed = columns.map(({ name, type }): Cell => {
      const text = values[name];
      return text === ''
        ? null
        : /INT|REAL|NUM/i.test(type) && !Number.isNaN(Number(text))
          ? Number(text)
          : text;
    });
    try {
      if (row)
        await run(
          id,
          `UPDATE ${quoted(table.name)} SET ${columns.map(({ name }) => `${quoted(name)} = ?`).join(', ')} WHERE rowid = ?`,
          [...typed, row.rowid]
        );
      else
        await run(
          id,
          `INSERT INTO ${quoted(table.name)} (${columns.map(({ name }) => quoted(name)).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          typed
        );
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The database said no.');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={row ? 'Edit row' : 'New row'}
      action={row ? 'Save' : 'Add'}
      onAction={() => void save()}
    >
      <div className='grid gap-3 text-sm'>
        {table.columns.map(({ name, type }) => (
          <label key={name} className='grid gap-1.5'>
            <span>
              {name} <span className='text-(--faint)'>{type.toLowerCase()}</span>
            </span>
            {row && HIDDEN.test(name) ? (
              <span className='text-(--muted)'>Not shown</span>
            ) : (
              <Input
                mono
                value={values[name]}
                onChange={(event) => setValues({ ...values, [name]: event.target.value })}
              />
            )}
          </label>
        ))}
        {error && (
          <p role='alert' className='text-(--red-ink)'>
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** The project's database: what sign-ups and orders wrote, open to look at and to change. */
export function Data({ project }: { project: HostingProject }): React.JSX.Element {
  const address =
    project.env[Object.keys(project.env).find((name) => /(TURSO|LIBSQL).*URL/.test(name)) ?? ''];
  const id = databaseAt(address)?.id;
  return id ? (
    <Tables id={id} />
  ) : (
    <div className='overflow-y-auto p-5'>
      <Empty icon={<Database size={24} />} title='No database yet'>
        Ask v0 for something that keeps data, such as sign-up or orders, and connect the database on the card
        in the chat.
      </Empty>
    </div>
  );
}

export function Tables({ id }: { id: string }): React.JSX.Element {
  const tables = useDatabase(id, tablesOf);
  const [chosen, setChosen] = useState<string>();
  const [pages, setPages] = useState(1);
  const [editing, setEditing] = useState<{ rowid: number; values: Cell[] } | 'new' | null>(null);
  const table = tables?.find(({ name }) => name === chosen) ?? tables?.[0];
  const rows = useDatabase(
    table && id,
    (at) =>
      run(at, `SELECT rowid, * FROM ${quoted(table!.name)} ORDER BY rowid DESC LIMIT ${PAGE * pages}`).then(
        ({ rows: found }) =>
          found.map(([rowid, ...values]) => ({ rowid: Number(rowid), values: values as Cell[] }))
      ),
    `${table?.name}:${pages}`
  );
  if (!tables?.length)
    return (
      <div className='overflow-y-auto p-5'>
        <Empty icon={<Database size={24} />} title='The database is empty'>
          Its tables are made the first time somebody uses the site. Open the preview and sign up.
        </Empty>
      </div>
    );
  return (
    <div className='flex min-h-0 flex-1 flex-col text-sm'>
      <div
        role='tablist'
        aria-label='Tables'
        className='flex shrink-0 gap-1 overflow-x-auto border-b border-(--line) p-2'
      >
        {tables.map(({ name, count }) => (
          <button
            key={name}
            type='button'
            role='tab'
            aria-selected={name === table?.name}
            className='flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 aria-selected:bg-(--fill) aria-selected:font-medium'
            onClick={() => {
              setChosen(name);
              setPages(1);
            }}
          >
            {name} <span className='text-(--muted)'>{count}</span>
          </button>
        ))}
        <Button
          look='secondary'
          className='ml-auto h-10!'
          icon={<Plus size={15} />}
          onClick={() => setEditing('new')}
        >
          Row
        </Button>
      </div>
      {table && (
        <div className='min-h-0 flex-1 overflow-auto'>
          <table className='w-max min-w-full border-collapse text-left'>
            <thead className='sticky top-0 bg-(--card)'>
              <tr>
                {table.columns.map(({ name }) => (
                  <th key={name} className='border-b border-(--edge) px-3 py-2.5 font-medium'>
                    {name}
                  </th>
                ))}
                <th className='border-b border-(--edge)' />
              </tr>
            </thead>
            <tbody>
              {rows?.map((row) => (
                <tr key={row.rowid} className='hover:bg-(--hover)'>
                  {row.values.map((value, i) => (
                    <td key={table.columns[i]?.name} className='max-w-60 border-b border-(--line) p-0'>
                      <button
                        type='button'
                        className={cn(
                          'block min-h-11 w-full truncate px-3 text-left',
                          value === null && 'text-(--faint)'
                        )}
                        onClick={() => setEditing(row)}
                      >
                        {value === null ? 'empty' : shown(table.columns[i]?.name ?? '', value)}
                      </button>
                    </td>
                  ))}
                  <td className='border-b border-(--line) px-1'>
                    <IconButton
                      label='Delete row'
                      className='size-10!'
                      onClick={() =>
                        void run(id, `DELETE FROM ${quoted(table.name)} WHERE rowid = ?`, [row.rowid])
                      }
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!table.count && <p className='p-8 text-center text-(--muted)'>No rows yet.</p>}
          {table.count > PAGE * pages && (
            <Button look='secondary' className='m-3' onClick={() => setPages(pages + 1)}>
              Show more
            </Button>
          )}
        </div>
      )}
      {editing && table && (
        <Row
          key={editing === 'new' ? 'new' : editing.rowid}
          id={id}
          table={table}
          row={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
