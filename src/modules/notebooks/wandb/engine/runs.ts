import { useMemo } from 'react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { RUN_COLOURS } from './series';
import { wandb } from './state';
import type { TelemetryMetric } from '@/contracts/compute';
import type { TrackedRun } from '@/contracts/ml';
import type { Point } from './series';
import type { Project, RunNote } from './state';

/**
 * Runs come from whatever tracks them in this world. This site only shows them: without that service there are none, and
 * the pages say so.
 */
const fromWorld = (): TrackedRun[] => tryService('ml')?.runs() ?? [];
let source = fromWorld;
/** For looking at the pages with a script's own runs while working on them. */
export const setRunSource = (next: (() => TrackedRun[]) | null): void => void (source = next ?? fromWorld);
export const canTrack = (): boolean => source !== fromWorld || tryService('ml') !== undefined;

export interface Run extends TrackedRun {
  note: RunNote;
  color: string;
}

/** Every run that was not deleted, oldest first, under the name and colour the player gave it. Live. */
export function useRuns(project?: string): Run[] {
  const now = useNow(2000);
  const notes = wandb.use((s) => s.runs);
  return useMemo(() => {
    void now;
    const perProject = new Map<string, number>();
    return [...source()]
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((run) => {
        const n = perProject.get(run.project) ?? 0;
        perProject.set(run.project, n + 1);
        const note = notes[run.id] ?? {};
        return {
          ...run,
          name: note.name ?? run.name,
          note,
          color: note.color ?? RUN_COLOURS[n % RUN_COLOURS.length]
        };
      })
      .filter((run) => !run.note.deleted && (project === undefined || run.project === project));
  }, [now, notes, project]);
}

export interface ProjectRow extends Project {
  runs: number;
  running: number;
  lastRunAt?: number;
}
/** Projects that were created here, and those that exist because a run names them. */
export function useProjects(): ProjectRow[] {
  const runs = useRuns();
  const made = wandb.use((s) => s.projects);
  return useMemo(() => {
    const rows = new Map<string, ProjectRow>(
      made.map((project) => [project.name, { ...project, runs: 0, running: 0 }])
    );
    for (const run of runs) {
      const row = rows.get(run.project) ?? {
        name: run.project,
        description: '',
        visibility: 'private' as const,
        createdAt: run.startedAt,
        runs: 0,
        running: 0
      };
      row.runs++;
      if (run.state === 'running') row.running++;
      row.lastRunAt = Math.max(row.lastRunAt ?? 0, run.startedAt);
      rows.set(run.project, row);
    }
    return [...rows.values()].sort((a, b) => (b.lastRunAt ?? b.createdAt) - (a.lastRunAt ?? a.createdAt));
  }, [runs, made]);
}

/** The panels of W&B's "System" section that the machine under a run can answer. */
export const SYSTEM: { metric: TelemetryMetric; title: string; unit: string }[] = [
  { metric: 'gpu', title: 'GPU Utilization (%)', unit: '%' },
  { metric: 'vram', title: 'GPU Memory Allocated (%)', unit: '%' },
  { metric: 'temperature', title: 'GPU Temp (\u2103)', unit: '\u2103' },
  { metric: 'power', title: 'GPU Power Usage (W)', unit: 'W' },
  { metric: 'cpu', title: 'Process CPU Utilization (%)', unit: '%' },
  { metric: 'ram', title: 'System Memory Utilization (%)', unit: '%' },
  { metric: 'disk', title: 'Disk Utilization (%)', unit: '%' },
  { metric: 'netIn', title: 'Network Traffic, received (Mbit/s)', unit: 'Mbit/s' },
  { metric: 'netOut', title: 'Network Traffic, sent (Mbit/s)', unit: 'Mbit/s' }
];
export function systemPoints(run: TrackedRun, metric: TelemetryMetric, now: number): Point[] {
  if (!run.machineId) return [];
  const to = run.finishedAt ?? now;
  if (to <= run.startedAt) return [];
  return (
    tryService('compute')?.series(run.machineId, metric, { from: run.startedAt, to, points: 120 }) ?? []
  ).map(({ x, y }) => ({
    x: (x - run.startedAt) / 1000,
    y
  }));
}

/** What the run's machine printed while it lasted. */
export const logsOf = (run: TrackedRun, now: number): { at: number; text: string }[] =>
  run.machineId
    ? (tryService('compute')?.logs(run.machineId, 'container', 5000) ?? []).filter(
        ({ at }) => at >= run.startedAt && at <= (run.finishedAt ?? now)
      )
    : [];
