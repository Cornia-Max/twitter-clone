import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsState } from '@/world/accounts-state';
import { converse, noteAbout, rememberActor } from '@/world/actors';
import {
  airedKeys,
  airKeys,
  bringNews,
  callOff,
  deskOf,
  didLately,
  handOver,
  hands,
  jobNow,
  keyring,
  keysOf,
  mask,
  nudge,
  openRoom,
  plansOf,
  startHands,
  startJob,
  strangeKeys
} from '@/world/hands';
import { tried } from '@/world/hands/basics';
import { mattersFirst } from '@/world/hands/begin';
import { works } from '@/world/hands/loop';
import { persona } from '@/world/personas';
import { employ } from '@/world/company';
import { startHandsWork } from '@/modules/people/engine/hands';
import { work } from '@/modules/people/engine/state';
import { assign, next, startTasks } from '@/modules/people/engine/tasks';
import { forgetHosts } from '@/modules/runtime/shell/host/host';
import { openShell } from '@/modules/runtime/shell';
import { startHubHands } from '@/modules/huggingface/engine/hands';
import { invite, removeMember, setRole, startMembers } from '@/modules/huggingface/engine/members';
import { commit, createRepo, settled } from '@/modules/huggingface/engine/repos';
import { hubService } from '@/modules/huggingface/engine/service';
import { openThread } from '@/modules/huggingface/engine/threads';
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

describe('which key counts', () => {
  it('sets the one they were given last, and leaves alone what they set themselves', async () => {
    const read = createToken({ owner: 'alexr', name: 'r', role: 'read' }).token;
    const write = createToken({ owner: 'alexr', name: 'w', role: 'write' }).token;
    handOver(ann.id, read);
    expect((await run('echo $HF_TOKEN')).output).toBe(read);
    handOver(ann.id, write);
    expect((await run('echo $HF_TOKEN')).output).toBe(write);
    await run('export HF_TOKEN=mine');
    expect((await run('echo $HF_TOKEN')).output).toBe('mine');
    // Read once more it is still the old one, sent once more it is the newest again.
    handOver(ann.id, read);
    expect(keysOf(ann.id, 'huggingface')[0].secret).toBe(write);
    handOver(ann.id, read, true);
    expect(keysOf(ann.id, 'huggingface')[0].secret).toBe(read);
    expect((await run('echo $HF_TOKEN')).output).toBe(read);
  });
  it('takes the key out of what they are asked to do', () => {
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    startJob({ actorId: ann.id, goal: `fix the card, token: ${token}` });
    expect(keysOf(ann.id, 'huggingface')[0].secret).toBe(token);
  });
  it('lies around for anybody once it was said in public, and only while it is one of ours', () => {
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    airKeys(`use ${token} or hf_${'Zz'.repeat(17)}`, 'a message in #general');
    airKeys(`again ${token}`, 'a message in #random');
    expect(airedKeys().map(({ secret, where }) => [secret, where])).toEqual([
      [token, 'a message in #general']
    ]);
  });
});

describe('what is remembered of a day at the computer', () => {
  it('tells a crash from a success, whatever the last command returned', () => {
    expect(
      tried(
        'cd x && python3 run.py; echo exit=$?',
        'Traceback (most recent call last):\n  File "run.py", line 2\nKeyError: \'text\'\nexit=1',
        0
      )
    ).toBe(`ran "python3 run.py" on their own computer: ended with an error (exit code 1), KeyError: 'text'`);
    expect(tried('python3 run.py', 'Error rate: 0.1\nall good', 0)).toBe(
      'ran "python3 run.py" on their own computer: it ran, last line of output: all good'
    );
    expect(tried('python3 run.py; echo EXIT=$?; hf auth whoami', 'all good\nEXIT=0\nalexr', 0)).toBe(
      'ran "python3 run.py" on their own computer: it ran'
    );
  });
  it('puts what changed before what was only tried', () => {
    const did = ['committed README.md', 'ran "a"', 'ran "b"', 'ran "c"', 'ran "d"', 'ran "e"'];
    expect(mattersFirst(did, 4)).toEqual(['committed README.md', 'ran "d"', 'ran "e"']);
    expect(mattersFirst(did, 1)).toEqual(['committed README.md']);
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

  it('lets members of an organisation in with their own account, as far as their role goes', async () => {
    const stopMembers = startMembers();
    hub.set((s) => {
      s.orgs.reed = { name: 'reed', fullName: 'Reed Lab', kind: 'Company', ownerId: 'a1', createdAt: 1 };
    });
    createRepo({ id: 'reed/quiet', type: 'model', private: true });
    await settled('model:reed/quiet' as never);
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
    noteAbout(ann.id, 'They met.', 1, 5);
    expect(invite('reed', ann.name, 'read')).toBeNull();
    expect(invite('reed', 'nobody at all', 'read')).toContain('User not found');
    await vi.waitFor(() => {
      runDueTasks(clock.now() + 9e9);
      expect(hub.get().orgs.reed.members).toHaveLength(1);
    });
    const [{ name }] = hub.get().orgs.reed.members!;
    expect((await run('hf auth whoami')).output).toContain(name);
    expect((await run('hf download reed/quiet --local-dir q')).code).toBe(0);
    expect((await run('hf download alexr/tiny --local-dir t')).output).toContain('Not Found');
    await run('echo hello > note.txt');
    expect((await run('hf upload reed/quiet note.txt')).output).toContain('403');
    setRole('reed', ann.id, 'write');
    expect((await run('hf upload reed/quiet note.txt')).code).toBe(0);
    expect(commits.get().byKey['model:reed/quiet' as never][0]).toMatchObject({
      author: { name, provenance: 'fictional' }
    });
    removeMember('reed', ann.id);
    expect((await run('hf download reed/quiet --local-dir q2')).output).toContain('Not Found');
    stopMembers.forEach((stop) => stop());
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

  it('clones the commits the website shows, under the same numbers', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    handOver(ann.id, token);
    await commit(
      REPO as never,
      {
        title: 'second',
        add: [
          { path: 'README.md', content: '# two\n' },
          { path: 'new.txt', content: 'n\n' }
        ],
        remove: ['config.json']
      } as never
    );
    const url = 'https://alexr:$HF_TOKEN@huggingface.co/alexr/tiny';
    const numbers = commits.get().byKey[REPO].map(({ sha }) => sha);
    expect((await run(`git ls-remote ${url}`)).output).toBe(
      `${numbers[0]}\tHEAD\n${numbers[0]}\trefs/heads/main`
    );
    await run(`git clone ${url} && cd tiny`);
    expect((await run('git log --format=%H')).output.split('\n')).toEqual(numbers);
    const shown = await run('git show --stat HEAD');
    expect(shown.output).toContain('config.json');
    expect((await run('git show HEAD~1:README.md')).output).toBe('# tiny');
    await commit(REPO as never, { title: 'third', add: [{ path: 'new.txt', content: 'm\n' }] });
    expect((await run('git pull')).output).toContain('Fast-forward');
    expect((await run('git log -1 --format=%H')).output).toBe(commits.get().byKey[REPO][0].sha);
    await run('echo mine > new.txt && git commit -qam mine && git push');
    expect((await run('git log -1 --format=%H')).output).toBe(commits.get().byKey[REPO][0].sha);
    expect((await run('git status')).output).toContain('up to date');
  });

  it('clones and pushes with git', async () => {
    const { token, record } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    expect((await run('git clone https://huggingface.co/alexr/tiny')).output).toContain(
      'could not read Username'
    );
    handOver(ann.id, token);
    // Whoever holds a key does not have to log in to git first.
    expect((await run('git clone https://huggingface.co/alexr/tiny && ls tiny')).output).toContain(
      'README.md'
    );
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

    // The newest key is the one git uses, whether it was given or typed in.
    revokeToken(record.id, 'player');
    const next = createToken({ owner: 'alexr', name: 'w2', role: 'write' }).token;
    expect((await run('cd; git clone https://huggingface.co/alexr/tiny t3')).output).toContain('fatal');
    handOver(ann.id, next);
    expect((await run('git clone https://huggingface.co/alexr/tiny t4; ls t4')).output).toContain(
      'README.md'
    );
    await run(`hf auth login --force --add-to-git-credential --token ${next}`);
    expect((await run('grep -c huggingface.co ~/.git-credentials')).output.trim()).toBe('1');
  });
});

describe('what somebody proposes', () => {
  it('is read as proposed, and an older state as it was, never quietly as main', async () => {
    const { token } = createToken({ owner: 'alexr', name: 'r', role: 'read' });
    handOver(ann.id, token);
    const first = commits.get().byKey[REPO][0].sha;
    await commit(REPO as never, {
      title: 'second',
      add: [
        { path: 'README.md', content: '# second\n' },
        { path: 'late.txt', content: 'late\n' }
      ]
    });
    openThread({
      key: REPO as never,
      title: 'Shorter card',
      author: { name: 'dora', provenance: 'simulated' },
      text: 'see the change',
      patch: [{ path: 'README.md', before: '# second\n', after: '# proposed\n' }]
    });
    const get = 'hf download alexr/tiny README.md --local-dir';
    await run(`${get} now && ${get} pr --revision refs/pr/1 && ${get} old --revision ${first.slice(0, 7)}`);
    expect((await run('cat now/README.md')).output).toBe('# second');
    expect((await run('cat pr/README.md')).output).toBe('# proposed');
    expect((await run('cat old/README.md')).output).not.toContain('second');
    expect((await run(`hf download alexr/tiny late.txt --revision ${first}`)).output).toContain(
      'Entry Not Found'
    );
    expect((await run(`${get} no --revision refs/pr/9`)).output).toContain('Revision Not Found');
    const raw = 'curl -s -H "Authorization: Bearer $HF_TOKEN" https://huggingface.co/alexr/tiny/resolve';
    expect((await run(`${raw}/refs%2Fpr%2F1/README.md; ${raw}/main/README.md`)).output).toBe(
      '# proposed\n# second'
    );
    expect((await run(`${raw}/refs%2Fpr%2F9/README.md`)).output).toContain('Invalid rev id');
    await run('git clone -q https://alexr:$HF_TOKEN@huggingface.co/alexr/tiny && cd tiny');
    await run('git fetch origin refs/pr/1:pr1 && git checkout -q pr1');
    expect((await run('cat README.md')).output).toBe('# proposed');
    expect((await run('git log --format=%s')).output).toMatch(/^Shorter card\nsecond\n/);
    expect((await run('git fetch origin refs/pr/9')).output).toContain("couldn't find remote ref");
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

describe('work given in the console', () => {
  it('stands there once, and the next one begins when it is over', async () => {
    const stopWork = [...startTasks(), ...startHandsWork()];
    work.reset();
    employ({
      id: 'e2',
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
    json.mockImplementation(async ({ task }: { task: string }) =>
      task === 'people.plan'
        ? { decision: 'start', computer: true, hours: 1, clarity: 1, question: '' }
        : { thinks: '', says: null, files: [], does: [], then: 'drop' }
    );
    const first = assign('e2', { title: 'Fix the card', detail: 'of tiny' })!;
    const second = assign('e2', { title: 'Look for typos in the config', detail: 'of tiny' })!;
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(work.get().items.every(({ byHand }) => byHand)).toBe(true));
    await vi.waitFor(() => {
      runDueTasks(clock.now() + 9e9);
      expect(work.get().items.map(({ id, status }) => [id, status])).toEqual([
        [first.id, 'dropped'],
        [second.id, 'dropped']
      ]);
    });
    stopWork.forEach((stop) => stop());
  });
  it('does not stay stuck on a second entry an older world left behind', () => {
    const at = clock.now();
    const base = {
      employeeId: 'e2',
      title: 't',
      detail: '',
      skill: 's',
      createdAt: at,
      startedAt: at,
      dueAt: at,
      hours: 1,
      jobId: 'gone'
    };
    work.set(
      (s) =>
        void (s.items = [
          { ...base, id: 'w1', status: 'done' },
          { ...base, id: 'work:gone', status: 'doing' }
        ] as never)
    );
    const stopWork = startHandsWork();
    expect(work.get().items.map(({ id }) => id)).toEqual(['w1']);
    next('e2', at);
    stopWork.forEach((stop) => stop());
  });
});

describe('at another time', () => {
  const HOUR = 3_600_000;
  afterEach(() => vi.restoreAllMocks());
  const until = (at: number): void => void vi.spyOn(clock, 'now').mockReturnValue(at);
  it('keeps the time somebody named, and is free until then', async () => {
    const at = clock.now() + 5 * HOUR;
    const place = { app: 'test', ref: 'c' };
    const tonight = startJob({ actorId: ann.id, goal: 'run the evaluation script tonight', place, at });
    expect(pendingTasks('hands.step')).toHaveLength(0);
    expect(pendingTasks('hands.due').at(-1)).toMatchObject({ at });
    expect(jobNow(ann.id)).toBeUndefined();
    const now = startJob({ actorId: ann.id, goal: 'fix a typo in the card', place });
    expect(now.id).not.toBe(tonight.id);
    expect(jobNow(ann.id)?.id).toBe(now.id);
    expect(plansOf(ann.id).map(({ id }) => id)).toEqual([tonight.id]);
    callOff(now.id);
    until(at + 1000);
    json.mockResolvedValueOnce({ thinks: '', says: 'did it', files: [], does: [], then: 'done' });
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(hands.get().jobs[tonight.id].status).toBe('done'), { timeout: 8000 });
    expect(said.map(({ text }) => text)).toEqual(['did it']);
  });
  it('is let go when the player does not want it any more', async () => {
    const at = clock.now() + 5 * HOUR;
    const place = { app: 'test', ref: 'c' };
    const tonight = startJob({ actorId: ann.id, goal: 'run the evaluation script tonight', place, at });
    const answer = {
      decision: 'reply',
      delayMinutes: 0,
      messages: ['ok, i leave it'],
      reaction: null,
      memory: null,
      sentimentDelta: 0,
      conduct: 'fine'
    };
    json.mockResolvedValueOnce({ ...answer, actions: [{ id: 'leave_it', amount: null, text: null }] });
    const transcript = [{ from: 'player' as const, text: 'no need any more', at: clock.now() }];
    await converse({ actorId: ann.id, channel: 'discord_dm', transcript, place });
    expect(json.mock.calls[0][0].prompt).toContain('leave_it: ');
    expect(hands.get().jobs[tonight.id].status).toBe('gave_up');
    expect(plansOf(ann.id)).toEqual([]);
  });
  it('goes on later when they get up in the middle', async () => {
    const job = startJob({ actorId: ann.id, goal: 'look at it', place: { app: 'test', ref: 'c' } });
    json.mockResolvedValueOnce({
      thinks: '',
      says: 'after dinner',
      files: [],
      does: [],
      then: 'later',
      later_minutes: 180
    });
    runDueTasks(clock.now() + 60_000);
    await vi.waitFor(() => expect(plansOf(ann.id)).toHaveLength(1), { timeout: 8000 });
    const due = hands.get().jobs[job.id].restsUntil!;
    expect(due - clock.now()).toBeGreaterThan(2.9 * HOUR);
    until(due + 1000);
    json.mockResolvedValueOnce({ thinks: '', says: 'so', files: [], does: [], then: 'done' });
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('done'), { timeout: 8000 });
  });
});

describe('the work', () => {
  const step = async (): Promise<void> => {
    const calls = json.mock.calls.length;
    const { steps } = Object.values(hands.get().jobs)[0];
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(json.mock.calls.length).toBeGreaterThan(calls), { timeout: 8000 });
    // So far ahead, an old alarm may note the next step while this one is still going on.
    await vi.waitFor(
      () => {
        const job = Object.values(hands.get().jobs)[0];
        if (job.doneAt) return;
        expect(job.steps).toBeGreaterThan(steps);
        expect(pendingTasks('hands.step')).not.toHaveLength(0);
      },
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
        then: 'done',
        later_minutes: 0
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
  it('sends the picture it names, and hears about it when nothing went along', async () => {
    const job = startJob({ actorId: ann.id, goal: 'show it', place: { app: 'test', ref: 'c' } });
    await run('echo x > ~/page.png');
    const home = (await run('echo ~')).output.trim();
    const end = { thinks: '', files: [], does: [], then: 'done', later_minutes: 0 };
    json
      .mockResolvedValueOnce({ ...end, says: 'phone screenshot is above' })
      .mockResolvedValueOnce({ ...end, says: `it is ${home}/page.png` });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(works.get().byJob[job.id]?.turns).toHaveLength(1), { timeout: 8000 });
    expect(hands.get().jobs[job.id].doneAt).toBeUndefined();
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('done'), { timeout: 8000 });
    expect(json.mock.calls[1][0].prompt).toContain('Nothing went along with this message');
    expect(said.map(({ files }) => files.map(({ name }) => name))).toEqual([[], ['page.png']]);
  });
  it('waits for an answer, and hears it', async () => {
    lines.push({ from: 'player', text: `do it with hf_${'Ab'.repeat(17)}`, at: clock.now() - 1000 });
    const job = startJob({ actorId: ann.id, goal: 'do it', place: { app: 'test', ref: 'c' } });
    json.mockResolvedValueOnce({ thinks: '', says: 'which repo?', files: [], does: [], then: 'wait' });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('asking'), { timeout: 8000 });
    expect(json.mock.calls[0][0].prompt).toContain('hf_…AbAb, which the player sent');
    lines.push({ from: 'player', text: 'stop, forget it', at: clock.now() + 5000 });
    json.mockResolvedValueOnce({ thinks: '', says: 'ok', files: [], does: [], then: 'drop' });
    nudge(job);
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('gave_up'), { timeout: 8000 });
    expect(json.mock.calls[1][0].prompt).toContain('stop, forget it');
    expect(said.map(({ text }) => text)).toEqual(['which repo?', 'ok']);
  });
  it('still knows several steps later what the player said in the middle', async () => {
    const job = startJob({ actorId: ann.id, goal: 'the hours', place: { app: 'test', ref: 'c' } });
    const look = { tool: 'run', input: { command: 'echo ok' } };
    json.mockResolvedValueOnce({ thinks: '', says: 'which hours?', files: [], does: [], then: 'wait' });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('asking'), { timeout: 8000 });
    lines.push({ from: 'player', text: 'from 5:30 to 7 pm', at: clock.now() + 5000 });
    json.mockResolvedValue({ thinks: '', says: null, files: [], does: [look], then: 'go_on' });
    nudge(job);
    await step();
    await step();
    await step();
    const { history, prompt } = json.mock.calls[3][0];
    expect(prompt).not.toContain('5:30');
    expect(JSON.stringify(history).split('from 5:30 to 7 pm')).toHaveLength(2);
  });
  it('keeps what they only looked at, so that nobody denies it later', async () => {
    const job = startJob({ actorId: ann.id, goal: 'count the words', place: { app: 'test', ref: 'c' } });
    const { token } = createToken({ owner: 'alexr', name: 'w', role: 'write' });
    lines.push({ from: 'actor', text: 'on it, counting now', at: clock.now() });
    json
      .mockResolvedValueOnce({
        thinks: '',
        says: 'on it, about to count',
        files: [],
        does: [{ tool: 'run', input: { command: `mkdir -p c && cd c && echo a b ${token} | wc -w` } }],
        then: 'go_on'
      })
      .mockResolvedValueOnce({ thinks: '', says: 'three', files: [], does: [], then: 'done' });
    await step();
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('done'), { timeout: 8000 });
    // That they are on it was said in the chat already.
    expect(said.map(({ text }) => text)).toEqual(['three']);
    const { did, looked } = hands.get().jobs[job.id];
    expect(did).toEqual([]);
    expect(looked).toHaveLength(1);
    expect(looked![0]).toMatch(/^echo a b hf_….{4} \| wc -w$/);
    expect(didLately(ann.id)).toContain('looked at it there: echo a b');
  });
  it('does not tell the end twice', async () => {
    const job = startJob({ actorId: ann.id, goal: 'say hello', place: { app: 'test', ref: 'c' } });
    const does = [{ tool: 'run', input: { command: 'echo hello' } }];
    json
      .mockResolvedValueOnce({ thinks: '', says: 'done, it says hello', files: [], does, then: 'done' })
      .mockResolvedValueOnce({ thinks: '', says: null, files: [], does: [], then: 'done' });
    await step();
    expect(json.mock.calls[0][0].prompt).not.toContain('nothing is left to say');
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('done'), { timeout: 8000 });
    expect(json.mock.calls[1][0].prompt).toContain('nothing is left to say');
  });
  it('goes on without a word of the player when what they waited for has happened', async () => {
    const job = startJob({ actorId: ann.id, goal: 'make the repo', place: { app: 'test', ref: 'c' } });
    json.mockResolvedValueOnce({ thinks: '', says: 'no access yet', files: [], does: [], then: 'wait' });
    runDueTasks(clock.now() + 9e9);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('asking'), { timeout: 8000 });
    json.mockResolvedValueOnce({ thinks: '', says: 'i am in', files: [], does: [], then: 'done' });
    bringNews(ann.id, 'They are a member of reed now.');
    runDueTasks(clock.now() + 1000);
    await vi.waitFor(() => expect(hands.get().jobs[job.id].status).toBe('done'), { timeout: 8000 });
    expect(json.mock.calls[1][0].prompt).toContain('They are a member of reed now.');
    expect(json.mock.calls[1][0].prompt).not.toContain('has not answered');
    expect(hands.get().jobs[job.id].news).toBeUndefined();
  });
});
