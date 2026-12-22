import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsState } from '@/world/accounts-state';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { whoIsThere } from '@/world/newcomer';
import { employ } from '@/world/company';
import { deskOf, hands, handOver, keyring, mask, startHands, startJob, strangeKeys } from '@/world/hands';
import { works } from '@/world/hands/loop';
import { persona } from '@/world/personas';
import { notifications, receiveSms, sms } from '@/world/comms';
import { gitStore } from '@/modules/code/git/store';
import {
  removeCollaborator,
  invite as inviteToRepo,
  startCollaborators
} from '@/modules/code/github/engine/collaborators';
import { mergePull } from '@/modules/code/github/engine/pulls';
import { asPerson } from '@/modules/code/github/engine/account';
import { startGitHubHands } from '@/modules/code/github/engine/hands';
import { createRepo } from '@/modules/code/github/engine/repos';
import { githubService } from '@/modules/code/github/engine/service';
import { github, threads } from '@/modules/code/github/engine/state';
import { createToken, deleteToken } from '@/modules/code/github/engine/tokens';
import { startTextHands } from '@/modules/basics/engine/hands';
import { sendText, startTexting } from '@/modules/basics/engine/texting';
import { openShell } from '@/modules/runtime/shell';
import { forgetHosts } from '@/modules/runtime/shell/host/host';
import {
  removeMember,
  createToken as vercelToken,
  deleteToken as dropToken
} from '@/modules/web/ui/vercel/engine/access';
import { startWebHands } from '@/modules/web/ui/vercel/engine/hands';
import { vercel } from '@/modules/web/ui/vercel/engine/state';
import type { Actor } from '@/contracts/actors';
import type { HostingProject, WebService } from '@/contracts/web';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/modules/runtime/shell/host/network', async (original) => ({
  ...(await original<object>()),
  resolveHost: async () => '1.2.3.4'
}));

let ann: Actor;
let stops: (() => void)[] = [];
let volume = '';
const deploy = vi.fn(async () => ({ status: 'ready', log: [] }));
const run = async (command: string): Promise<{ output: string; code: number }> => deskOf(ann).run(command);

const site = (): HostingProject =>
  ({
    id: 'p1',
    name: 'bakery',
    volume,
    root: '/',
    defaultHost: 'bakery.vercel.app',
    domains: [{ name: 'harborbakery.shop' }],
    deployments: []
  }) as unknown as HostingProject;

/** What they do in one sitting, and what comes back to them for each. */
async function sitting(...does: { tool: string; input: object }[]): Promise<string[]> {
  json.mockReset();
  for (const one of does)
    json.mockResolvedValueOnce({ thinks: '', says: null, files: [], does: [one], then: 'go_on' });
  json.mockResolvedValue({ thinks: '', says: null, files: [], does: [], then: 'drop' });
  const job = startJob({ actorId: ann.id, goal: 'the work' });
  runDueTasks(clock.now() + 9e9);
  await vi.waitFor(
    () => {
      runDueTasks(clock.now() + 9e9);
      expect(hands.get().jobs[job.id].status).toMatch(/done|gave_up/);
    },
    { timeout: 12_000 }
  );
  return hands.get().jobs[job.id].did;
}

beforeEach(async () => {
  localStorage.clear();
  json.mockReset();
  deploy.mockClear();
  for (const slice of [hands, works, keyring, github, threads, vercel, sms, notifications]) slice.reset();
  forgetHosts();
  volume = `site-${Math.random()}`;
  await vfs.write(volume, '/index.html', '<h1>Bread</h1>');
  accountsState.set((s) => {
    s.accounts.g1 = {
      id: 'g1',
      service: 'github',
      username: 'ada',
      displayName: 'Ada',
      createdAt: 1
    } as never;
    s.accounts.v1 = {
      id: 'v1',
      service: 'vercel',
      username: 'ada',
      displayName: 'Ada',
      createdAt: 1
    } as never;
    s.current.github = 'g1';
    s.current.vercel = 'v1';
  });
  provide('runtime', {
    openShell,
    openPython: () => {
      throw new Error('no python in tests');
    }
  });
  provide('github', githubService);
  provide('web', { projects: () => [site()], domains: () => [], deploy } as unknown as WebService);
  ann = rememberActor(persona(`ann-${Math.random()}`));
  stops = [
    ...startHands(),
    ...startGitHubHands(),
    ...startCollaborators(),
    ...startWebHands(),
    ...startTextHands(),
    ...startTexting()
  ];
});
afterEach(() => stops.forEach((stop) => stop()));

const pull = (input: Partial<Record<string, unknown>> = {}) => ({
  tool: 'github_open_pull_request',
  input: {
    repo: 'ada/tides',
    folder: 'tides',
    branch: 'late-evening',
    title: 'Fix the late evening',
    text: 'After the last tide it crashed.',
    ...input
  }
});
const commitFix = 'cd ~/tides && echo fixed > tide.py && git add -A && git commit -qm "Fix the evening"';

describe('GitHub', () => {
  const make = async (hidden = true): Promise<string> => {
    const made = await createRepo({ name: 'tides', readme: true, private: hidden });
    if (!made.ok) throw new Error(made.error);
    return made.repo.key;
  };
  const accept = async (key: string, role: 'read' | 'write'): Promise<void> => {
    json.mockResolvedValue({
      decision: 'ignore',
      delayMinutes: 0,
      messages: [],
      reaction: null,
      memory: null,
      sentimentDelta: 0,
      conduct: 'fine',
      actions: [{ id: 'accept_invitation', amount: null, text: null }]
    });
    rememberActor(ann);
    noteAbout(ann.id, 'They met.', 1, 5);
    expect(inviteToRepo(key, ann.name, role)).toBeNull();
    await vi.waitFor(() => {
      runDueTasks(clock.now() + 9e9);
      expect(github.get().repos[key].collaborators).toHaveLength(1);
    });
  };

  it('opens a private repository to whoever was let in, takes their pull request, and shuts at once', async () => {
    const key = await make();
    expect((await run('git clone https://github.com/ada/tides')).code).not.toBe(0);
    await accept(key, 'write');
    expect((await run('git clone https://github.com/ada/tides ~/tides')).code).toBe(0);
    await run(commitFix);
    const did = await sitting(pull());
    expect(did.join()).toContain('opened the pull request #1 "Fix the late evening" (a commit) on ada/tides');
    const [thread] = Object.values(threads.get().byId);
    expect(thread.author.login).not.toBe('ada');
    expect((await mergePull(thread.id, asPerson(), { method: 'merge' })).ok).toBe(true);
    const { volume: disk } = github.get().repos[key];
    expect(await vfs.readText(disk, '/tide.py')).toBe('fixed\n');
    expect(await gitStore(disk).resolve('main')).toBeTruthy();
    removeCollaborator(key, ann.id);
    expect((await run('cd ~/tides && git pull origin main')).code).not.toBe(0);
    expect((await sitting(pull({ branch: 'more' }))).join()).not.toContain('opened');
  });

  it('lets a reader propose from a fork, and push nothing', async () => {
    await accept(await make(), 'read');
    await run('git clone https://github.com/ada/tides ~/tides');
    await run(commitFix);
    expect((await run('cd ~/tides && git push origin HEAD:main')).code).not.toBe(0);
    expect((await sitting(pull())).join()).toContain('opened the pull request #1');
  });

  it('goes by what a token may do, until it is deleted', async () => {
    await make();
    const weak = createToken({ owner: 'ada', note: 'gists', scopes: ['gist'] });
    handOver(ann.id, `take ${weak}`);
    expect((await run('git clone https://github.com/ada/tides ~/tides')).code).not.toBe(0);
    const strong = createToken({ owner: 'ada', note: 'all', scopes: ['repo'] });
    handOver(ann.id, `take ${strong}`);
    expect((await run('git clone https://github.com/ada/tides ~/tides')).code).toBe(0);
    await run(commitFix);
    expect((await run('cd ~/tides && git push origin HEAD:main')).code).toBe(0);
    const entry = github.get().tokens.find(({ note }) => note === 'all')!;
    deleteToken(entry.id);
    await run('cd ~/tides && echo again > tide.py && git commit -qam again');
    expect((await run('cd ~/tides && git push origin HEAD:main')).code).not.toBe(0);
  });
});

describe('a name somebody gave in a text', () => {
  it('finds them, and is their account from then on', async () => {
    const made = await createRepo({ name: 'tides', readme: true });
    if (!made.ok) throw new Error(made.error);
    receiveSms({ thread: '+16585550199', body: 'my github is reef-ann', actorId: ann.id });
    expect(inviteToRepo(made.repo.key, 'reef', 'write')).toContain('Could not find');
    expect(inviteToRepo(made.repo.key, '@reef-ann', 'write')).toBeNull();
    expect(github.get().repos[made.repo.key].invites?.[0].login).toBe('reef-ann');
  });
});

describe('the website', () => {
  const change = {
    tool: 'computer_shell',
    input: { command: "sed -i 's/Bread/Cake/' ~/site/index.html" }
  };
  const bring = { tool: 'website_get', input: { site: 'https://harborbakery.shop', folder: '~/site' } };
  const publish = {
    tool: 'website_publish',
    input: { site: 'harborbakery.shop', folder: '~/site', message: 'New headline' }
  };
  const change2 = async (): Promise<void> => void (await run(change.input.command));

  it('is changed by whoever works for the company, until they are taken out', async () => {
    employ({
      id: 'e9',
      actorId: ann.id,
      title: 'Web designer',
      department: 'Design',
      skills: {},
      salaryCents: 1,
      equityBps: 0,
      hiredAt: 1,
      status: 'active',
      morale: 50
    } as never);
    await sitting(bring);
    expect((await run('cat ~/site/index.html')).output).toContain('Bread');
    await change2();
    const did = await sitting(publish);
    expect(did.join()).toContain(
      'put a new version of https://harborbakery.shop online: New headline (index.html)'
    );
    expect(deploy).toHaveBeenCalledWith('p1', 'New headline', { by: ann.name });
    expect(await vfs.readText(volume, '/index.html')).toContain('Cake');
    removeMember(ann.id);
    await run('echo hacked > ~/site/index.html');
    expect(await sitting(publish)).toEqual([]);
    expect(await vfs.readText(volume, '/index.html')).toContain('Cake');
  });

  it('opens with a token, and no longer when it is deleted', async () => {
    const token = vercelToken('for Ann');
    handOver(ann.id, `the token: ${token}`);
    await sitting(bring);
    await change2();
    expect(await sitting(publish)).toHaveLength(1);
    dropToken(vercel.get().tokens[0].id);
    await run('echo again > ~/site/index.html');
    expect(await sitting(publish)).toEqual([]);
  });
});

describe('real keys', () => {
  it('are kept from Claude, given to nobody, and the player is told once', () => {
    const real = `sk-ant-api03-${'Ab1'.repeat(20)}`;
    const line = `use this: ${real}`;
    expect(mask(line)).not.toContain(real);
    expect(strangeKeys(line).map(({ service }) => service)).toEqual(['anthropic']);
    handOver(ann.id, line);
    expect(JSON.stringify(keyring.get())).not.toContain(real);
    sendText('+16585550123', line);
    sendText('+16585550123', line);
    const told = notifications.get().items.filter(({ title }) => title === 'This key is not from the game');
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain('console.anthropic.com');
    expect(told[0].body).not.toContain(real);
  });
});

describe('somebody nobody has met', () => {
  it('is who the player plainly writes to, or stays who they were', () => {
    const line = [{ from: 'player' as const, text: 'hey tamika, alex from rowing', at: 1 }];
    const before = ann.name;
    whoIsThere(ann, line, '+16585550163')!.settle();
    expect(getActor(ann.id)?.name).toBe(before);
    whoIsThere(ann, line, '+16585550163')!.settle([
      { abilityId: 'i_am_that_person', args: { text: 'Tamika Reid; nurse in Kingston', amount: 60 } }
    ]);
    expect(getActor(ann.id)).toMatchObject({
      name: 'Tamika Reid',
      occupation: 'nurse in Kingston',
      traits: { techSavvy: 0.6 }
    });
    noteAbout(ann.id, 'They met.');
    expect(whoIsThere(getActor(ann.id), line)).toBeNull();
  });
});
