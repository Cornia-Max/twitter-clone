import { useEffect, useMemo, useState } from 'react';
import { useHub } from '../../data/client';
import { parseRows, splitsOf } from '../../engine/inspect';
import { readFile } from '../../engine/repos';
import { columnStats, readStats } from '../../engine/stats';
import type { ColumnStats, ServerStats } from '../../engine/stats';
import type { RepoView } from './view';

const SERVER = 'https://datasets-server.huggingface.co';

export interface Subset {
  config: string;
  splits: { name: string; rows?: number; files?: string[] }[];
}
export interface Table {
  columns: { name: string; stats?: ColumnStats; names?: string[] }[];
  rows: Record<string, unknown>[];
  total?: number;
  loading: boolean;
  /** Why there is nothing to see. */
  problem?: string;
}

interface Sizes {
  size?: { splits?: { config: string; split: string; num_rows?: number }[] };
}
interface Splits {
  splits?: { config: string; split: string }[];
}
interface Rows {
  features?: { name: string; type: { _type?: string; dtype?: string; names?: string[] } }[];
  rows?: { row_idx: number; row: Record<string, unknown> }[];
  num_rows_total?: number;
}
interface Statistics {
  statistics?: ServerStats[];
}

/** Subsets and splits: from file names for ours, from the viewer service for real ones. */
export function useSubsets(repo: RepoView): { subsets: Subset[]; loading: boolean } {
  const q = `dataset=${encodeURIComponent(repo.id)}`;
  const splits = useHub<Splits>(repo.record ? null : `${SERVER}/splits?${q}`);
  const sizes = useHub<Sizes>(repo.record ? null : `${SERVER}/size?${q}`);
  return useMemo(() => {
    if (repo.record) {
      const found = splitsOf(repo.record.files);
      return {
        subsets: found.length
          ? [{ config: 'default', splits: found.map(({ split, files }) => ({ name: split, files })) }]
          : [],
        loading: false
      };
    }
    const subsets = new Map<string, Subset>();
    for (const { config, split } of splits.data?.splits ?? []) {
      const subset = subsets.get(config) ?? { config, splits: [] };
      subset.splits.push({
        name: split,
        rows: sizes.data?.size?.splits?.find((entry) => entry.config === config && entry.split === split)
          ?.num_rows
      });
      subsets.set(config, subset);
    }
    return { subsets: [...subsets.values()], loading: splits.loading };
  }, [repo.record, splits, sizes]);
}

export const PAGE = 100;

export function useTable(
  repo: RepoView,
  subset: string | undefined,
  split: Subset['splits'][number] | undefined,
  page: number,
  search: string
): Table {
  const record = repo.record;
  const at =
    subset && split && !record
      ? `dataset=${encodeURIComponent(repo.id)}&config=${encodeURIComponent(subset)}&split=${encodeURIComponent(split.name)}`
      : null;
  const rows = useHub<Rows>(
    at &&
      (search
        ? `${SERVER}/search?${at}&query=${encodeURIComponent(search)}&offset=${page * PAGE}&length=${PAGE}`
        : `${SERVER}/rows?${at}&offset=${page * PAGE}&length=${PAGE}`)
  );
  // Datasets that were never converted only have their first rows.
  const first = useHub<Rows>(
    at && !search && page === 0 && !rows.loading && !rows.data ? `${SERVER}/first-rows?${at}` : null
  );
  const stats = useHub<Statistics>(at && `${SERVER}/statistics?${at}`);
  const [own, setOwn] = useState<{
    id: string;
    rows: Record<string, unknown>[] | null;
    problem?: string;
  } | null>(null);
  const id = record && split ? `${record.head}:${split.name}` : null;
  useEffect(() => {
    if (!record || !split?.files || !id) return;
    let alive = true;
    void (async () => {
      const all: Record<string, unknown>[] = [];
      let problem: string | undefined;
      for (const path of split.files ?? []) {
        const file = record.files.find((entry) => entry.path === path);
        if (!file || file.nominal || /\.(parquet|arrow)$/i.test(path) || file.size > 30_000_000) {
          problem = `${path} cannot be read in the browser. JSON, JSON Lines, CSV, TSV and text files show their rows here.`;
          continue;
        }
        const found = parseRows(path, await readFile(record, path).catch(() => ''), 20_000);
        if (found) all.push(...found);
        else
          problem = `The dataset generation failed: ${path} is not valid ${path.split('.').at(-1)?.toUpperCase()}.`;
      }
      if (alive) setOwn({ id, rows: all, problem });
    })();
    return () => {
      alive = false;
    };
  }, [id, record, split]);

  return useMemo(() => {
    if (record) {
      if (!split) return { columns: [], rows: [], loading: false };
      if (own?.id !== id || !own?.rows) return { columns: [], rows: [], loading: true };
      const wanted = search.trim().toLowerCase();
      const found = wanted
        ? own.rows.filter((row) => JSON.stringify(row).toLowerCase().includes(wanted))
        : own.rows;
      const names = [...new Set(own.rows.slice(0, 200).flatMap(Object.keys))];
      return {
        columns: names.map((name) => ({ name, stats: columnStats(own.rows ?? [], name) })),
        rows: found.slice(page * PAGE, (page + 1) * PAGE),
        total: found.length,
        loading: false,
        problem: own.problem
      };
    }
    const data = rows.data ?? first.data;
    const numbers = new Map(
      (stats.data?.statistics ?? []).map((entry) => [entry.column_name, readStats(entry)])
    );
    return {
      columns: (data?.features ?? []).map(({ name, type }) => ({
        name,
        names: type.names,
        stats: numbers.get(name) ?? {
          type: type.dtype ?? type._type?.toLowerCase() ?? '',
          measure: 'values' as const
        }
      })),
      rows: (data?.rows ?? []).map(({ row }) => row),
      total: data?.num_rows_total,
      loading: rows.loading || first.loading,
      problem: data
        ? undefined
        : search
          ? 'This dataset cannot be searched right now. The index is built on the first search; try again in a minute.'
          : 'The full dataset viewer is not available for this dataset.'
    };
  }, [record, split, own, id, page, search, rows, first, stats]);
}
