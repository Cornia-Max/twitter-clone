import ailabs from '@/modules/ailabs/module';
import google from '@/modules/google/module';
import * as send from '@/modules/ailabs/engine/chat/send';
import * as orgs from '@/modules/ailabs/engine/dev/orgs';
import { enter } from '@/modules/ailabs/engine/login';
import { menuOf, PRODUCT_LIST } from '@/modules/ailabs/engine/chat/products';
import * as plans from '@/modules/ailabs/engine/chat/plans';
import { addMessage, chats, deskKey, editDesk } from '@/modules/ailabs/engine/chat/store';
import { lookAtReality } from '@/modules/ailabs/engine/race/reality';
import { planAll, release } from '@/modules/ailabs/engine/race/releases';
import { liveModels, race } from '@/modules/ailabs/engine/race/state';
import { incidentsOf, statusBook } from '@/modules/ailabs/engine/status';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { Bench, devHandle } from '@/os/bench';
import { currentAccount, restrictAccount } from '@/world/accounts';
import { money } from '@/world/money';
import type { ProductId } from '@/modules/ailabs/engine/chat/products';

const TIMER = `<artifact id="focus-timer" type="html" title="Focus timer">
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f4efe6; font: 16px/1.5 Georgia, serif; color: #2d2a26 }
  main { text-align: center }
  .ring { width: 240px; height: 240px; transform: rotate(-90deg) }
  .ring circle { fill: none; stroke-width: 10 }
  .track { stroke: #e2d9c8 }
  .left { stroke: #c8643f; stroke-linecap: round; stroke-dasharray: 691; transition: stroke-dashoffset 1s linear }
  .time { font-size: 52px; margin-top: -160px; margin-bottom: 86px; font-variant-numeric: tabular-nums }
  button { font: inherit; padding: 10px 26px; border: 0; border-radius: 999px; background: #2d2a26; color: #fff; cursor: pointer }
  button + button { background: transparent; color: inherit }
</style>
</head>
<body>
<main>
  <svg class="ring" viewBox="0 0 240 240"><circle class="track" cx="120" cy="120" r="110"/><circle class="left" cx="120" cy="120" r="110"/></svg>
  <div class="time">25:00</div>
  <button id="go">Start</button><button id="reset">Reset</button>
</main>
<script>
  const total = 25 * 60; let left = total, timer
  const show = () => {
    document.querySelector('.time').textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0')
    document.querySelector('.left').style.strokeDashoffset = 691 * (1 - left / total)
  }
  go.onclick = () => {
    if (timer) { clearInterval(timer); timer = null; go.textContent = 'Start'; return }
    go.textContent = 'Pause'; timer = setInterval(() => { left = Math.max(0, left - 1); show() }, 1000)
  }
  reset.onclick = () => { left = total; show() }
</script>
</body>
</html>
</artifact>`;

type Turn = [role: 'user' | 'assistant', text: string];
const TALKS: { title: string; age: number; turns: Turn[] }[] = [
  {
    title: 'Focus timer page',
    age: 12 * MINUTE,
    turns: [
      ['user', 'Make me a small page with a 25 minute focus timer. Warm colours, nothing else on it.'],
      [
        'assistant',
        `${TIMER}\n\nThe timer runs in the page itself, so it keeps counting while you work in another tab. **Start** also pauses, and the ring empties as the time passes.\n\nTwo things you may want to change:\n\n- the length, in \`const total = 25 * 60\`\n- the accent, in \`.left { stroke: … }\``
      ]
    ]
  },
  {
    title: 'Batch size and learning rate',
    age: 3 * HOUR,
    turns: [
      ['user', 'If I double the batch size, what should I do with the learning rate?'],
      [
        'assistant',
        'It depends on the optimiser.\n\n| Optimiser | Usual rule | Why |\n|---|---|---|\n| SGD with momentum | multiply by 2 | the gradient noise falls with the batch size |\n| Adam, AdamW | multiply by √2 | the update is already normalised |\n\nBoth hold only up to a point. Past the *critical batch size* a larger batch buys almost nothing, and the rule breaks down.\n\n```python\nscale = new_batch / old_batch\nlr = base_lr * (scale if optimiser == "sgd" else scale ** 0.5)\n```\n\nWarm up for longer as well: a few hundred steps more is cheap insurance.'
      ],
      ['user', 'And how do I find that critical batch size?'],
      [
        'assistant',
        'Measure the **gradient noise scale**: compare the variance of gradients across small batches with the squared norm of their mean. Their ratio is close to the batch size where doubling stops paying off.\n\n1. Take 8 to 16 micro-batches at the same weights.\n2. Compute the mean gradient and the variance around it.\n3. Divide the variance by the squared norm of the mean.\n\nRepeat it later in training, because the number grows as the loss falls.'
      ]
    ]
  },
  {
    title: 'Dinner for six on Saturday',
    age: 26 * HOUR,
    turns: [
      ['user', 'Dinner for six, one of them vegan?'],
      ['assistant', 'A large tray of roasted vegetables with two sauces works for everyone.']
    ]
  },
  {
    title: 'Lease renewal letter',
    age: 4 * DAY,
    turns: [
      ['user', 'Help me answer my landlord'],
      ['assistant', 'Of course. What does the letter say?']
    ]
  },
  {
    title: 'Rust borrow checker error',
    age: 11 * DAY,
    turns: [
      ['user', 'cannot borrow as mutable more than once'],
      ['assistant', 'Two mutable references are alive at the same time.']
    ]
  }
];

async function accounts(): Promise<void> {
  for (const { id } of PRODUCT_LIST)
    await enter(id, { name: 'Alex Rivera', email: 'alex.rivera.sim@gmail.com', via: 'google' });
}

function fill(product: ProductId): void {
  const key = deskKey(product);
  const modelId = menuOf(product).at(-2)?.id;
  editDesk(key, (desk) => {
    desk.projects.garden = {
      id: 'garden',
      name: 'Community garden',
      description: 'Planning, volunteers and the spring opening',
      instructions: 'We have 14 beds and about 30 volunteers. Answers should be practical and short.',
      files: [],
      createdAt: clock.now() - 9 * DAY
    };
  });
  for (const [n, { title, age, turns }] of TALKS.entries()) {
    const id = `${product}-${n}`;
    editDesk(key, (desk) => {
      desk.chats[id] = {
        id,
        title,
        createdAt: clock.now() - age,
        updatedAt: 0,
        messages: {},
        leaf: null,
        modelId
      };
    });
    let parentId: string | null = null;
    for (const [role, text] of turns)
      parentId = addMessage(key, id, { parentId, role, text, ...(role === 'assistant' && { modelId }) }).id;
    editDesk(key, (desk) => void (desk.chats[id].updatedAt = clock.now() - age));
  }
}

async function developer(): Promise<void> {
  for (const service of ['google']) if (!currentAccount(service)) return;
  const card = Object.values(money.get().cards)[0];
  for (const vendor of ['anthropic', 'openai', 'google'] as const) {
    const org = orgs.openOrg(vendor);
    if (!org || !card) continue;
    orgs.createKey(org.id, 'agent-backend');
    orgs.buyCredits(org.id, 10_000, { cardId: card.id });
  }
}

/**
 * ?seed=new nobody signed in anywhere · ?seed=accounts signed in, nothing done · ?seed=chats a history, a project and
 * artifacts · ?seed=developer API organisations with a key and credit as well
 */
async function seed(): Promise<void> {
  Object.assign(devHandle, {
    ailabs: {
      ...send,
      ...orgs,
      ...plans,
      chats,
      race,
      liveModels,
      release,
      planAll,
      editDesk,
      deskKey,
      menuOf
    },
    /** As if this world had been running for that long, so that its status pages have a history. */
    ageStatus: (days: number) => {
      statusBook.set((s) => void (s.since = clock.now() - days * DAY));
      return incidentsOf('status.claude.com').map(({ title, from, impact }) => [
        title,
        new Date(from).toISOString(),
        impact
      ]);
    },
    suspend: (product: ProductId) => {
      const account = currentAccount(product);
      if (account)
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: 'Repeated violations of the usage policy.',
          label: product
        });
    }
  });
  const wanted = new URLSearchParams(location.search).get('seed') ?? 'chats';
  await lookAtReality();
  if (wanted === 'new' || sessionStorage.getItem('bench-ailabs') === wanted) return;
  sessionStorage.setItem('bench-ailabs', wanted);
  await accounts();
  if (wanted === 'accounts') return;
  for (const { id } of PRODUCT_LIST) fill(id);
  if (wanted === 'developer') await developer();
}

const Page = (): React.JSX.Element => <Bench modules={[google, ailabs]} seed={seed} />;
export default Page;
