import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks, schedule } from '@/kernel/scheduler';
import { accountsState, createAccount } from '../accounts';
import { actors, converse, rememberActor } from '../actors';
import { deliverEmail, mail } from '../comms';
import { money, openAccount } from '../money';
import { persona } from '../personas';
import { areaAt } from './address';
import { invoicesDue, setAutopay } from './bills';
import { changeFile, customers, fileOf, isApproved } from './files';
import { handIn } from './hand-in';
import { openAccountDesk } from './registry';
import { issueInvoice, payInvoice, tellDesk } from './settle';
import { applyDecided, startAccountDesk } from './start';
import { readHanded } from './proof';
import { honest } from './rules';
import type { Actor } from '@/contracts/actors';
import type { Decision } from './work';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({ mirror: { faviconUrl: () => '', raw: async () => null } }));

interface Request {
  task: string;
  prompt: string;
}
let mind: Record<string, (request: Request) => unknown>;
const last = (task: string): string =>
  json.mock.calls.map(([request]) => request as Request).findLast((request) => request.task === task)
    ?.prompt ?? '';

const NOTHING = {
  concerns: true,
  subject: null,
  contact: null,
  ask: [],
  checks: [],
  status: 'unchanged',
  reason: null,
  reviewDays: null,
  terms: [],
  invoices: [],
  bookings: [],
  notice: null,
  promises: [],
  settled: [],
  refund: [],
  tell: 'Thanks.',
  changes: [],
  letter: null
};
const LIST = {
  ...NOTHING,
  subject: '1,024 GPUs from January',
  contact: { name: 'Maya', role: 'Key accounts' },
  ask: [
    { text: 'Certificate of incorporation', kind: 'paper' },
    { text: 'Company website', kind: 'website' }
  ]
};
const reply = {
  decision: 'reply',
  delayMinutes: 1,
  messages: ['We need two things.'],
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  conduct: 'fine',
  actions: []
};

const later = async (ms: number): Promise<void> => {
  clock.advance(ms);
  for (let i = 0; i < 8; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

let cloud: Actor;
let stops: (() => void)[] = [];
const write = (text: string) =>
  converse({
    actorId: cloud.id,
    channel: 'email',
    transcript: [{ from: 'player', text, at: clock.now() }]
  });

beforeEach(async () => {
  for (const slice of [customers, mail, accountsState, actors, money]) slice.reset();
  for (const kind of ['account.event', 'account.review', 'account.promise'] as const)
    for (const { id } of pendingTasks(kind)) cancelTask(id);
  json.mockReset();
  mind = { 'account.desk': () => LIST, 'converse.email': () => reply };
  json.mockImplementation(async (request: Request) => {
    const answer = mind[request.task];
    if (!answer) throw new Error(`unexpected call: ${request.task}`);
    return answer(request);
  });
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  cloud = rememberActor({
    ...persona('cloud'),
    id: 'org:bigcloud.test',
    kind: 'org',
    name: 'Bigcloud',
    website: 'https://bigcloud.test',
    handles: { email: 'sales@bigcloud.test' }
  });
  stops = [startAccountDesk()];
});
afterEach(() => stops.forEach((stop) => stop()));

describe('the desk of a company', () => {
  it('keeps a record for a company no app knows, once the answer arrives', async () => {
    const answer = await write('We would like 1,024 GPUs from January.');
    expect(answer.decision).toBe('reply');
    expect(last('converse.email')).toContain('Certificate of incorporation; Company website');
    expect(fileOf(cloud.id)).toBeUndefined();
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)).toMatchObject({
      status: 'open',
      contact: { name: 'Maya' },
      requirements: [{ state: 'missing' }, { state: 'missing' }]
    });
    expect(areaAt('https://bigcloud.test/customer')?.actor.id).toBe(cloud.id);
    expect(areaAt('https://bigcloud.test/pricing')).toBeUndefined();
  });

  it('does not count a paper nobody sent, and reviews nothing that has gaps', () => {
    const wrong = {
      ...LIST,
      checks: [{ n: 1, state: 'received', why: null }],
      status: 'review'
    } as unknown as Decision;
    expect(honest(wrong, undefined, 'What do you need from us?')).toMatchObject({
      checks: [],
      status: 'open'
    });
    expect(honest(wrong, undefined, 'Here it is\n[Attachment: certificate.pdf]').checks).toHaveLength(1);
  });

  it('does not take back a yes because of something it had known before', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    changeFile(cloud.id, (file) => void (file.status = 'approved'));
    const no = { ...NOTHING, status: 'declined', reason: 'No bank letter.' } as unknown as Decision;
    expect(honest(no, fileOf(cloud.id), '')).toMatchObject({ status: 'unchanged', letter: null });
  });

  it('does not send an answer that something newer has overtaken', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    await write('What about the price?');
    const from = { name: 'Cloud', email: 'sales@cloud.example' };
    schedule(
      'gmail.reply',
      {
        threadId: 't',
        inReplyTo: 'm',
        from,
        text: 'We still need the website.',
        actorId: cloud.id,
        actions: []
      },
      { in: 5 * DAY }
    );
    mind['account.desk'] = () => ({
      ...NOTHING,
      letter: { subject: 'All here', text: 'Thanks for the site.' }
    });
    tellDesk(cloud.id, 'The customer handed in the website.');
    await later(MINUTE);
    expect(pendingTasks('gmail.reply')).toHaveLength(0);
    expect(last('account.desk')).toContain('We still need the website.');
    expect(mail.get().items.some(({ text }) => text === 'Thanks for the site.')).toBe(true);
  });

  it('leaves a partnership to the one contract the two sides write', async () => {
    await write('Shall we be partners? 1,024 GPUs from January, and your logo on our page.');
    await applyDecided(cloud.id);
    expect(last('converse.email')).not.toContain('Certificate of incorporation');
    expect(fileOf(cloud.id)).toBeUndefined();
  });

  it('says something about a partnership that is proposed beside an order for machines', async () => {
    stops.push(
      openAccountDesk({
        service: 'bigcloud',
        domains: ['bigcloud.test'],
        instead: ['send_contract'],
        changes: () => []
      })
    );
    await write('1,024 GPUs please, and shall we be partners?');
    expect(last('account.desk')).toContain('speaks of working together');
    await write('1,024 GPUs please.');
    expect(last('account.desk')).not.toContain('speaks of working together');
  });

  it('never makes the list longer, and ends a complete one in a review and a decision', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    mind['account.desk'] = () => ({
      ...NOTHING,
      ask: [{ text: 'A letter from your grandmother', kind: 'paper' }],
      checks: [
        { n: 1, state: 'accepted', why: null },
        { n: 2, state: 'accepted', why: 'Shows the product' }
      ],
      promises: [
        { text: 'Tell them our decision', days: 2 },
        { text: 'Send the price list', days: 60 }
      ]
    });
    await write('Here they are\n[Attachment: certificate.pdf]');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.requirements).toHaveLength(2);
    expect(fileOf(cloud.id)?.status).toBe('review');
    // The review ends in the decision; the same as a promise would be a second one.
    expect(fileOf(cloud.id)?.promises.map(({ text }) => text)).toEqual(['Send the price list']);
    mind['account.desk'] = () => ({
      ...NOTHING,
      status: 'approved',
      reason: 'All good.',
      letter: { subject: 'You are approved', text: 'Welcome.' }
    });
    await later(4 * DAY);
    expect(fileOf(cloud.id)).toMatchObject({ status: 'approved', reason: 'All good.' });
    expect(mail.get().items.some(({ text }) => text === 'Welcome.')).toBe(true);
    expect(pendingTasks('account.review')).toHaveLength(0);
  });

  it('waits for nothing any more once somebody is approved without it', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.requirements).toHaveLength(2);
    mind['account.desk'] = () => ({
      ...NOTHING,
      checks: [{ n: 1, state: 'accepted', why: null }],
      status: 'approved',
      reason: 'The certificate is enough.'
    });
    await write('Here it is\n[Attachment: certificate.pdf]');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.status).toBe('approved');
    expect(fileOf(cloud.id)?.requirements.map(({ state }) => state)).toEqual(['accepted']);
    // A small question afterwards takes nothing back.
    mind['account.desk'] = () => ({
      ...NOTHING,
      newMatter: true,
      status: 'open',
      tell: 'No second seat for free.'
    });
    await write('Can we get a second seat for free?');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.status).toBe('approved');
    // A word about a bill does not give the whole matter its name.
    const { subject } = fileOf(cloud.id)!;
    const { number } = issueInvoice(cloud.id, {
      kind: 'invoice',
      text: 'June',
      amountCents: 100,
      dueAt: clock.now() + DAY
    })!;
    mind['account.desk'] = () => ({ ...NOTHING, subject: `Invoice ${number}` });
    await write('When is it due?');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.subject).toBe(subject);
  });

  it('carries out changes of the app at the moment the answer arrives, and only what is possible', async () => {
    const raised = vi.fn(() => 'The limit is 500 now.');
    stops.push(
      openAccountDesk({
        service: 'bigcloud',
        domains: ['bigcloud.test'],
        changes: () => [
          {
            id: 'raise_limit',
            what: 'raise it',
            allow: ({ amount = 0 }) => (amount <= 500 ? true : 'at most 500'),
            run: raised
          }
        ]
      })
    );
    mind['account.desk'] = ({ prompt }) => ({
      ...NOTHING,
      changes: [{ id: 'raise_limit', amount: prompt.includes('at most 500') ? 500 : 900, text: null }]
    });
    await write('Please raise my limit');
    expect(raised).not.toHaveBeenCalled();
    await applyDecided(cloud.id);
    expect(raised).toHaveBeenCalledWith({ amount: 500 });
  });

  it('counts money only when it was paid', async () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 900_000
    });
    mind['account.desk'] = () => ({ ...LIST, ask: [{ text: 'Deposit', kind: 'money' }] });
    await write('Hello');
    await applyDecided(cloud.id);
    mind['account.desk'] = () => ({ ...NOTHING, checks: [{ n: 1, state: 'accepted', why: null }] });
    await write('I have paid, promise');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.requirements[0].state).toBe('missing');
    const invoice = issueInvoice(cloud.id, {
      kind: 'deposit',
      text: 'Deposit',
      amountCents: 500_000,
      dueAt: clock.now() + DAY
    })!;
    expect(payInvoice(cloud.id, invoice.id, { accountId: account.id })).toEqual({ ok: true });
    expect(fileOf(cloud.id)?.requirements[0].state).toBe('accepted');
    expect(fileOf(cloud.id)?.invoices[0].status).toBe('paid');
  });

  it('ticks what is handed in and has it looked at once', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    const [paper] = fileOf(cloud.id)!.requirements;
    handIn(cloud.id, [{ requirementId: paper.id, name: 'answer', text: 'File number 123' }], 'here');
    expect(fileOf(cloud.id)?.requirements[0].state).toBe('received');
    tellDesk(cloud.id, 'Something else');
    expect(pendingTasks('account.event')).toHaveLength(1);
    expect(pendingTasks('account.event')[0].payload.happened).toContain('Something else');
    expect(await readHanded(fileOf(cloud.id))).toContain('File number 123');
  });

  it('opens a new matter for a customer who wants more, and keeps the yes they have', async () => {
    await write('64 GPUs please');
    await applyDecided(cloud.id);
    changeFile(cloud.id, (file) => {
      file.status = 'approved';
      file.approvedAt = clock.now();
      for (const one of file.requirements) one.state = 'accepted';
    });
    clock.advance(DAY);
    mind['account.desk'] = () => ({
      ...NOTHING,
      newMatter: true,
      status: 'open',
      subject: 'Re: more gpus',
      ask: [{ text: 'New bank letter', kind: 'paper' }]
    });
    await write('Now 1,024 GPUs please');
    await applyDecided(cloud.id);
    const file = fileOf(cloud.id)!;
    expect(isApproved(file)).toBe(true);
    expect(file).toMatchObject({ status: 'open', subject: 'More gpus', earlier: [{ status: 'approved' }] });
    expect(file.requirements.map(({ text }) => text)).toEqual(['New bank letter']);
  });

  it('asks once more when a decision contradicts itself, and then says plainly how things stand', async () => {
    await write('1,024 GPUs please');
    await applyDecided(cloud.id);
    mind['account.desk'] = () => ({ ...NOTHING, status: 'declined', reason: 'No papers.', tell: 'No.' });
    json.mockClear();
    await write('Hello, is anybody there?');
    expect(last('account.desk')).toContain('Nobody is turned down for something that has not come yet');
    expect(last('converse.email')).toContain('Nothing is decided yet');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.status).toBe('open');
  });

  it('does not ask again for what the customer has said in their own words', async () => {
    mind['account.desk'] = () => ({
      ...LIST,
      ask: [
        { text: 'Name and title of who signs', kind: 'answer' },
        { text: 'Purpose', kind: 'answer' }
      ],
      checks: [
        { n: 1, words: 'i sign, im the founder', why: 'not yet received', state: 'missing' },
        { n: 2, words: 'For research', why: null, state: 'missing' }
      ]
    });
    await write('yo 1024 gpus. I sign, im the founder');
    await applyDecided(cloud.id);
    expect(fileOf(cloud.id)?.requirements.map(({ state }) => state)).toEqual(['accepted', 'missing']);
  });

  it('pays invoices by itself when the player wants that, and nothing beyond the balance', async () => {
    const { id: accountId } = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 150_000
    });
    await write('Hello');
    await applyDecided(cloud.id);
    const bill = (text: string) =>
      issueInvoice(cloud.id, { kind: 'invoice', text, amountCents: 100_000, dueAt: clock.now() + DAY })!;
    bill('May');
    expect(invoicesDue(clock.now() + 2 * DAY)).toMatchObject([{ name: 'Bigcloud', cents: 100_000 }]);
    setAutopay(cloud.id, { accountId });
    expect(invoicesDue(clock.now() + 2 * DAY)).toEqual([]);
    await later(DAY + MINUTE);
    expect(fileOf(cloud.id)?.invoices[0].status).toBe('paid');
    bill('June');
    await later(DAY + MINUTE);
    expect(fileOf(cloud.id)?.invoices[1].status).toBe('open');
  });

  it('reads in a conversation from before there were records, without a mail', async () => {
    const at = clock.now() - DAY;
    for (const [i, mine] of [true, false].entries())
      deliverEmail({
        from: mine
          ? { name: 'Alex', email: 'alex@gmail.com' }
          : { name: 'Bigcloud', email: 'sales@bigcloud.test' },
        actorId: mine ? undefined : cloud.id,
        subject: 'GPUs',
        text: mine ? '1,024 GPUs?' : 'Send us your certificate and your website.',
        threadId: 't1',
        provenance: mine ? 'player' : 'simulated',
        at: at + i
      });
    const before = mail.get().items.length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stops.push(startAccountDesk());
    vi.advanceTimersByTime(9000);
    vi.useRealTimers();
    await later(60_000);
    expect(fileOf(cloud.id)?.requirements).toHaveLength(2);
    expect(mail.get().items).toHaveLength(before);
  });
});
