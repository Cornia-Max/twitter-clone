import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsState } from '@/world/accounts-state';
import { rememberActor } from '@/world/actors';
import {
  callOff,
  deskOf,
  handOver,
  hands,
  jobNow,
  keyring,
  keysOf,
  mask,
  nudge,
  openRoom,
  startHands,
  startJob,
  strangeKeys
} from '@/world/hands';
import { works } from '@/world/hands/loop';
import { persona } from '@/world/personas';
import { employ } from '@/world/company';
import { startHandsWork } from '@/modules/people/engine/hands';
import { work } from '@/modules/people/engine/state';
import { forgetHosts } from '@/modules/runtime/shell/host/host';
import { openShell } from '@/modules/runtime/shell';
import { startHubHands } from '@/modules/huggingface/engine/hands';
import { commit, createRepo } from '@/modules/huggingface/engine/repos';
import { hubService } from '@/modules/huggingface/engine/service';
import { commits, hub, repos } from '@/modules/huggingface/engine/state';
import { createToken, revokeToken } from '@/modules/huggingface/engine/tokens';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { DeskFile } from '@/contracts/hands';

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

const said: { text: string; files: DeskFile[] }[] = [];
let lines: TranscriptLine[] = [];
let ann: Actor;
let stops: (() => void)[] = [];
const REPO = 'model:alexr/tiny';

const run = async (command: string): Promise<{ output: string; code: number }> => deskOf(ann).run(command);

beforeEach(async () => {
  localStorage.clear();
  json.mockReset();
  for (const slice of [hub, repos, commits, hands, works, keyring]) slice.reset();
  forgetHosts();
  said.length = 0;
  lines = [];
  accountsState.set((s) => {
    s.accounts.a1 = { id: 'a1', service: 'huggingface', username: 'alexr', createdAt: 1 } as never;
    s.current.huggingface = 'a1';
  });
  provide('runtime', {
    openShell,
    openPython: () => {
      throw new Error('no python in tests');
    }
  });
  provide('hub', hubService);
  ann = rememberActor(persona(`ann-${Math.random()}`));
  createRepo({ id: 'alexr/tiny', type: 'model', private: true });
  await commit(REPO as never, {
    title: 'add',
    add: [
      { path: 'README.md', content: '# tiny\n' },
      { path: 'config.json', content: '{}\n' }
    ]
  });
  stops = [
    ...startHubHands(),
    ...startHands(),
    openRoom({
      app: 'test',
      heard: ({ after }) => lines.filter(({ at }) => at > after),
      say: ({ text, files }) => {
        said.push({ text, files });
        lines.push({ from: 'actor', text, at: clock.now() });
        return true;
      }
    })
  ];
});
afterEach(() => stops.forEach((stop) => stop()));

const readme = (): Promise<string> => vfs.readText(repos.get().byKey[REPO].volume, '/README.md');

describe('keys', () => {
  it('hides them from Claude and tells unknown ones from ours', () => {
    const { token } = createToken({ owner: 'alexr', name: 'laptop', role: 'write' });
    const real = `hf_${'Ab'.repeat(17)}`;
    expect(mask(`use ${token} or ${real}`)).toBe(`use hf_…${token.slice(-4)} or hf_…AbAb`);
    expect(strangeKeys(`${token} ${real}`).map(({ secret }) => secret)).toEqual([real]);
    handOver(ann.id, `here: ${token} ${real}`);
    expect(keysOf(ann.id, 'huggingface').map(({ secret }) => secret)).toEqual([token]);
  });
});

describe("the Hub from somebody else's computer", () => {
  it('follows the token, not whoever is signed in on the phone', async () => {
    expect((await run('hf auth whoami')).output).toContain('Not logged in');
    expect((await run('hf download alexr/tiny --local-dir tiny')).output).toContain('Repository Not Found');
    const { token, record } = createToken({ owner: 'alexr', name: 'laptop', role: 'write' });
    handOver(ann.id, token);
    expect((await run('hf auth whoami')).output).toBe('alexr');
    expect((await run('hf download alexr/tiny --local-dir tiny && cat tiny/README.md')).output).toContain(
      '# tiny'
    );
    await run('echo "# better" > card.md');
    const pushed = await run('hf upload alexr/tiny card.md README.md --commit-message "better card"');
    expect(pushed.code).toBe(0);
    expect(await readme()).toBe('# better\n');
    expect(commits.get().byKey[REPO][0]).toMatchObject({ title: 'better card', author: { name: 'alexr' } });
    revokeToken(record.id, 'player');
    const refused = await run('hf upload alexr/tiny card.md README.md');
    expect(refused.output).toContain('401');
    expect(refused.code).not.toBe(0);
  });

  it('answers curl like the website, by the token in the header', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'r', role: 'read' });
    handOver(ann.id, token);
    const url = 'https://huggingface.co';
    expect((await run(`curl -s ${url}/api/models/alexr/tiny`)).output).toContain(
      'Invalid username or password'
    );
    expect(
      (await run(`curl -s -H "Authorization: Bearer $HF_TOKEN" ${url}/api/models/alexr/tiny`)).output
    ).toContain('"id":"alexr/tiny"');
    expect(
      (await run(`curl -s -H "Authorization: Bearer $HF_TOKEN" ${url}/alexr/tiny/raw/main/README.md`)).output
    ).toBe('# tiny');
  });

  it('refuses to write with a read token', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'r', role: 'read' });
    handOver(ann.id, token);
    expect((await run('hf download alexr/tiny --local-dir tiny')).code).toBe(0);
    expect((await run('echo x > a.txt; hf upload alexr/tiny a.txt')).output).toContain('403');
    const cloned = await run(
      'git clone https://x:$HF_TOKEN@huggingface.co/alexr/tiny t2 && cd t2 && echo y >> README.md && git commit -qam z && git push'
    );
    expect(cloned.output).toContain('You are not authorized to push to this repo');
  });

  it('clones and pushes with git', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    handOver(ann.id, token);
    expect((await run('git clone https://huggingface.co/alexr/tiny')).output).toContain(
      'could not read Username'
    );
    expect(
      (await run('git clone https://alexr:$HF_TOKEN@huggingface.co/alexr/tiny && ls tiny')).output
    ).toContain('README.md');
    await run('cd tiny');
    await run('echo "# from git" > README.md && rm config.json && git add -A && git commit -m "git works"');
    const push = await run('git push');
    expect(push.output).toMatch(/main -> main/);
    expect(await readme()).toBe('# from git\n');
    expect(repos.get().byKey[REPO].files.map(({ path }) => path)).not.toContain('config.json');
    expect((await run('git push')).output).toContain('Everything up-to-date');
    await commit(REPO as never, { title: 'web', add: [{ path: 'README.md', content: '# web\n' }] });
    await run('echo mine >> README.md && git commit -am mine');
    expect((await run('git push')).output).toContain('fetch first');
    expect((await run('git pull --rebase; git status')).output).toMatch(/onflict|up to date/);
  });
});

describe('people on the team', () => {
  it('stands in the console with what really came of it', () => {
    const stopWork = startHandsWork();
    employ({
      id: 'e1',
      actorId: ann.id,
      title: 'ML engineer',
      department: 'Research',
      skills: {},
      salaryCents: 1,
      equityBps: 0,
      hiredAt: 1,
      startsAt: 1,
      status: 'active',
      morale: 0.7
    });
    const job = startJob({
      actorId: ann.id,
      goal: 'Fix the card. It is empty.',
      place: { app: 'test', ref: 'c' }
    });
    expect(work.get().items.at(-1)).toMatchObject({
      employeeId: 'e1',
      title: 'Fix the card.',
      status: 'doing',
      jobId: job.id
    });
    callOff(job.id);
    expect(work.get().items.at(-1)).toMatchObject({ status: 'dropped', result: 'Nothing was changed.' });
    expect(jobNow(ann.id)).toBeUndefined();
    stopWork.forEach((stop) => stop());
  });
});

describe('the work', () => {
  const step = async (): Promise<void> => {
    const calls = json.mock.calls.length;
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(json.mock.calls.length).toBeGreaterThan(calls), { timeout: 8000 });
    await vi.waitFor(
      () =>
        expect(
          pendingTasks('hands.step').length + (Object.values(hands.get().jobs)[0].doneAt ? 1 : 0)
        ).toBeGreaterThan(0),
      { timeout: 20_000 }
    );
  };
  it('really does what was decided, sees what came out, and remembers it', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    lines.push({ from: 'player', text: `fix my card ${token}`, at: clock.now() - 1000 });
    const job = startJob({
      actorId: ann.id,
      goal: 'fix the card of alexr/tiny',
      place: { app: 'test', ref: 'c' }
    });
    json
      .mockResolvedValueOnce({
        thinks: 'look',
        says: null,
        files: [],
        does: [
          { tool: 'run', input: { command: 'hf download alexr/tiny --local-dir tiny && cat tiny/README.md' } }
        ],
        then: 'go_on'
      })
      .mockResolvedValueOnce({
        thinks: 'write',
        says: null,
        files: [],
        does: [
          { tool: 'write_file', input: { path: 'tiny/README.md', content: '# good\n' } },
          {
            tool: 'run',
            input: { command: 'hf upload alexr/tiny tiny/README.md README.md --commit-message card' }
          }
        ],
        then: 'done'
      })
      .mockResolvedValueOnce({
        thinks: 'there',
        says: 'ok pushed',
        files: ['tiny/README.md', 'nope.png'],
        does: [],
        then: 'done'
      });
    await step();
    const first = json.mock.calls[0][0];
    expect(
      first.schema.safeParse({
        thinks: '',
        says: null,
        files: [],
        does: [{ tool: 'run', input: { command: 'x' } }],
        then: 'done'
      }).success
    ).toBe(true);
    await step();
    expect(json.mock.calls[1][0].prompt).toContain('# tiny');
    await step();
    expect(await readme()).toBe('# good\n');
    const done = hands.get().jobs[job.id];
    expect(done.status).toBe('done');
    expect(done.did[0]).toMatch(
      /committed to the private model alexr\/tiny on Hugging Face as alexr: README.md \(commit \w{7}, "card"\)/
    );
    expect(said).toHaveLength(1);
    expect(said[0].files.map(({ name }) => name)).toEqual(['README.md']);
  });
  it('goes on after a reload with what was decided, without asking again or doing things twice', async () => {
    const job = startJob({ actorId: ann.id, goal: 'write two files', place: { app: 'test', ref: 'c' } });
    works.set(
      (w) =>
        void (w.byJob[job.id] = {
          brief: 'b',
          turns: [],
          heardAt: 1,
          open: {
            decision: {
              thinks: '',
              says: 'hello',
              files: [],
              does: [
                { tool: 'run', input: { command: 'echo one >> log.txt' } },
                { tool: 'run', input: { command: 'echo two >> log.txt' } }
              ],
              then: 'done'
            },
            spoken: true,
            results: ['Sent.', '> $ echo one >> log.txt\n'],
            minutes: 1
          }
        })
    );
    await run('echo one >> log.txt');
    json.mockResolvedValue({ thinks: '', says: null, files: [], does: [], then: 'done' });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(works.get().byJob[job.id]?.turns).toHaveLength(1), { timeout: 8000 });
    expect(json).not.toHaveBeenCalled();
    expect(said).toHaveLength(0);
    expect((await run('cat log.txt')).output).toBe('one\ntwo');
  });
  it('waits for an answer, and hears it', async () => {
    lines.push({ from: 'player', text: `do it with hf_${'Ab'.repeat(17)}`, at: clock.now() - 1000 });
    const job = startJob({ actorId: ann.id, goal: 'do it', place: { app: 'test', ref: 'c' } });
    json.mockResolvedValueOnce({ thinks: '', says: 'which repo?', files: [], does: [], then: 'wait' });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('asking'), { timeout: 8000 });
    expect(json.mock.calls[0][0].prompt).toContain('hf_…AbAb, which stands in the chat');
    lines.push({ from: 'player', text: 'stop, forget it', at: clock.now() + 5000 });
    json.mockResolvedValueOnce({ thinks: '', says: 'ok', files: [], does: [], then: 'drop' });
    nudge(job);
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('gave_up'), { timeout: 8000 });
    expect(json.mock.calls[1][0].prompt).toContain('stop, forget it');
    expect(said.map(({ text }) => text)).toEqual(['which repo?', 'ok']);
  });
});
