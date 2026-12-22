import { clock, DAY } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import chrome from '@/modules/chrome/module';
import code from '@/modules/code/module';
import { commitFiles } from '@/modules/code/github/engine/commits';
import { createRepo } from '@/modules/code/github/engine/repos';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import huggingface from '@/modules/huggingface/module';
import law from '@/modules/law/module';
import sites from '@/modules/sites/module';
import takedowns from '@/modules/takedowns/module';
import * as flow from '@/modules/takedowns/engine/flow';
import { lookAround } from '@/modules/takedowns/engine/evidence';
import { allPlatforms, publishedByPlayer } from '@/world/published';
import { formFor, noticeNew } from '@/modules/takedowns/engine/people';
import { takedowns as state } from '@/modules/takedowns/engine/state';
import x from '@/modules/x/module';
import { createPost } from '@/modules/x/engine/publish';
import { openUrl } from '@/os/api';
import { Bench } from '@/os/bench';
import { accountsOf, createAccount } from '@/world/accounts';
import { getActor, rememberActor } from '@/world/actors';
import { powersOf } from '@/world/powers';
import { mail, playerEmail, sendEmail } from '@/world/comms';
import { openAccount } from '@/world/money';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { secrets } from '@/world/settings';
import { publishPage } from '@/world/sites';

const QUEUE = `/** Retries a job with growing pauses until it works or the budget is used up. */
export async function drain(queue, work, { budget = 5, pause = 250 } = {}) {
  let failures = 0;
  while (queue.length) {
    const job = queue[0];
    try {
      await work(job);
      queue.shift();
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures > budget) throw new Error(\`gave up on \${job.id} after \${budget} tries\`, { cause: error });
      await new Promise((resume) => setTimeout(resume, pause * 2 ** failures));
    }
  }
}

export function byAge(jobs) {
  return [...jobs].sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}
`;
const LICENCE = `MIT License

Copyright (c) 2024 Orla Finch

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
`;

/**
 * A repository with somebody else's code in it, a post that was reported, and a shop that copied the player. `?bare`
 * leaves the cases out, `?guest` the logins, `?nokey` the key for Claude.
 */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (params.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  Object.assign(window, {
    __td: {
      ...flow,
      state,
      noticeNew,
      lookAround,
      publishedByPlayer,
      allPlatforms,
      powersOf,
      vfs,
      formFor,
      getActor,
      rememberActor,
      persona,
      sendEmail,
      openUrl,
      mail
    }
  });
  if (params.has('guest') || accountsOf('github').length) return;
  const email = playerEmail()?.email;
  for (const name of ['x', 'github', 'huggingface'])
    await createAccount({
      service: name,
      displayName: playerName(),
      username: 'alexrivera',
      email,
      password: 'bench-only-password'
    });
  openAccount({ institution: 'Chase', name: 'Checking', kind: 'checking', balanceCents: 900_000 });
  const now = clock.now();
  const orla = rememberActor({
    ...persona('takedowns-bench-orla'),
    id: 'p_bench_orla',
    name: 'Orla Finch',
    handles: { email: 'orla@finchworks.example', x: 'orlafinch', github: 'orlafinch' },
    occupation: 'maintains small JavaScript libraries',
    headline: 'Author of tidequeue'
  });
  const shop = rememberActor({
    ...persona('takedowns-bench-shop'),
    id: 'org:brightpine.example',
    kind: 'org',
    name: 'Brightpine Templates',
    handles: { email: 'hello@brightpine.example' },
    website: 'https://brightpine.example'
  });
  await vfs.write(
    'phone',
    '/Projects/tidequeue/.git/config',
    '[remote "origin"]\n\turl = https://github.com/orlafinch/tidequeue.git\n'
  );
  await vfs.write('phone', '/Projects/tidequeue/src/drain.js', QUEUE);
  await vfs.write('phone', '/Projects/tidequeue/LICENSE', LICENCE);
  const made = await createRepo({
    name: 'fastlane-queue',
    description: 'A tiny job queue',
    at: now - 9 * DAY
  });
  if (made.ok)
    await commitFiles(made.repo.key, {
      branch: 'main',
      message: 'Add the queue',
      files: [
        { path: 'lib/drain.js', data: QUEUE },
        { path: 'README.md', data: '# fastlane-queue\n\nA tiny job queue I wrote for my scripts.\n' }
      ],
      at: now - 8 * DAY
    });
  createPost({
    text: 'Notes from a year of small models: write the evaluation first, keep the data boring, and delete the clever part of the training loop before it deletes your weekend.'
  });
  if (params.has('bare')) return;
  publishPage({
    url: 'https://brightpine.example/small-models-guide',
    title: 'The Small Models Guide',
    body: 'Notes from a year of small models: write the evaluation first, keep the data boring, and delete the clever part of the training loop before it deletes your weekend.\n\nThe full guide is **$29**.',
    kind: 'product',
    byId: shop.id,
    publishedAt: now - 3 * DAY
  });
  const repo = publishedByPlayer().find(({ platform }) => platform === 'github');
  const notice = repo && {
    ...formFor(orla, {
      url: repo.url,
      work: 'tidequeue, a job queue for Node.js that I have publishedByPlayer since 2024 under the MIT license.',
      workUrl: 'https://github.com/orlafinch/tidequeue',
      claim:
        'lib/drain.js is src/drain.js of tidequeue, including my comment, without my copyright notice and without the license text. The MIT license allows the use only when both are included.'
    }),
    remedy: 'Add the license file and my copyright notice, or remove the file.'
  };
  const sent = notice && flow.submit({ platform: 'github', form: notice, byId: orla.id, at: now - 3 * DAY });
  if (sent?.ok)
    await flow.remove(sent.case.id, now - 2 * DAY, {
      reason: 'The whole repository consists of the reported file.',
      message: 'The repository was disabled.'
    });
}

export default function TakedownsBench(): React.JSX.Element {
  return <Bench modules={[takedowns, x, google, chrome, huggingface, code, sites, deals, law]} seed={seed} />;
}
