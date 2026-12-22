import code from '@/modules/code/module';
import { startCompute } from '@/modules/compute/engine';
import runtime from '@/modules/runtime/module';
import google from '@/modules/google/module';
import { signUp } from '@/modules/code/github/engine/account';
import { runs } from '@/modules/code/github/engine/actions/runs';
import { commitFiles, createBranch } from '@/modules/code/github/engine/commits';
import { launch } from '@/modules/code/github/engine/growth';
import { developer, personOf } from '@/modules/code/github/engine/people';
import { proposeChange } from '@/modules/code/github/engine/pulls';
import { createRepo, receiveFork, receiveStar } from '@/modules/code/github/engine/repos';
import { github, inbox, patchRepo, tell, threads } from '@/modules/code/github/engine/state';
import { addEvent, openThread, pathOf } from '@/modules/code/github/engine/threads';
import { createToken } from '@/modules/code/github/engine/tokens';
import { code as editor, live } from '@/modules/code/vscode/engine/state';
import { asking } from '@/modules/code/vscode/engine/ask';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { Bench, devHandle } from '@/os/bench';
import { accountsOf, updateAccount } from '@/world/accounts';
import { secrets } from '@/world/settings';
import type { ModuleDef } from '@/contracts/module';

const README = `# kvittering

Reads Norwegian receipts from plain text and gives you the numbers.

\`\`\`python
from kvittering import parse

parse("KIWI 512\\nMelk 22,90\\nSUM 22,90")
\`\`\`

## Install

\`\`\`sh
git clone https://github.com/secondself/kvittering.git
cd kvittering && python tests.py
\`\`\`

## Shops

| Shop | Total | Lines |
|---|---|---|
| Kiwi | yes | yes |
| Rema 1000 | yes | yes |
| Coop | yes | no |

Found one it cannot read? [Open an issue](https://github.com/secondself/kvittering/issues).
`;
const PARSER = `"""Turns the text of a receipt into numbers."""
import re
from dataclasses import dataclass, field

AMOUNT = re.compile(r"(-?\\d+)[.,](\\d{2})\\s*$")


@dataclass
class Receipt:
    shop: str
    total: float = 0.0
    lines: list = field(default_factory=list)


def amount(text):
    """'Melk 22,90' -> 22.9"""
    found = AMOUNT.search(text)
    if not found:
        return None
    return float(f"{found.group(1)}.{found.group(2)}")


def parse(text):
    rows = [row.strip() for row in text.splitlines() if row.strip()]
    if not rows:
        raise ValueError("empty receipt")
    receipt = Receipt(shop=rows[0])
    for row in rows[1:]:
        value = amount(row)
        if value is None:
            continue
        if row.upper().startswith("SUM"):
            receipt.total = value
        else:
            receipt.lines.append((row[: AMOUNT.search(row).start()].strip(), value))
    return receipt
`;
const TESTS = `from kvittering import parse

receipt = parse("KIWI 512\\nMelk 22,90\\nBrød 34,50\\nSUM 57,40")
assert receipt.shop == "KIWI 512"
assert receipt.total == 57.4
assert len(receipt.lines) == 2
print("3 checks passed")
`;
const WORKFLOW = `name: tests

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.12'
      - name: Run the tests
        run: python tests.py
`;

/**
 * Signed in to GitHub as "secondself" with two repositories. ?fresh starts without an account, ?unconfirmed with one
 * that still waits for its code, ?nokey without a Claude key.
 */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  Object.assign(devHandle, { github, threads, inbox, runs, secrets, commitFiles, editor, live, asking });
  if (params.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  if (params.has('fresh') || accountsOf('github').length) return;
  const now = clock.now();
  await signUp({
    email: 'second.self@gmail.com',
    password: 'bench-2026',
    username: 'secondself',
    country: ''
  });
  const waiting = accountsOf('github')[0];
  if (params.has('unconfirmed') || !waiting) return;
  updateAccount(waiting.id, {
    displayName: 'Second Self',
    createdAt: now - 420 * DAY,
    data: {
      ...waiting.data,
      verified: true,
      about: { bio: 'Small tools for boring paperwork.', location: 'Oslo, Norway' }
    }
  });
  createToken({ owner: 'secondself', note: 'laptop', scopes: ['repo', 'workflow'] });

  const made = await createRepo({
    name: 'kvittering',
    description: 'Reads Norwegian receipts and gives you the numbers',
    license: 'mit',
    gitignore: 'Python',
    at: now - 40 * DAY
  });
  const notes = await createRepo({ name: 'notes', private: true, readme: true, at: now - 200 * DAY });
  if (!made.ok || !notes.ok) return;
  const { key } = made.repo;
  const put = (days: number, message: string, files: { path: string; data: string }[]): Promise<unknown> =>
    commitFiles(key, { branch: 'main', message, files, at: now - days * DAY });
  await put(39, 'Parse amounts and the total', [
    { path: 'kvittering/__init__.py', data: PARSER.replace('empty receipt', 'empty') }
  ]);
  await put(38, 'Say what is wrong when the receipt is empty', [
    { path: 'kvittering/__init__.py', data: PARSER }
  ]);
  await put(33, 'Add tests', [{ path: 'tests.py', data: TESTS }]);
  await put(21, 'Explain how to use it', [{ path: 'README.md', data: README }]);
  await put(6, 'Run the tests on every push', [{ path: '.github/workflows/tests.yml', data: WORKFLOW }]);
  for (const days of [180, 120, 121, 90, 88, 60, 59, 58, 20, 12])
    await commitFiles(notes.repo.key, {
      branch: 'main',
      message: `Notes of day ${200 - days}`,
      files: [{ path: `day-${200 - days}.md`, data: `# Day ${200 - days}\n` }],
      at: now - days * DAY
    });
  await createBranch(key, 'rema-discounts', 'main');
  await commitFiles(key, {
    branch: 'rema-discounts',
    message: 'Keep discounts as their own lines',
    files: [
      {
        path: 'kvittering/__init__.py',
        data: PARSER.replace('lines: list', 'discounts: list = field(default_factory=list)\n    lines: list')
      }
    ],
    at: now - 5 * HOUR
  });

  const people = Array.from({ length: 14 }, (_, i) => personOf(developer(`bench-${i}`)));
  patchRepo(key, (repo) => {
    repo.topics = ['receipts', 'parser', 'norway'];
    repo.growth = launch(repo.growth, { craft: 0.7, interest: 0.5, reputation: 6 }, now - 38 * DAY);
  });
  people.forEach((person, i) => receiveStar(key, person, now - (36 - i * 2.6) * DAY));
  receiveFork(key, people[2], now - 9 * DAY);
  const issue = openThread({
    repo: key,
    title: 'Coop receipts: the total is always 0.0',
    text: 'The receipts of Coop Extra end with `TOTALT`, not `SUM`, so this never matches:\n\n```python\nif row.upper().startswith("SUM"):\n```\n\nA receipt that fails:\n\n```\nCOOP EXTRA\nKaffe 59,90\nTOTALT 59,90\n```',
    author: people[1],
    labels: ['bug'],
    at: now - 4 * DAY
  });
  addEvent(issue.id, {
    kind: 'comment',
    author: people[4],
    text: 'Same with Obs, they use `TOTALT` as well.',
    at: now - 3 * DAY
  });
  const question = openThread({
    repo: key,
    title: 'Is there a way to read a photo?',
    text: 'I have a box of paper receipts. Do I need to run OCR first?',
    author: people[6],
    labels: ['question'],
    at: now - 9 * HOUR
  });
  const pull = await proposeChange(key, people[2], {
    title: 'Accept TOTALT as the total line',
    text: 'Fixes #1\n\nCoop and Obs write `TOTALT`. I kept the check in one place and added a test.',
    branch: 'totalt',
    files: [
      {
        path: 'kvittering/__init__.py',
        data: PARSER.replace('startswith("SUM")', 'startswith(("SUM", "TOTALT"))')
      },
      {
        path: 'tests.py',
        data: TESTS.replace('print("3', 'assert parse("COOP EXTRA\\nTOTALT 59,90").total == 59.9\nprint("4')
      }
    ],
    at: now - 2 * DAY
  });
  for (const thread of [question, pull])
    if (thread)
      tell({
        kind: thread.kind === 'pull' ? 'pull' : 'issue',
        repo: 'secondself/kvittering',
        num: thread.num,
        path: pathOf(thread),
        title: thread.title,
        reason: 'subscribed',
        at: thread.at
      });
}

/** Machines to connect to, without the sites that rent them: `__world.service('compute')`. */
const compute: ModuleDef = { id: 'compute', start: startCompute };

export default function CodeBench(): React.JSX.Element {
  return <Bench modules={[compute, runtime, code, google]} seed={seed} />;
}
