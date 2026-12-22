import { useMemo } from 'react';
import { useNow } from '@/kernel/clock';
import {
  finder,
  matches,
  meanOf,
  pointsOf,
  RUN_COLOURS,
  showValue,
  sortRuns,
  valueOf
} from '../engine/series';
import type { Run } from '../engine/runs';
import type { Line, WorkspaceView } from '../engine/series';

/** The runs of a list, after search, filters and order. */
export function useListed(runs: Run[], view: WorkspaceView, query: string): Run[] {
  const now = useNow(10_000);
  return useMemo(() => {
    const found = finder(query);
    const passed = runs.filter(
      (run) => found(run.name) && view.filters.every((filter) => matches(run, filter, now))
    );
    return sortRuns(passed, view.sort, now) as Run[];
  }, [runs, view.filters, view.sort, query, now]);
}

export interface RunGroup {
  id: string;
  label: string;
  color: string;
  runs: Run[];
}
export function groupsOf(runs: Run[], key: string): RunGroup[] {
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    const label = `${key.replace(/^config\./, '')}: ${showValue(valueOf(run, key, 0))}`;
    groups.set(label, [...(groups.get(label) ?? []), run]);
  }
  return [...groups].map(([label, list], i) => ({
    id: label,
    label,
    color: RUN_COLOURS[i % RUN_COLOURS.length],
    runs: list
  }));
}

/** What a chart of one metric draws: a line for each run, or for each group. */
export function linesOf(runs: Run[], metric: string, view: WorkspaceView): Line[] {
  const lines = view.group
    ? groupsOf(runs, view.group).map(({ id, label, color, runs: members }) => ({
        id,
        name: label,
        color,
        runs: members.length,
        points: meanOf(members.map((run) => pointsOf(run, metric, view.xAxis)))
      }))
    : runs.map((run) => ({
        id: run.id,
        name: run.name,
        color: run.color,
        runs: 1,
        points: pointsOf(run, metric, view.xAxis)
      }));
  return lines.filter(({ points }) => points.length > 0);
}
