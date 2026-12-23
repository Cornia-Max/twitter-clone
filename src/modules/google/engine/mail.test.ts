import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { runDueTasks, schedule } from '@/kernel/scheduler';
import { accountsState, createAccount, currentAccount } from '@/world/accounts';
import { actors, rememberActor } from '@/world/actors';
import { deliverEmail, handleMailTo, mail, notifications, sendEmail } from '@/world/comms';
import { agreements, offerAgreement, signAgreement } from '@/world/agreements';
import { openDesk } from '@/world/desks';
import { paid, rememberPlace, startPay } from '@/world/pay';
import { archive, mute, snooze, startActions, trash } from './actions';
import { bounceMail } from './bounce';
import { cancelSend, clearEmptyDrafts, createDraft, getMail, saveDraft, send, startSending } from './compose';
import { officeHours, startCorrespondence } from './correspondence';
import { splitText } from './quote';
import { readers } from './readers';
import { startReceiving } from './receive';
import { gmail, setPrefs } from './state';
import { threadOf, threadsIn } from './threads';
import { strangerAt, whoIsAt } from './who';
import type { Desk } from '@/world/desks';
import type { Services } from '@/kernel/services';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Unsubscribe } from '@/contracts/common';

const { json, domain } = vi.hoisted(() => ({ json: vi.fn(), domain: vi.fn() }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({
  mirror: { domain, webSearch: async () => [], wikiSummary: async () => null, raw: async () => null }
}));

const answer = (text: string | null, delayMinutes = 30) => ({
  decision: text ? 'reply' : 'ignore',
  delayMinutes,
  messages: text ? [text] : [],
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  conduct: 'fine',
  actions: []
});
/** What Claude finds out about a mailbox before its first mail is read there. */
const reader = (over: object = {}): object => ({
  kind: 'office',
  name: 'Example Org',
  from: 'Example Org',
  about: 'A small foundation.',
  size: 'a few people',
  timeZone: 'America/New_York',
  place: 'Portland, United States',
  job: null,
  buys: null,
  who: 'One assistant.',
  wants: 'Quiet days.',
  terms: null,
  prices: [],
  voice: 'dry',
  ...over
});
/** Answers as Claude would: readers when asked who reads, `words` when somebody writes back. */
const claude = (words: object, who: object = reader()): void =>
  void json.mockImplementation(({ task }: { task: string }) =>
    Promise.resolve(task === 'mail.reader' ? who : words)
  );
const settle = async (ms: number): Promise<void> => {
  clock.advance(ms);
  while (runDueTasks(clock.now())) for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};
const byDaemon = (): Email[] => mail.get().items.filter(({ from }) => from.email.startsWith('mailer-daemon'));
const inbox = () => threadsIn({ kind: 'inbox' }, { id: me.id, addresses: ['alex@gmail.com'] });

let me: SimAccount;
let stops: Unsubscribe[];
beforeEach(async () => {
  [mail, actors, agreements, accountsState, gmail, notifications, readers].forEach((slice) => slice.reset());
  json.mockReset();
  claude(answer(null));
  domain.mockReset().mockResolvedValue({ name: 'x', registered: true });
  me = await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  stops = [...startActions(), ...startSending(), ...startCorrespondence(), startReceiving()];
});
afterEach(() => stops.forEach((stop) => stop()));

const write = (to: string, subject = 'Hello', text = 'Hi there'): Email =>
  sendEmail({ to: [{ name: '', email: to }], subject, text })!;

describe('delivery', () => {
  it('bounces what cannot exist, into the same conversation', async () => {
    domain.mockResolvedValue({ name: 'x', registered: false });
    const sent = write('info@no-such-place-at-all.com');
    await settle(5 * SECOND);
    const [bounce] = byDaemon();
    expect(bounce).toMatchObject({
      threadId: sent.threadId,
      folder: 'inbox',
      subject: 'Delivery Status Notification (Failure)'
    });
    expect(bounce.text).toContain('NXDOMAIN');
    expect(json).not.toHaveBeenCalled();
  });

  it('bounces mashed private addresses without asking anyone', async () => {
    write('sdkfjhgwkjr@gmail.com');
    await settle(5 * SECOND);
    expect(byDaemon()[0].text).toContain('550 5.1.1');
    expect(domain).not.toHaveBeenCalled();
  });

  it('keeps trying while the network is unreachable, then gives up', async () => {
    domain.mockResolvedValue(null);
    write('hello@somewhere.org');
    await settle(5 * SECOND);
    expect(byDaemon()).toHaveLength(0);
    for (let i = 0; i < 5; i++) await settle(5 * 60 * MINUTE);
    expect(byDaemon()).toHaveLength(1);
  });

  it('hands claimed mailboxes to the module that owns them', async () => {
    const handler = vi.fn();
    const release = handleMailTo('support@example.com', handler);
    write('support@example.com');
    await settle(MINUTE);
    expect(handler).toHaveBeenCalledOnce();
    expect(byDaemon()).toHaveLength(0);
    release();
  });

  it('shows mail to yourself once, in the inbox and in Sent', async () => {
    write('alex+notes@gmail.com');
    await settle(5 * SECOND);
    expect(mail.get().items).toHaveLength(1);
    expect(inbox()).toHaveLength(1);
    expect(threadsIn({ kind: 'sent' }, { id: me.id, addresses: ['alex@gmail.com'] })).toHaveLength(1);
  });

  it('escapes what it quotes', () => {
    const { html } = bounceMail('<b>@x.com', 'no_user', write('a@example.com'));
    expect(html).not.toContain('<b>@x.com');
  });
});

describe('answers', () => {
  it('arrive later, in the thread, quoting the original', async () => {
    claude(answer('Thanks, noted.\n\nThe team'), reader({ from: 'Example Org Office' }));
    const sent = write('hello@example.org', 'Partnership', 'Shall we talk?');
    await settle(MINUTE);
    expect(threadOf(sent.threadId, mail.get().items)?.messages).toHaveLength(1);
    await settle(MINUTE);
    await settle(4 * DAY);
    const reply = threadOf(sent.threadId, mail.get().items)!.messages.at(-1)!;
    expect(reply).toMatchObject({
      from: { name: 'Example Org Office', email: 'hello@example.org' },
      subject: 'Re: Partnership',
      provenance: 'simulated',
      folder: 'inbox'
    });
    expect(actors.get().byId['org:example.org']).toMatchObject({ name: 'Example Org', reach: 1500 });
    expect(splitText(reply.text)).toMatchObject({ body: 'Thanks, noted.\n\nThe team' });
    expect(splitText(reply.text).quote).toContain('> Shall we talk?');
  });

  it('keep what the first one promised when a second mail gets one answer for both', async () => {
    const credit = vi.fn(() => 'Credit added.');
    const raise = vi.fn(() => 'Limit raised.');
    stops.push(
      openDesk({
        id: 'testcloud.support',
        org: 'TestCloud',
        addresses: ['help@testcloud.com'],
        role: 'support',
        abilities: () => [
          { id: 'credit', what: 'add credit', run: credit },
          { id: 'raise_limit', what: 'raise the limit', run: raise }
        ]
      })
    );
    const promise = (text: string, amounts: Record<string, number>): object => ({
      ...answer(text, 2 * 24 * 60),
      actions: Object.entries(amounts).map(([id, amount]) => ({ id, amount, text: null }))
    });
    json
      .mockResolvedValueOnce(promise('A credit, and a limit of $200.', { credit: 50, raise_limit: 200 }))
      .mockResolvedValueOnce(promise('We made it $500.', { raise_limit: 500 }));

    const { threadId, to } = write('help@testcloud.com', 'Limit', 'Can you raise it?');
    await settle(2 * MINUTE);
    await settle(2 * MINUTE);
    sendEmail({ to, subject: 'Re: Limit', text: 'Could it be $500?', threadId });
    await settle(2 * MINUTE);
    await settle(2 * MINUTE);
    expect(json).toHaveBeenCalledTimes(2);
    expect(raise).not.toHaveBeenCalled();

    for (let day = 0; day < 7; day++) await settle(DAY);
    const texts = mail.get().items.map(({ text }) => splitText(text).body);
    expect(texts).toContain('We made it $500.');
    expect(texts).not.toContain('A credit, and a limit of $200.');
    expect(raise.mock.calls).toEqual([[{ amount: 500 }]]);
    expect(credit.mock.calls).toEqual([[{ amount: 50 }]]);
  });

  it('judge a crowd of strangers with a single call', async () => {
    json.mockResolvedValue({ answers: [] });
    const to = ['maria.lopez', 'tom.becker', 'aisha.bello', 'hana.sato', 'omar.haddad', 'lena.vogel'].map(
      (n) => ({ name: '', email: `${n}@outlook.com` })
    );
    sendEmail({ to, subject: 'Buy my thing', text: 'Now' });
    await settle(MINUTE);
    await settle(MINUTE);
    expect(json).toHaveBeenCalledOnce();
  });

  it('come from whoever is behind the domain, and from nobody at a parked one or for a private person', async () => {
    claude(answer('Hi'), reader({ kind: 'nobody' }));
    write('info@parked-somewhere.com');
    await settle(MINUTE);
    await settle(MINUTE);
    expect(byDaemon()).toHaveLength(1);
    claude(answer('Hi'), reader({ kind: 'private person' }));
    write('hello@jane-doe-writes.com');
    await settle(MINUTE);
    await settle(DAY);
    expect(mail.get().items.filter(({ provenance }) => provenance === 'simulated')).toHaveLength(0);
  });

  it('reach a company that exists only here, but not somebody who does not work there', async () => {
    rememberActor({
      ...strangerAt('x@y.example'),
      id: 'org:mangolabs.dev',
      kind: 'org',
      name: 'Mango Labs',
      handles: { email: 'hello@mangolabs.dev' }
    });
    expect(await whoIsAt('support@mangolabs.dev')).toMatchObject({
      kind: 'actor',
      actor: { name: 'Mango Labs' }
    });
    expect(await whoIsAt('peter.pan@mangolabs.dev')).toEqual({ kind: 'bounce', reason: 'no_user' });
    expect(domain).not.toHaveBeenCalled();
  });

  it('come from the colleague who was written to, not from the help desk of the company', async () => {
    const colleague = { ...strangerAt('priya@bigco.example'), id: 'hq:priya', name: 'Priya Raman' };
    rememberActor(colleague);
    provide('hq', {
      firms: () => [{ id: 'org:bigco.example', name: 'Big Co' }],
      staff: () => [{ actorId: 'hq:priya' }]
    } as unknown as Services['hq']);
    const close = openDesk({
      org: 'Big Co',
      addresses: ['bigco.example'],
      knowledge: () => '',
      actions: () => []
    } as unknown as Desk);
    expect(await whoIsAt('priya@bigco.example')).toMatchObject({ kind: 'actor', actor: { id: 'hq:priya' } });
    expect(await whoIsAt('support@bigco.example')).toMatchObject({ kind: 'desk' });
    expect(await whoIsAt('somebody@bigco.example')).toMatchObject({ kind: 'desk' });
    close();
    provide('hq', undefined as never);
  });

  it('go on from the latest mail when money that was talked about arrives', async () => {
    rememberActor(strangerAt('ivana.horvat@outlook.com'));
    claude(
      answer('Half up front.', 5),
      reader({ kind: 'private person', name: 'Ivana Horvat', from: 'Ivana Horvat' })
    );
    const first = write('ivana.horvat@outlook.com', 'Website', 'How much?');
    for (let i = 0; i < 4; i++) await settle(DAY);
    sendEmail({
      to: first.to,
      subject: 'Re: Website',
      text: 'Deal.',
      threadId: first.threadId
    });
    for (let i = 0; i < 4; i++) await settle(DAY);
    const { actorId } = mail
      .get()
      .items.find((m) => m.threadId === first.threadId && m.provenance !== 'player')!;
    json.mockClear();
    stops.push(...startPay());
    rememberPlace(actorId!, 'email', first.threadId);
    paid({ id: 'wire1', actorId: actorId!, cents: 130_000, way: 'bank', at: clock.now() });
    for (let i = 0; i < 3; i++) await settle(DAY);
    expect(splitText(mail.get().items.find((m) => m.threadId === first.threadId)!.text).quote).toContain(
      '> Deal.'
    );
    expect(json.mock.calls[0][0].prompt).toContain('$1,300.00');
  });

  it('hear of a contract that comes back signed, and that nobody said where the money goes', async () => {
    rememberActor(strangerAt('ivana.horvat@outlook.com'));
    claude(
      answer('Contract follows.', 5),
      reader({ kind: 'private person', name: 'Ivana Horvat', from: 'Ivana Horvat' })
    );
    const { threadId } = write('ivana.horvat@outlook.com', 'Website', 'Send the contract.');
    for (let i = 0; i < 3; i++) await settle(DAY);
    const { actorId } = mail.get().items.find((m) => m.threadId === threadId && m.provenance !== 'player')!;
    const { id } = offerAgreement({
      kind: 'service',
      title: 'Website build',
      counterpartyId: actorId!,
      counterpartyName: 'Ivana Horvat',
      text: '# Website build',
      owner: 'deals',
      obligations: [{ by: 'player', text: 'Pay 600 EUR on signature' }]
    });
    json.mockClear();
    signAgreement(id, 'Alex Rivera');
    for (let i = 0; i < 2; i++) await settle(DAY);
    const asked = json.mock.calls.map(([{ prompt }]) => prompt as string).join();
    expect(asked).toContain('has just signed "Website build"');
    expect(asked).toContain('Nobody has told them yet where that money has to go');
  });

  it('know what has really arrived, whatever a mail claims', async () => {
    claude(answer(null));
    write('press@example.org', 'NDA', 'The NDA is signed and the sample is attached.');
    for (let i = 0; i < 3; i++) await settle(DAY);
    const asked = json.mock.calls.map(([{ prompt }]) => prompt as string).join();
    expect(asked).toContain('no file, no link');
    expect(asked).toContain('nothing, neither side has sent a paper to sign');
  });

  it('belong to one person per mailbox, however the player spells its address', () => {
    const stranger = strangerAt('Maria.Lopez@gmail.com');
    expect(stranger.handles.email).toBe('maria.lopez@gmail.com');
    expect(strangerAt('marialopez@gmail.com').id).toBe(stranger.id);
  });

  it('keep offices to their hours and people to their sleep', () => {
    const saturday = Date.UTC(2026, 11, 19, 14);
    const monday = new Date(officeHours(saturday, 'x', 'Asia/Shanghai'));
    expect(monday.toLocaleString('en-US', { timeZone: 'Asia/Shanghai', weekday: 'short' })).toBe('Mon');
    // Christmas 2026 is a Friday.
    const christmas = Date.UTC(2026, 11, 25, 12);
    expect(new Date(officeHours(christmas, 'x', 'UTC')).getUTCDate()).toBe(28);
    expect(officeHours(christmas, 'x', 'UTC', 'person')).toBe(christmas);
    const woken = officeHours(Date.UTC(2026, 11, 19, 3), 'x', 'UTC', 'person');
    expect(new Date(woken).getUTCHours()).toBeGreaterThanOrEqual(7);
    expect(new Date(woken).getUTCDate()).toBe(19);
  });

  it('cost an account its right to send after a hundred cold mails', () => {
    for (let i = 0; i < 101; i++) write(`person${i}@example.net`);
    expect(currentAccount('google')?.restriction).toMatchObject({ kind: 'limited' });
  });
});

describe('writing', () => {
  it('waits for the undo window and can be taken back', async () => {
    const draft = createDraft({ to: [{ name: '', email: 'ann@example.com' }], subject: 'Hi', text: 'One' })!;
    expect(send(draft.id)).toMatchObject({ ok: true });
    expect(cancelSend(draft.id)).toBe(true);
    await settle(MINUTE);
    expect(getMail(draft.id)?.folder).toBe('drafts');
    send(draft.id);
    await settle(10 * SECOND);
    expect(getMail(draft.id)).toMatchObject({ folder: 'sent' });
    expect(getMail(draft.id)?.sendAt).toBeUndefined();
  });

  it('refuses to send to nobody or to nonsense', () => {
    const draft = createDraft({})!;
    expect(send(draft.id)).toMatchObject({ ok: false, error: 'Please specify at least one recipient.' });
    saveDraft(draft.id, { cc: [{ name: '', email: 'nobody' }] });
    expect(send(draft.id)).toMatchObject({
      ok: false,
      error: expect.stringContaining('"Cc" field was not recognized')
    });
  });

  it('stays in the conversation unless the subject changes', async () => {
    const original = deliverEmail({
      from: { name: 'Ann', email: 'ann@example.com' },
      subject: 'Plans',
      text: 'When?'
    })!;
    const reply = createDraft({ answers: { mailId: original.id, kind: 'reply' }, text: 'Monday' })!;
    expect(reply).toMatchObject({
      subject: 'Re: Plans',
      threadId: original.threadId,
      to: [{ email: 'ann@example.com' }]
    });
    send(reply.id);
    await settle(10 * SECOND);
    expect(getMail(reply.id)?.threadId).toBe(original.threadId);
    expect(getMail(reply.id)?.text).toContain('> When?');

    const other = createDraft({ answers: { mailId: original.id, kind: 'reply' }, text: 'New topic' })!;
    saveDraft(other.id, { subject: 'Something else' });
    send(other.id);
    await settle(10 * SECOND);
    expect(getMail(other.id)?.threadId).not.toBe(original.threadId);
  });
});

describe('keeping order', () => {
  const arrive = (subject = 'News'): Email =>
    deliverEmail({ from: { name: 'Ann', email: 'ann@example.com' }, subject, text: 'x' })!;

  it('takes back exactly what an action changed', () => {
    const { threadId } = arrive();
    const undo = archive([threadId]);
    expect(inbox()).toHaveLength(0);
    undo();
    expect(inbox()).toHaveLength(1);
    trash([threadId])();
    expect(getMail(threadId)?.folder).toBe('inbox');
  });

  it('brings snoozed mail back on top, unread', async () => {
    const { threadId } = arrive('Later');
    arrive('Newer');
    snooze([threadId], clock.now() + 60 * MINUTE);
    expect(inbox().map(({ subject }) => subject)).toEqual(['Newer']);
    await settle(61 * MINUTE);
    expect(inbox().map(({ subject, unread }) => [subject, unread])).toEqual([
      ['Later', true],
      ['Newer', true]
    ]);
  });

  it('keeps muted conversations and blocked people out of the inbox', async () => {
    const first = arrive();
    mute([first.threadId], true);
    deliverEmail({ from: first.from, subject: 'Re: News', text: 'y', threadId: first.threadId });
    await Promise.resolve();
    expect(inbox()).toHaveLength(0);
    expect(notifications.get().items.filter(({ path }) => path === `/thread/${first.threadId}`)).toHaveLength(
      0
    );
    setPrefs(me.id, { blocked: ['ann@example.com'] });
    expect(getMail(arrive().id)?.folder).toBe('spam');
  });

  it('shows a deleted conversation with the answer begun to it, and forgets answers without a word', () => {
    const item = arrive();
    trash([item.threadId]);
    const draft = createDraft({ answers: { mailId: item.id, kind: 'reply' } })!;
    const shown = threadOf(item.threadId, mail.get().items)!;
    expect(shown.messages.map(({ id }) => id)).toEqual([item.id]);
    expect(shown.drafts).toHaveLength(1);
    clearEmptyDrafts(me.id);
    expect(getMail(draft.id)).toBeUndefined();
  });

  it('applies filters to new mail', () => {
    setPrefs(me.id, {
      filters: [{ id: 'f', query: 'from:ann subject:receipt', label: 'Receipts', skipInbox: true }]
    });
    expect(getMail(arrive('Your receipt').id)).toMatchObject({ folder: 'archive', labels: ['Receipts'] });
    expect(getMail(arrive('Lunch').id)).toMatchObject({ folder: 'inbox', labels: [] });
  });
});

it('a word about something that happened reaches the player, also when the last mail was their own', async () => {
  const bill = deliverEmail({
    from: { name: 'Acme Sales', email: 'sales@acme.test' },
    subject: 'Deposit invoice A-001',
    text: 'Amount due: $500',
    provenance: 'simulated'
  })!;
  schedule(
    'gmail.reply',
    {
      threadId: bill.threadId,
      inReplyTo: bill.id,
      from: { name: 'Acme Sales', email: 'sales@acme.test' },
      text: 'The deposit is in, the order stands.',
      actions: []
    },
    { in: MINUTE }
  );
  await settle(2 * MINUTE);
  const [last] = mail.get().items.filter(({ threadId }) => threadId === bill.threadId);
  expect(last.text).toBe('The deposit is in, the order stands.');
  expect(last.to[0].email).toBe('alex@gmail.com');
});
