import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { accountsState, createAccount, currentAccount, switchAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { deliverEmail, mail, playerEmail } from '@/world/comms';
import { setHolding, holdings } from '@/world/holdings';
import {
  companyAddress,
  mailboxIdOf,
  openDoor,
  roleAt,
  roleIn,
  roleInMail,
  roleTowards
} from '@/world/inname';
import { journal } from '@/world/journal';
import { player } from '@/world/player';
import { seats } from '@/world/seats';
import { send, createDraft, saveDraft } from '../compose';
import { startReceiving } from '../receive';
import { gmail } from '../state';
import { closedAt, enterMailbox, mailboxOf, startCompanyMail } from './index';
import { sentAt } from './fill';
import { largestSum } from './spoken';
import { boxes } from './state';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { HqService } from '@/contracts/hq';

const claude = vi.hoisted(() => ({ asked: [] as { task: string; prompt: string }[] }));
vi.mock('@/brain', async (real) => ({
  ...(await real<object>()),
  brainAvailable: () => true,
  brain: {
    json: async (question: { task: string; prompt: string }) => {
      claude.asked.push(question);
      const mails = [
        {
          from: {
            name: 'Dana Oakes',
            job: 'Sales',
            staff: null,
            organisation: 'Northbeam',
            real: false,
            domain: 'northbeam.example.com'
          },
          to: 'partnerships',
          subject: 'Rack space',
          text: 'We would like to know until Friday whether you take the racks.',
          hoursAgo: 5,
          read: false,
          papers: false
        }
      ];
      return question.task === 'mail.company'
        ? {
            assistant: null,
            handover: { subject: '', text: '' },
            desk: [...mails, ...mails, ...mails, ...mails],
            outside: {}
          }
        : { mails };
    }
  }
}));

const ORG = 'org:reallab';
let stops: Unsubscribe[] = [];

const lead = (id = ORG, domain = 'reallab.com', name = 'Real Lab'): void => {
  rememberActor({
    id,
    kind: 'org',
    name,
    real: true,
    simulatable: true,
    handles: {},
    website: `https://${domain}`,
    reach: 0
  } as unknown as Actor);
  setHolding({
    companyId: id,
    name,
    domain,
    share: 0,
    costCents: 0,
    since: clock.now(),
    control: true,
    seat: { title: 'Chief Executive Officer', since: clock.now() }
  });
};
const lose = (id = ORG): void => {
  const holding = { ...holdings.get().items[id], control: false };
  holdings.set((s) => void delete s.items[id]);
  bus.emit('holding.changed', { holding, event: 'sold' } as never);
};
const later = async (ms: number): Promise<void> => {
  clock.advance(ms);
  runDueTasks(clock.now());
  // Tasks go on for a few turns after they began.
  await new Promise((done) => setTimeout(done, 30));
};

beforeEach(async () => {
  claude.asked = [];
  for (const slice of [mail, accountsState, gmail, holdings, seats, boxes, player, journal]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      name: 'Alex Rivera',
      home: {
        city: 'Kingston',
        region: '',
        country: 'Jamaica',
        countryCode: 'JM',
        timezone: 'America/Jamaica',
        lat: 18,
        lon: -76
      }
    } as never;
  });
  await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  provide('hq', {
    inside: () => ({ ready: true }),
    staff: () => [],
    cash: () => 40_000_000_000,
    facts: () => '',
    enlist: () => [null]
  } as unknown as HqService);
  stops = [startReceiving(), ...startCompanyMail()];
});
afterEach(() => stops.forEach((stop) => stop()));

it('opens a mailbox with the chair and leaves the private address what it was', async () => {
  const before = currentAccount('google')!.id;
  lead();
  expect(mailboxOf(ORG)?.email).toBe('alex.rivera@reallab.com');
  expect(currentAccount('google')?.id).toBe(before);
  expect(playerEmail()?.email).toBe('alex@gmail.com');
  expect(enterMailbox(ORG)).toBe(true);
  expect(currentAccount('google')?.id).toBe(mailboxIdOf(ORG));
  // Whoever writes to the player privately still does so while the company mailbox is open.
  expect(playerEmail()?.email).toBe('alex@gmail.com');
  const letter = deliverEmail({
    from: { name: 'Mum', email: 'mum@gmail.com' },
    subject: 'Sunday',
    text: 'Lunch?'
  })!;
  expect(letter.to[0].email).toBe('alex@gmail.com');
  expect(roleInMail(letter)).toBeNull();
});

it('says once with a first password where it is, and fills it once', async () => {
  lead();
  await later(10 * SECOND);
  await later(30 * SECOND);
  const its = mail.get().items.filter(({ subject }) => /Your new Real Lab mailbox/.test(subject));
  expect(its).toHaveLength(1);
  expect(its[0].to[0].email).toBe('alex@gmail.com');
  expect(its[0].text).toMatch(/First password: \w+-\w+-\d{4}/);
  await later(8 * MINUTE);
  await later(DAY);
  expect(claude.asked.filter(({ task }) => task === 'mail.company')).toHaveLength(1);
  const item = mail.get().items.find(({ subject }) => subject === 'Rack space')!;
  expect(item.accountId).toBe(mailboxIdOf(ORG));
  expect(item.to[0].email).toBe('partnerships@reallab.com');
  expect(roleInMail(item)?.name).toBe('Real Lab');
  expect(roleTowards(item.actorId!)?.companyId).toBe(ORG);
});

it('writes in the name of the company, from its groups too', () => {
  lead();
  enterMailbox(ORG);
  const account = mailboxOf(ORG)!;
  const draft = createDraft(
    {
      to: [{ name: 'Dana', email: 'dana@northbeam.example.com' }],
      subject: 'Racks',
      text: 'We agree to $900 million.'
    } as never,
    account
  )!;
  saveDraft(draft.id, { from: { name: '', email: 'press@reallab.com' } } as never);
  expect(send(draft.id).ok).toBe(true);
  const sent = mail.get().items.find(({ id }) => id === draft.id)!;
  expect(sent.from.email.endsWith('@reallab.com')).toBe(true);
  expect(roleAt('press@reallab.com')?.companyId).toBe(ORG);
});

it('takes everything back the minute the chair is lost', () => {
  lead();
  enterMailbox(ORG);
  deliverEmail({
    to: companyAddress(ORG)!,
    from: { name: 'Board', email: 'board@reallab.com' },
    subject: 'Vote',
    text: 'Tomorrow.'
  });
  expect(mail.get().items.some(({ subject }) => subject === 'Vote')).toBe(true);
  lose();
  expect(mailboxOf(ORG)).toBeUndefined();
  expect(mail.get().items.some(({ subject }) => subject === 'Vote')).toBe(false);
  expect(currentAccount('google')?.email).toBe('alex@gmail.com');
  expect(closedAt('alex.rivera@reallab.com')?.organisation).toBe('Real Lab');
  expect(roleIn(ORG)).toBeNull();
  expect(enterMailbox(ORG)).toBe(false);
});

it('keeps several companies apart', () => {
  lead();
  lead('org:other', 'other.org', 'Other');
  expect(companyAddress(ORG)?.email).toBe('alex.rivera@reallab.com');
  expect(companyAddress('org:other')?.email).toBe('alex.rivera@other.org');
  switchAccount(mailboxIdOf('org:other'));
  expect(roleIn('org:other')?.name).toBe('Other');
});

it('gives an old world its mailbox by itself', () => {
  stops.forEach((stop) => stop());
  lead();
  expect(mailboxOf(ORG)).toBeUndefined();
  stops = startCompanyMail();
  expect(mailboxOf(ORG)?.email).toBe('alex.rivera@reallab.com');
});

it('lets strangers write only to a mailbox somebody looks into', () => {
  lead();
  expect(openDoor()).toBeNull();
  enterMailbox(ORG);
  expect(openDoor()?.companyId).toBe(ORG);
});

it('lets nobody write about the new head before there was one', () => {
  const now = Date.UTC(2026, 11, 20);
  const since = now - 60 * MINUTE;
  const at = (text: string, hoursAgo: number): number =>
    sentAt({ subject: 'Hello', text, hoursAgo }, now, since, true);
  expect(at('Your invoice 4411 is open.', 30)).toBe(now - 30 * 60 * MINUTE);
  expect(at('Congratulations on your appointment.', 30)).toBeGreaterThan(since);
  expect(at('Dear Alex Rivera, about the racks', 30)).toBeGreaterThan(since);
  expect(at('Congratulations on your appointment.', 40)).toBeLessThan(
    at('Congratulations on your appointment.', 3)
  );
});

it('finds the largest sum somebody named', () => {
  expect(largestSum('We pay $1.2 billion over 3 years, 350,000 dollars now')).toBe(120_000_000_000);
  expect(largestSum('In 2026 we meet 14 people')).toBe(0);
  expect(largestSum('$40m then')).toBe(4_000_000_000);
});
