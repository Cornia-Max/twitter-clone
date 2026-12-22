import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { liveInstances, note } from './instances';
import type { Machine } from '@/contracts/compute';
import type { ShellSession } from '@/contracts/runtime';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

export interface StartupConfig {
  packages: string[];
  runcmd: string[];
}

/** A YAML list item without its quotes. */
const scalar = (text: string): string => {
  const value = text.trim();
  const quoted = /^(["'])(.*)\1$/.exec(value);
  if (!quoted) return value;
  return quoted[1] === '"' ? quoted[2].replace(/\\(["\\])/g, '$1') : quoted[2].replace(/''/g, "'");
};

/** `packages` and `runcmd` of the box, for the API and to see whether there is anything in it. The machine reads the whole text itself. */
export function parseStartup(text: string): StartupConfig {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const config: StartupConfig = { packages: [], runcmd: [] };
  if (!/^#cloud-config\b/.test(text.trimStart())) {
    config.runcmd = lines.map((line) => line.trimStart()).filter((line) => line && !line.startsWith('#'));
    return config;
  }
  let list: string[] | null = null;
  let block: { indent: number; lines: string[] } | null = null;
  const closeBlock = (): void => {
    if (block && list) list.push(block.lines.join('\n').trim());
    block = null;
  };
  for (const line of lines) {
    const indent = line.length - line.trimStart().length;
    if (block && (!line.trim() || indent > block.indent)) {
      block.lines.push(line.slice(block.indent + 2));
      continue;
    }
    closeBlock();
    const key = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (key) {
      list = key[1] === 'packages' ? config.packages : key[1] === 'runcmd' ? config.runcmd : null;
      const inline = /^\[(.*)\]$/.exec(key[2].trim());
      if (inline && list) list.push(...inline[1].split(',').map(scalar).filter(Boolean));
      continue;
    }
    const item = /^(\s*)- ?(.*)$/.exec(line);
    if (!item || !list) continue;
    if (/^[|>][-+]?$/.test(item[2].trim())) block = { indent, lines: [] };
    else {
      const words = /^\[(.*)\]$/.exec(item[2].trim());
      list.push(words ? words[1].split(',').map(scalar).join(' ') : scalar(item[2]));
    }
  }
  closeBlock();
  return config;
}

/** The same as a file, for what comes in through the API. */
export const toCloudConfig = ({ packages, runcmd }: StartupConfig): string =>
  [
    '#cloud-config',
    packages.length && `packages:\n${packages.map((name) => `  - ${name}`).join('\n')}`,
    runcmd.length &&
      `runcmd:\n${runcmd
        .map(
          (line) =>
            `  - |\n${line
              .split('\n')
              .map((l) => `    ${l}`)
              .join('\n')}`
        )
        .join('\n')}`
  ]
    .filter(Boolean)
    .join('\n');

/** Characters a startup script may have. Whole programs travel in one file, so it is a few megabytes. */
export const STARTUP_LIMIT = 8_000_000;

/** The user data of the machine: exactly what was given. Bare commands get the line that makes them a script. */
export const userData = (text: string): string =>
  /^(#!|#cloud-config\b)/.test(text) ? text : `#!/bin/bash\n${text}`;

/** Scripts longer than this stand in a file of their own instead of in the record of the machine. */
const LONG = 20_000;
const STORE = 'spheron-startup';
/** What the record of the machine shows of a script. */
export const excerpt = (text: string): string =>
  text.length <= LONG
    ? text
    : `${text.slice(0, 4000).replace(/\n[^\n]*$/, '')}\n\n[${(text.length - 4000).toLocaleString('en-US')} more characters]`;
export async function keepStartup(id: Id, text: string): Promise<void> {
  if (text.length > LONG) await vfs.write(STORE, `/${id}`, text);
}
const startupOf = async (machine: Machine): Promise<string> =>
  vfs.readText(STORE, `/${machine.id}`).catch(() => machine.startCommand ?? '');

export interface StartupRun {
  startedAt: Ms;
  finishedAt?: Ms;
  exitCode?: number;
  /** The page was closed or reloaded in the middle of it. */
  cutOff?: boolean;
}
export const startup = createSlice('spheron_startup', () => ({
  runs: {} as Record<Id, StartupRun>
}));

export const LOG = '/var/log/cloud-init-output.log';
const FILE = '/var/lib/cloud/instance/user-data.txt';
/** Marks the end of a pasted file. No script contains it. */
const END = 'EOF_SPHERON_STARTUP';
const busy = new Set<Id>();

const io = { out: () => undefined, err: () => undefined, readLine: async () => '', cols: 120, rows: 40 };
/** A shell on the machine. It has one login name in the runtime, so root's work goes through sudo. */
const shellOn = (machine: Machine): ShellSession =>
  service('runtime').openShell({
    machineId: machine.id,
    volume: machine.volume,
    cwd: '/',
    user: machine.ssh.user,
    host: machine.ssh.host
  });

async function runStartup(machine: Machine): Promise<void> {
  if (!machine.startCommand || !tryService('runtime') || busy.has(machine.id)) return;
  busy.add(machine.id);
  const startedAt = clock.now();
  startup.set((s) => void (s.runs[machine.id] = { startedAt }));
  const shell = shellOn(machine);
  try {
    const text = userData(await startupOf(machine));
    await shell.run(`sudo tee ${FILE} > /dev/null <<'${END}'\n${text.replace(/\n$/, '')}\n${END}`, io);
    await shell.run(`sudo chmod 600 ${FILE}`, io);
    // cloud-init does the rest as root, before anybody has logged in.
    const prepared = await shell.run(`sudo sh -c 'cloud-init init >> ${LOG} 2>&1'`, io);
    const ran = await shell.run(`sudo sh -c 'cloud-init modules --mode=final >> ${LOG} 2>&1'`, io);
    const exitCode = ran || prepared;
    const finishedAt = clock.now();
    startup.set((s) => void (s.runs[machine.id] = { startedAt, finishedAt, exitCode }));
    note(machine.id, {
      title: exitCode ? 'Startup script failed' : 'Startup script finished',
      detail: exitCode
        ? `It ended with exit code ${exitCode}. The output is in ${LOG}.`
        : `The output is in ${LOG}.`,
      by: 'You',
      tone: exitCode ? 'act' : 'good'
    });
  } finally {
    shell.dispose();
    busy.delete(machine.id);
  }
}

/**
 * What runs on a machine is computed by the page, so a script stops with it. It is not started again by itself: mkfs, git
 * clone and a training from step 0 are no good a second time, and only the player knows whether theirs can take it.
 */
async function reportCutOff(machine: Machine): Promise<void> {
  if (!tryService('runtime') || busy.has(machine.id)) return;
  busy.add(machine.id);
  startup.set((s) => void (s.runs[machine.id].cutOff = true));
  note(machine.id, {
    title: 'Startup script was cut off',
    detail: `Mirrorworld was closed or reloaded while it ran. Run it again on this page. The output up to then is in ${LOG}.`,
    by: 'You',
    tone: 'act'
  });
  const shell = shellOn(machine);
  try {
    const line =
      '\n[mirrorworld] The page was closed or reloaded here, and the startup script stopped with it. Everything it had written is on the disk. Run it again from the page of this machine in Spheron, or with: sudo sh -c "/var/lib/cloud/instance/scripts/*"';
    // Whoever waits for `cloud-init status --wait` gets an answer.
    const error = "('scripts_user', 'cut off before it was finished')";
    const status = JSON.stringify({
      v1: { stage: null, start: machine.createdAt, finished: clock.now(), errors: [error] }
    });
    await shell.run(
      `sudo tee -a ${LOG} > /dev/null <<'${END}'\n${line}\n${END}\nsudo mkdir -p /run/cloud-init; sudo tee /run/cloud-init/status.json > /dev/null <<'${END}'\n${status}\n${END}`,
      io
    );
  } finally {
    shell.dispose();
    busy.delete(machine.id);
  }
}

/** Runs what has not run yet. */
export function runPending(): void {
  if (!tryService('runtime') || !tryService('compute')) return;
  for (const { id, startCommand, status } of liveInstances()) {
    if (!startCommand || status !== 'running' || busy.has(id)) continue;
    const run = startup.get().runs[id];
    const machine = service('compute').machine(id);
    if (!machine || run?.finishedAt || run?.cutOff) continue;
    void (run ? reportCutOff(machine) : runStartup(machine));
  }
}

/** The player's decision, after it was cut off or failed. */
export function runAgain(id: Id): void {
  const machine = tryService('compute')?.machine(id);
  if (machine?.status === 'running') void runStartup(machine);
}

export const watchStartups = (): Unsubscribe =>
  bus.on('machine.status', ({ machine }) => {
    if (machine.status === 'running') setTimeout(runPending, 0);
  });
