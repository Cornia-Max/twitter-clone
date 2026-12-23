import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { createAccount } from '@/world/accounts';
import { deliverEmail } from '@/world/comms';
import { companies } from '@/world/company';
import { money } from '@/world/money';
import { player } from '@/world/player';
import { checkFiles, readFiles, wordsIn } from './read';
import { KINDS } from './kinds';
import { lineOf, makePaper, orderPaper, startMaking } from './make';
import { answered, gather, impostor, piecesOf, questionsOf, readRequest, requests } from './requests';
import { printPaper } from './print';
import { cabinet, tell } from './state';
import { pdfText } from './text';
import type { Company } from '@/contracts/company';
import type { Message, Asked } from './requests';
import type { Paper } from './state';
import type { Sent } from './read';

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

const company: Company = {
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
  fileNumber: '7654321',
  ein: '88-1234567',
  sharesAuthorized: 100,
  holders: [{ name: 'Alex Rivera', shares: 100, class: 'common' }]
} as unknown as Company;

const asSent = (paper: Paper, name = `${paper.title}.pdf`): Sent => ({
  name,
  mime: 'application/pdf',
  sizeBytes: paper.sizeBytes,
  url: paper.url
});
const words = async (kind: string): Promise<string> => wordsIn(asSent(await makePaper('co', { kind })));

startMaking();
beforeEach(() => {
  claude.asked = [];
  for (const slice of [companies, cabinet, money, requests, player]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      name: 'Alex Rivera',
      birthday: '1990-01-02',
      phone: '+1 876 555 0100',
      home: {
        city: 'Kingston',
        region: 'Kingston',
        country: 'Jamaica',
        countryCode: 'JM',
        timezone: 'America/Jamaica',
        lat: 18,
        lon: -76.8
      }
    } as never;
  });
  companies.set((s) => {
    s.items.co = company;
    s.currentId = 'co';
  });
  money.set((s) => {
    s.accounts.acc = {
      id: 'acc',
      kind: 'checking',
      institution: 'mercury',
      owner: 'business',
      name: 'Checking',
      holder: 'Larkfield LLC',
      number: '000123456789',
      routing: '021000021',
      balanceCents: 250_000_00,
      openedAt: Date.UTC(2026, 10, 3),
      status: 'active'
    };
  });
  provide('register', {
    papers: () => [],
    filings: () => [],
    registeredAgent: () => 'Harvard Business Services, Inc.',
    registeredOffice: () => '16192 Coastal Highway, Lewes, DE 19958'
  } as never);
});

it('prints what it reads', async () => {
  const text = await pdfText(
    printPaper({
      title: 'Café (draft) \\ one',
      from: { name: 'Larkfield LLC' },
      blocks: [
        { text: 'First line.\n- a point' },
        { rows: [['EIN', '88-1234567']] },
        { table: { head: ['Name', 'Share'], rows: [['Zoë – Smith', '100%']] } }
      ],
      signatures: [{ name: 'Alex Rivera', title: 'Owner', date: 'today' }]
    })
  );
  for (const part of ['Café (draft) \\ one', '88-1234567', 'Zoë – Smith', 'Alex Rivera', 'a point'])
    expect(text).toContain(part);
});

it('fills every paper of its own with what is true, and leaves no hole', async () => {
  const own = KINDS.filter(({ by }) => by === 'self');
  expect(own.length).toBeGreaterThan(5);
  for (const { id } of own) {
    const text = await words(id);
    // The scan of a card is the card and nothing else.
    expect(text, id).toMatch(id === 'owner_id' ? /^Scan in colour/ : /Larkfield LLC/);
    expect(text, id).not.toMatch(/undefined|\bnull\b|\bNaN\b|\[|mirrorworld/);
  }
  expect(await words('beneficial')).toMatch(/Alex Rivera[\s\S]*100%[\s\S]*January 2, 1990/);
  expect(await words('owner_id')).toContain('January 2, 1990');
  expect(await words('tax')).toContain('W-8BEN');
  expect(await words('books')).toContain('$250,000.00');
  expect(await vfs.exists('phone', '/Documents/Larkfield/List of owners.pdf')).toBe(true);
  expect(await vfs.exists('drive', '/Larkfield/List of owners.pdf')).toBe(true);
});

it('asks once about an owner it does not know, and is out of date when the owners change', async () => {
  const list = KINDS.find(({ id }) => id === 'owners')!;
  await makePaper('co', { kind: 'owners' });
  expect(lineOf(company, list).state).toBe('ready');
  const two = {
    ...company,
    holders: [...company.holders, { name: 'Mira Chen', shares: 100, class: 'common' as const }]
  };
  companies.set((s) => void (s.items.co = two));
  const [question] = lineOf(two, list).asks;
  expect(lineOf(two, list)).toMatchObject({ state: 'make', stale: expect.any(String) });
  expect(question).toContain('Mira Chen');
  tell('co', question, 'March 3, 1988, 12 Hope Road, Kingston');
  expect(lineOf(two, list).asks).toEqual([]);
  const text = await words('owners');
  expect(text).toMatch(/Mira Chen\s+50%\s+March 3, 1988/);
  expect(text).toContain('12 Hope Road');
});

it('gets papers of others for money and after a while, and never twice', async () => {
  const kind = KINDS.find(({ id }) => id === 'insurance')!;
  const order = {
    kind: 'insurance',
    title: kind.title(company),
    issuer: kind.issuer!(company),
    brief: '',
    costCents: kind.costCents!,
    waits: kind.waits!
  };
  expect(await orderPaper('co', order, { accountId: 'acc' })).toMatchObject({ ok: true });
  expect(await orderPaper('co', order, { accountId: 'acc' })).toMatchObject({ ok: false });
  expect(money.get().accounts.acc.balanceCents).toBe(250_000_00 - kind.costCents!);
  expect(lineOf(company, kind).state).toBe('ordered');
  clock.advance(HOUR);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(lineOf(company, kind).state).toBe('ready'));
  expect(pendingTasks('papers.issue')).toHaveLength(0);
  const { paper } = lineOf(company, kind);
  expect(await checkFiles([asSent(paper!)])).toContain('has the same document on file');
  // Somebody with a text editor.
  const forged = printPaper({
    title: 'Certificate of liability insurance',
    from: {
      name: 'Harbor Point Insurance Company',
      lines: ['Small business policies', 'Certificates and claims']
    },
    blocks: [{ text: (await wordsIn(asSent(paper!))).replaceAll('$1,000,000', '$9,000,000') }]
  });
  await vfs.write('phone', '/Documents/forged.pdf', forged);
  const found = await checkFiles([
    {
      name: 'forged.pdf',
      mime: 'application/pdf',
      sizeBytes: forged.length,
      url: 'vfs:phone:/Documents/forged.pdf'
    }
  ]);
  expect(found).toContain('reads differently');
  expect(found).toContain('$9,000,000');
  clock.advance(370 * DAY);
  expect(lineOf(company, kind).stale).toBeTruthy();
});

const message: Message = {
  id: 'm1',
  app: 'gmail',
  path: '/thread/t1',
  from: { name: 'Blue Reef Leasing', address: 'office@bluereef.example' },
  text: 'Please send your EIN, a list of owners with ID and tell us when you want to move in.'
};
const answer = {
  asks: true,
  who: 'Blue Reef',
  needs: [
    { text: 'EIN', papers: [], files: [], write: null, outside: null, fact: '88-1234567', question: null },
    {
      text: 'Owners with ID',
      papers: ['owners', 'owner_id', 'nonsense'],
      files: [99],
      write: null,
      outside: null,
      fact: null,
      question: null
    },
    {
      text: 'Moving date',
      papers: [],
      files: [],
      write: null,
      outside: null,
      fact: null,
      question: { ask: 'When do you want to move in?', guess: null }
    }
  ],
  warning: null,
  reply: 'Hello, our EIN is 88-1234567. We move in [[1]]. hf_abcdefghijklmnop'
};

it('reads a request once, gathers what it needs and answers it', async () => {
  claude.answers = { 'papers.read': answer, 'papers.reply': { reply: 'Hello, we move in on February 1.' } };
  const asked = (await readRequest(message)) as Asked;
  await readRequest(message);
  expect(claude.asked).toEqual(['papers.read']);
  expect(asked.reply).not.toContain('hf_');
  expect(asked.needs[1].papers).toEqual(['owners', 'owner_id']);
  expect(piecesOf(asked, asked.needs[1]).map(({ state, signs }) => [state, signs])).toEqual([
    ['make', true],
    ['make', false]
  ]);
  const [{ key }] = questionsOf(asked);
  const got = await gather(asked, message, { answers: { [key]: 'February 1' }, without: ['paper:owner_id'] });
  expect(got).toMatchObject({ ok: true, text: 'Hello, we move in on February 1.' });
  expect(got.ok && got.files.map(({ name }) => name)).toEqual(['List of owners.pdf']);
  expect(got.ok && (await readFiles(got.files))).toContain('January 2, 1990');
  // A second try finds what is there.
  expect(piecesOf(asked, asked.needs[1])[0].state).toBe('ready');
  answered(message.path);
  expect((await readRequest(message))?.done).toBe(true);
});

it('does not help a thief', () => {
  const from = (name: string, address: string): string | undefined =>
    impostor({ ...message, from: { name, address } });
  expect(from('Anthropic Billing', 'billing@anthropic-pay.com')).toContain('not an address of Anthropic');
  expect(from('Anthropic', 'sales@anthropic.com')).toBeUndefined();
  expect(from('Blue Reef Leasing', 'office@bluereef.example')).toBeUndefined();
});

it('doubts strangers, never the address of the organisation itself', async () => {
  const doubt = { ...answer, warning: 'Do not send papers by mail.' };
  claude.answers = { 'papers.read': doubt };
  const read = async (id: string, name: string, address: string): Promise<string | undefined> =>
    (await readRequest({ ...message, id, from: { name, address } }))?.warning;
  expect(await read('m2', 'Anthropic', 'sales@anthropic.com')).toBeUndefined();
  expect(await read('m3', 'Prize Desk', 'winner@prizepool.example')).toBe(doubt.warning);
  expect(await read('m4', 'Anthropic Billing', 'billing@anthropic-pay.com')).toContain('not an address');
});

it('warns only of what really stands in the mail', async () => {
  const read = async (
    id: string,
    sign: string | null,
    warning = 'This looks odd.'
  ): Promise<string | undefined> => {
    claude.answers = { 'papers.read': { ...answer, warning, sign } };
    return (await readRequest({ ...message, id }))?.warning;
  };
  expect(
    await read('w0', message.text.slice(0, 20), 'They threaten with a court, get a lawyer.')
  ).toBeUndefined();
  expect(await read('w1', null)).toBeUndefined();
  expect(await read('w2', 'send gift cards')).toBeUndefined();
  expect(await read('w3', message.text.slice(0, 20))).toBe('This looks odd.');
});

it('takes a list of papers for a request, whatever was ticked', async () => {
  claude.answers = { 'papers.read': { ...answer, asks: false } };
  expect((await readRequest({ ...message, id: 'm5' }))?.none).toBeUndefined();
  claude.answers = { 'papers.read': { ...answer, asks: false, needs: [] } };
  expect((await readRequest({ ...message, id: 'm6' }))?.none).toBe(true);
});

it('knows a paper by its name when the reader saw only a line of text', async () => {
  const bare = {
    ...answer.needs[0],
    papers: [],
    files: [],
    write: null,
    outside: null,
    fact: null,
    question: null
  };
  claude.answers = {
    'papers.read': {
      ...answer,
      needs: [
        { ...bare, text: 'W-9 for Larkfield LLC' },
        { ...bare, text: 'A drawing of the office' }
      ]
    }
  };
  const needs = (await readRequest({ ...message, id: 'm7' }))?.needs;
  expect(needs?.map(({ papers }) => papers)).toEqual([['tax'], []]);
});

it('lets nobody send the tax form back because it is not the printed one', async () => {
  const tax = asSent(await makePaper('co', { kind: 'tax' }));
  expect(await checkFiles([tax])).toContain('The tax office accepts it as the form itself');
});

it('reads a request again once the contract somebody asked for has come by mail', async () => {
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  const outside = { title: 'Contract for the computers', issuer: 'Spheron' };
  const need = {
    ...answer.needs[0],
    text: 'Contract with Spheron',
    papers: [],
    files: [],
    write: null,
    outside
  };
  claude.answers = { 'papers.read': { ...answer, needs: [need] } };
  const bank = { ...message, id: 'm8', text: 'Please send the Spheron contract.' };
  expect((await readRequest(bank))?.needs[0].files).toEqual([]);
  claude.answers = { 'papers.read': { ...answer, needs: [{ ...need, files: [1], outside: null }] } };
  expect((await readRequest(bank))?.needs[0].files).toEqual([]);
  deliverEmail({
    from: { name: 'Spheron via Docusign', email: 'dse@docusign.net' },
    subject: 'Completed: Spheron reserved cluster',
    text: 'All parties have completed the envelope.',
    attachments: [
      { id: 'att', name: 'Spheron cluster.pdf', mime: 'application/pdf', sizeBytes: 9, url: 'data:,x' }
    ],
    at: clock.now() + 1000
  });
  expect((await readRequest(bank))?.needs[0].files[0].path).toContain('Spheron cluster.pdf');
});

it('has the bank write another letter when they want a newer one', async () => {
  const first = await orderPaper(
    'co',
    { kind: 'bank_letter', title: 'Bank letter', issuer: 'Chase', brief: '', costCents: 0, waits: 0 },
    null
  );
  expect(first.ok).toBe(true);
  clock.advance(DAY);
  claude.answers['papers.read'] = {
    asks: true,
    who: 'Spheron',
    needs: [
      {
        text: 'New bank letter for 1,536 GPUs',
        // Called by its title, and sent for at the bank: still the letter that is printed at once.
        papers: ['Bank letter and proof of funds, newer'],
        files: [],
        write: null,
        outside: { title: 'Bank letter', issuer: 'Chase' },
        fact: null,
        lacks: 'bank',
        question: null
      }
    ],
    warning: null,
    sign: null,
    reply: 'Here it is. Alex Rivera'
  };
  const asked = (await readRequest({
    id: 'newer',
    app: 'gmail',
    path: '/thread/newer',
    from: { name: 'Spheron', address: 'sales@spheron.network' },
    text: 'We need a new bank letter covering deposit and first month, about $8.43M.'
  } as Message))!;
  expect(piecesOf(asked, asked.needs[0])[0].state).toBe('order');
});
