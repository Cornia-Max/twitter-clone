import { clock } from '@/kernel/clock';
import { request } from '../host/network';
import { Fatal } from '../host/proc';
import type { Program } from '../host/proc';

const inPath = (path: string): string =>
  `\nTo add ${path} to your PATH, either restart your shell or run:\n\n    source $HOME/.local/bin/env (sh, bash, zsh)\n`;

const uv =
  (version: string): Program =>
  async (p) => {
    const bin = `${p.host.home}/.local/bin`;
    p.err(`downloading uv ${version} x86_64-unknown-linux-gnu\n`);
    await p.sleep(900);
    await p.fs.mkdir(bin, { parents: true });
    await p.fs.write(
      `${bin}/env`,
      `#!/bin/sh\n# add binaries to PATH if they aren't added yet\ncase ":\${PATH}:" in\n    *:"$HOME/.local/bin":*) ;;\n    *) export PATH="$HOME/.local/bin:$PATH" ;;\nesac\n`
    );
    p.host.update((r) => {
      r.packages.uv = version;
      r.packages.uvx = version;
    });
    p.err(
      `installing to ${bin}\n  uv\n  uvx\neverything's installed!\n${(p.env.PATH ?? '').includes(bin) ? '' : inPath(bin)}`
    );
  };

const ollama: Program = async (p) => {
  if (p.host.kind === 'phone')
    throw new Fatal('ERROR: This script is intended to run on Linux only.', 1, false);
  const latest = await request(p.host, { url: 'https://api.github.com/repos/ollama/ollama/releases/latest' })
    .then((r) => (JSON.parse(r.body) as { tag_name?: string }).tag_name)
    .catch(() => undefined);
  p.job.check();
  const version = (latest ?? 'v0.13.5').replace(/^v/, '');
  p.err('>>> Installing ollama to /usr/local\n>>> Downloading Linux amd64 bundle\n');
  for (let done = 0; done <= 100; done += 4) {
    if (p.stderr.isTty)
      p.err(
        `\r${'#'.repeat(Math.round((done / 100) * Math.max(10, p.cols - 8)))} ${done.toFixed(1)}%`.padEnd(
          p.cols - 1
        )
      );
    await p.sleep(420);
  }
  p.host.update((r) => void (r.packages.ollama = version));
  p.err(
    `${p.stderr.isTty ? '\n' : ''}>>> Creating ollama user...\n>>> Adding ollama user to render group...\n>>> Adding ollama user to video group...\n>>> Adding current user to ollama group...\n`
  );
  if (p.host.kind === 'owned') {
    p.err('>>> Creating ollama systemd service...\n>>> Enabling and starting ollama service...\n');
    p.host.update((r) => void (r.services.ollama = 'active'));
  } else p.err('WARNING: systemd is not running\n');
  p.err(
    `${p.host.machine?.gpuCount ? '>>> NVIDIA GPU installed.\n' : 'WARNING: No NVIDIA/AMD GPU detected. Ollama will run in CPU-only mode.\n'}>>> The Ollama API is now available at 127.0.0.1:11434.\n>>> Install complete. Run "ollama" from the command line.\n`
  );
};

const nodesource =
  (version: string): Program =>
  async (p) => {
    if (p.uid !== 0) throw new Fatal('Error: This script must be run as root', 1, false);
    p.line(`${clock.date().toISOString().slice(0, 19).replace('T', ' ')} - Installing pre-requisites`);
    await p.sleep(900);
    p.host.update((r) => {
      r.aptUpdated = true;
      r.packages.nodesource = version;
    });
    p.line(
      `Repository configured successfully.\nTo install Node.js, run: apt install nodejs -y\nYou can use N|solid Runtime as a node.js alternative\nTo install N|solid Runtime, run: apt install nsolid -y`
    );
  };

const miniconda: Program = async (p) => {
  const base = `${p.host.home}/miniconda3`;
  if (!p.args.includes('-b')) {
    p.line(
      '\nWelcome to Miniconda3 py312_25.11.0-1\n\nIn order to continue the installation process, please review the license\nagreement.'
    );
    if (!/^y/i.test((await p.ask('Do you accept the license terms? [yes|no]\n>>> ')) ?? 'no'))
      throw new Fatal("The license agreement wasn't approved, aborting installation.", 2, false);
  }
  p.line(`PREFIX=${base}\nUnpacking payload ...`);
  await p.sleep(3500);
  await p.fs.mkdir(`${base}/envs`, { parents: true });
  await p.fs.mkdir(`${base}/bin`, { parents: true });
  await p.fs.symlink('/usr/bin/python3', `${base}/bin/python`).catch(() => undefined);
  p.host.update((r) => void (r.packages.miniconda3 = '25.11.0'));
  p.line(
    '\nInstalling base environment...\n\nPreparing transaction: done\nExecuting transaction: done\ninstallation finished.'
  );
  if (!p.args.includes('-b')) await p.exec(['conda', 'init']);
};

/**
 * Well-known installer scripts people pipe into a shell. Their downloads are binaries, so the script itself is not run.
 * Only the installers themselves: a script of the player that calls one of them has to run.
 */
export function recognise(text: string): Program | null {
  const head = text.slice(0, 3000);
  if (/^APP_NAME="uv"$/m.test(head)) return uv(/^APP_VERSION="([\d.]+)"/m.exec(head)?.[1] ?? '0.9.18');
  if (/^#!.*\n# This script installs Ollama /.test(head)) return ollama;
  if (
    text.length < 20_000 &&
    /^NODE_VERSION="\d+\.x"$/m.test(text) &&
    /^URIs: https:\/\/deb\.nodesource\.com\/|^\s*echo "deb .*deb\.nodesource\.com/m.test(text)
  )
    return nodesource(/^NODE_VERSION="(\d+)\.x"/m.exec(text)?.[1] ?? '22');
  if (/^#\s*NAME:\s+Mini(conda|forge)3/m.test(head)) return miniconda;
  return null;
}
