import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { liveInstances, note } from './instances';
import type { Machine } from '@/contracts/compute';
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

/** What Spheron reads from the box: of a cloud-config only `packages` and `runcmd`, of a script its non-empty lines. */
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

/** Characters a startup script may have at each operator. */
export const startupLimit = (operator: string): number =>
  operator === 'spheron-es' ? 32_768 : operator === 'spheron-ms' ? 30_000 : 49_000;

/** What the machine runs as root: one file, so that variables carry over from line to line. */
export function startupFile({ packages, runcmd }: StartupConfig, operator: string): string {
  const bash = operator === 'spheron-ms' || operator === 'data-crunch';
  return [
    bash ? '#!/bin/bash' : '#!/bin/sh',
    operator === 'data-crunch' && 'set -e',
    packages.length &&
      `export DEBIAN_FRONTEND=noninteractive\napt-get update -q\napt-get install -y -q ${packages.join(' ')}`,
    ...runcmd
  ]
    .filter(Boolean)
    .join('\n');
}

export const startup = createSlice('spheron_startup', () => ({
  runs: {} as Record<Id, { startedAt: Ms; finishedAt?: Ms; exitCode?: number }>
}));

export const LOG = '/var/log/cloud-init-output.log';
const FOLDER = '/var/lib/cloud/instance/scripts';
/** Marks the end of a pasted file. No script contains it. */
const END = 'EOF_SPHERON_STARTUP';
const busy = new Set<Id>();

const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

async function runStartup(machine: Machine): Promise<void> {
  const text = machine.startCommand;
  const runtime = tryService('runtime');
  if (!text || !runtime || busy.has(machine.id)) return;
  busy.add(machine.id);
  const startedAt = clock.now();
  startup.set((s) => void (s.runs[machine.id] = { startedAt }));
  const shell = runtime.openShell({
    machineId: machine.id,
    volume: machine.volume,
    cwd: '/',
    // A machine has one login name in the runtime, so root's work goes through sudo.
    user: machine.ssh.user,
    host: machine.ssh.host
  });
  const io = { out: () => undefined, err: () => undefined, readLine: async () => '', cols: 120, rows: 40 };
  const stamp = (at: Ms): string => new Date(at).toUTCString().replace('GMT', '+0000');
  try {
    const { operator = '' } = machine.vm ?? {};
    const script = startupFile(parseStartup(text), operator);
    const shellName = script.startsWith('#!/bin/bash') ? 'bash' : 'sh';
    const log = (line: string): Promise<number> =>
      shell.run(`echo ${quote(line)} | sudo tee -a ${LOG} > /dev/null`, io);
    await shell.run(`sudo mkdir -p ${FOLDER} /var/log`, io);
    await shell.run(`sudo tee ${FOLDER}/runcmd > /dev/null <<'${END}'\n${script}\n${END}`, io);
    await shell.run(`sudo chmod 700 ${FOLDER}/runcmd`, io);
    const upBy = (machine.startedAt ?? startedAt) - machine.createdAt;
    await log(
      `Cloud-init v. 24.4 running 'modules:final' at ${stamp(startedAt)}. Up ${(Math.min(upBy, 40_000) / 1000).toFixed(2)} seconds.`
    );
    const exitCode = await shell.run(
      `sudo HOME=/root USER=root LOGNAME=root sh -c '${shellName} ${FOLDER}/runcmd >> ${LOG} 2>&1'`,
      io
    );
    const finishedAt = clock.now();
    await log(
      `Cloud-init v. 24.4 finished at ${stamp(finishedAt)}. Datasource DataSourceConfigDrive. Up ${((finishedAt - startedAt) / 1000 + 40).toFixed(2)} seconds`
    );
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

/** Runs what has not run yet. A script cut off because the world was closed starts again, as it never finished. */
export function runPending(): void {
  if (!tryService('runtime') || !tryService('compute')) return;
  for (const machine of liveInstances())
    if (machine.startCommand && machine.status === 'running' && !startup.get().runs[machine.id]?.finishedAt)
      void runStartup(service('compute').machine(machine.id) ?? machine);
}

export const watchStartups = (): Unsubscribe =>
  bus.on('machine.status', ({ machine }) => {
    if (machine.status === 'running') setTimeout(runPending, 0);
  });
