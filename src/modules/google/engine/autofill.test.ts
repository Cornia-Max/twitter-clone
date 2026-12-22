import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { accountsState, createAccount } from '@/world/accounts';
import { mail, notifications } from '@/world/comms';
import { companies } from '@/world/company';
import { cabinet, requests } from '@/world/papers';
import { player } from '@/world/player';
import { draftFor, startFilling } from './autofill';
import { receive, startReceiving } from './receive';
import { gmail, setPrefs } from './state';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Unsubscribe } from '@/contracts/common';

const claude = vi.hoisted(() => ({ answers: {} as Record<string, unknown>, asked: [] as string[] }));
vi.mock('@/brain', async (real) => ({
  ...(await real<object>()),
  brainAvailable: () => true,
  brain: {
    json: async ({ task }: { task: string }) => {
      claude.asked.push(task);
      return claude.answers[task];
    }
  }
}));

const need = {
  papers: [],
  files: [],
  write: null,
  outside: null,
  fact: null,
  lacks: 'nothing',
  question: null
};
const reading = {
  asks: true,
  who: 'Blue Reef',
  needs: [
    { ...need, text: 'Owners with ID', papers: ['owners', 'owner_id'] },
    { ...need, text: 'Workload', question: { ask: 'What are the GPUs for?', guess: 'Our coding model' } }
  ],
  warning: null,
  reply: 'Hello,\n\nthe owners are attached. The GPUs are for [[1]].\n\nAlex Rivera'
};

let me: SimAccount;
let stops: Unsubscribe[] = [];
beforeEach(async () => {
  claude.asked = [];
  claude.answers = {
    'papers.read': reading,
    'papers.reply': { reply: 'Hello,\n\nthe GPUs are for our coding model.\n\nAlex Rivera' }
  };
  for (const slice of [mail, accountsState, gmail, notifications, companies, cabinet, requests, player])
    slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      name: 'Alex Rivera',
      birthday: '1990-01-02',
      home: {
        city: 'Kingston',
        region: 'Kingston',
        country: 'Jamaica',
        countryCode: 'JM',
        lat: 18,
        lon: -76.8
      }
    } as never;
  });
  companies.set((s) => {
    s.items.co = {
      id: 'co',
      name: 'Larkfield',
      legalName: 'Larkfield LLC',
      type: 'LLC',
      state: 'Delaware',
      status: 'active',
      description: 'Trains language models',
      address: 'Kingston, Jamaica',
      filedAt: Date.UTC(2026, 10, 1),
      incorporatedAt: Date.UTC(2026, 10, 1),
      sharesAuthorized: 100,
      holders: [{ name: 'Alex Rivera', shares: 100, class: 'common' }]
    } as never;
    s.currentId = 'co';
  });
  provide('register', {
    papers: () => [],
    filings: () => [],
    registeredAgent: () => 'Harvard Business Services, Inc.',
    registeredOffice: () => '16192 Coastal Highway, Lewes, DE 19958'
  } as never);
  me = await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
});
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
});

const start = (): void => void (stops = [startReceiving(), ...startFilling()]);
const arrives = (): Email =>
  receive({
    from: { name: 'Blue Reef Leasing', email: 'office@bluereef.example' },
    to: { name: 'Alex Rivera', email: 'alex@gmail.com' },
    subject: 'Your reservation',
    text: 'Please send us the owners of the company with a copy of their ID, and tell us the workload.',
    provenance: 'simulated'
  })!;
const filled = async (item: Email): Promise<Email> => {
  clock.advance(5 * SECOND);
  runDueTasks(clock.now());
  return vi.waitFor(() => {
    const draft = draftFor(item.id);
    if (!draft) throw new Error('not yet');
    return draft;
  });
};

it('has the answer ready before the mail is opened, and leaves sending it to the player', async () => {
  start();
  const item = arrives();
  const draft = await filled(item);
  expect(draft).toMatchObject({ folder: 'drafts', threadId: item.threadId });
  expect(draft.to[0].email).toBe('office@bluereef.example');
  expect(draft.text).toContain('coding model');
  expect(draft.attachments?.map(({ name }) => name)).toEqual([
    'List of owners.pdf',
    "Copy of the owner's ID.pdf"
  ]);
  await vi.waitFor(() =>
    expect(notifications.get().items[0]).toMatchObject({
      title: 'Your reply to Blue Reef is ready',
      path: `/compose?draft=${draft.id}`
    })
  );
  // A suggestion nobody has looked at is not something the company remembers as its own words.
  expect(cabinet.get().known.co).toBeUndefined();
});

it('looks at the mails that already waited when it is new, once', async () => {
  stops = [startReceiving()];
  const old = arrives();
  mail.set((s) => void (s.items[0].at -= 2 * DAY));
  startFilling().forEach((stop) => stops.push(stop));
  expect(pendingTasks('gmail.fill').map(({ payload }) => payload.mailId)).toEqual([old.id]);
  clock.advance(MINUTE);
  await filled(old);
});

it('asks when only the player can know something, and does nothing when it is turned off', async () => {
  claude.answers['papers.read'] = {
    ...reading,
    needs: [
      ...reading.needs,
      { ...need, text: 'Passport number', question: { ask: 'Which number?', guess: null } }
    ]
  };
  start();
  const item = arrives();
  clock.advance(5 * SECOND);
  runDueTasks(clock.now());
  await vi.waitFor(() =>
    expect(notifications.get().items[0].title).toBe('Blue Reef needs 3 things from you')
  );
  expect(draftFor(item.id)).toBeUndefined();

  setPrefs(me.id, { autofill: false });
  arrives();
  expect(pendingTasks('gmail.fill')).toEqual([]);
});
