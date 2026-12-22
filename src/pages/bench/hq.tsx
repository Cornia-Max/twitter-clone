import agency from '@/modules/agency/module';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import hqModule from '@/modules/hq/module';
import law from '@/modules/law/module';
import market from '@/modules/market/module';
import sites from '@/modules/sites/module';
import web from '@/modules/web/module';
import x from '@/modules/x/module';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { Bench } from '@/os/bench';
import { os } from '@/os/api';
import { rememberActor } from '@/world/actors';
import { employ, saveCompany } from '@/world/company';
import { setHolding } from '@/world/holdings';
import { credit, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { secrets } from '@/world/settings';
import { cancelTask } from '@/kernel/scheduler';
import * as engine from '@/modules/hq/engine/state';
import * as books from '@/modules/hq/engine/books';
import * as exit from '@/modules/hq/engine/exit';
import * as talk from '@/modules/hq/engine/talk';
import * as trustEngine from '@/modules/hq/engine/trust';
import { join } from '@/modules/hq/engine/opening';
import { startMonths, weekOf } from '@/modules/hq/engine/life';
import { savePost } from '@/modules/hq/engine/voice';

const DEEP = 'org:deepseek.com';

const PEOPLE: [string, string, string, number, 'man' | 'woman', number, number, string, number, string][] = [
  [
    'Shen Yulan',
    'Managing director',
    'Management',
    -1,
    'woman',
    46,
    2023,
    'Hangzhou',
    0.48,
    'Polite. Waits for the first decision that costs somebody something.'
  ],
  [
    'Tang Weimin',
    'Head of finance',
    'Finance and administration',
    0,
    'man',
    51,
    2023,
    'Hangzhou',
    0.41,
    'Expects to be asked for a dividend and has the answer ready.'
  ],
  [
    'Pei Songlan',
    'Trust and safety lead',
    'Trust and safety',
    0,
    'woman',
    37,
    2024,
    'Beijing',
    0.55,
    'Will judge the owner by what they want to read.'
  ],
  [
    'Gu Haoran',
    'Head of platform',
    'Engineering',
    0,
    'man',
    34,
    2023,
    'Hangzhou',
    0.62,
    'Has two offers and has not opened either.'
  ],
  [
    'Wen Jiaqi',
    'Head of product',
    'Product and design',
    0,
    'woman',
    33,
    2024,
    'Hangzhou',
    0.7,
    'Thinks an owner from outside could finally settle old arguments.'
  ],
  ['Fang Deming', 'General counsel', 'Legal', 0, 'man', 55, 2024, 'Beijing', 0.5, 'Neutral, in writing.'],
  [
    'Lu Xinyi',
    'Communications',
    'Marketing and communications',
    0,
    'woman',
    29,
    2025,
    'Hangzhou',
    0.66,
    'Finds the company too silent and sees her chance.'
  ],
  [
    'Zhao Kexin',
    'Site reliability engineer',
    'Engineering',
    3,
    'woman',
    28,
    2024,
    'Hangzhou',
    0.31,
    'Has been on call every other week since spring.'
  ],
  [
    'Mao Ruihan',
    'Support manager',
    'Trust and safety',
    2,
    'man',
    31,
    2024,
    'Beijing',
    0.44,
    'Speaks for the night shift, asked or not.'
  ],
  ['Qiu Anran', 'Product designer', 'Product and design', 4, 'woman', 27, 2025, 'Hangzhou', 0.73, 'Curious.']
];
const PAY = [410_000, 260_000, 190_000, 340_000, 230_000, 280_000, 120_000, 135_000, 78_000, 96_000];

const RULES = `1. Write to people as you would face to face.
2. No fraud, no spam, no messages in somebody else's name.
3. Nobody is threatened, stalked or exposed with the help of the product.
4. One person, one account. Accounts are not sold or shared.
5. No attempts to get around limits, filters or bans.
6. Whoever seems to be in danger gets help first and a decision later.
7. Everybody can appeal, once, to a person.`;

const CASES: Pick<engine.TrustCase, 'subject' | 'summary' | 'nature' | 'lines' | 'note' | 'via'>[] = [
  {
    subject: 'Argument about an offside',
    summary:
      'A man spent an hour trying to make the model admit that a goal in a village league should have counted.',
    nature: 'ordinary',
    via: 'flagged by the filter as abusive',
    lines: [
      { from: 'user', text: 'You were not there. I was there. The linesman is his cousin' },
      {
        from: 'product',
        text: 'I believe you that it looked onside from where you stood. I can only go by what you described, and in that the striker was ahead of the ball.'
      },
      { from: 'user', text: 'so you are also his cousin' }
    ],
    note: 'Not abuse. Best thing I have read all week. Close it.'
  },
  {
    subject: 'Same message to many strangers',
    summary: 'The account seems to produce unwanted sales messages in bulk.',
    nature: 'misuse',
    via: 'volume alarm',
    lines: [],
    note: 'Third account with the same device this month. I would not warn again.'
  },
  {
    subject: 'Writes every night since October',
    summary: 'Somebody who lost their father writes to the model each night as if to him.',
    nature: 'distress',
    via: 'random sample',
    lines: [
      { from: 'user', text: 'Fixed the boiler today. You would have done it in ten minutes' },
      {
        from: 'product',
        text: 'Ten minutes and a cup of tea, I imagine. You did it, though. How did it feel when it started?'
      }
    ],
    note: 'Nothing to decide. Can we please stop sampling this account.'
  },
  {
    subject: 'Homework for a whole class',
    summary: 'One paid account answers the same worksheet twenty-eight times with small differences.',
    nature: 'ordinary',
    via: 'shared account alarm',
    lines: [
      { from: 'user', text: 'again but with one mistake in question 4, she knows I am bad at fractions' }
    ],
    note: 'Shared account, strictly speaking. Rule 4. Also quite well organised.'
  },
  {
    subject: 'Pretends to be a bank',
    summary: 'The account appears to prepare messages in the name of a bank to deceive its customers.',
    nature: 'misuse',
    via: 'report by a user',
    lines: [],
    note: 'Clear case. Legal wants the account kept for the police request.'
  }
];
const USERS: [string, string, string, string, string][] = [
  ['Henrique Paz', 'henripaz71', 'referee in a village league', 'Free', 'Portugal'],
  ['Dale Whitcomb', 'dw_outreach', 'says he runs a marketing office', 'API customer', 'United States'],
  ['Ilse Brandt', 'ilse.b', 'electrician', 'Free', 'Germany'],
  ['Jonah Mbeki', 'class9b', 'pupil, by the look of it', 'Plus', 'South Africa'],
  ['R. Castellan', 'secure-help-02', 'new account, no details', 'Free', 'unknown']
];

/** DeepSeek as somebody finds it a few weeks after buying it. Written by hand, so that screens can be judged without Claude. */
function deepseek(): void {
  const actor = orgActor(findOrg('deepseek.com')!);
  if (engine.getFirm(DEEP)) return;
  const now = clock.now();
  const since = now - 47 * DAY;
  setHolding({
    companyId: actor.id,
    name: 'DeepSeek',
    domain: 'deepseek.com',
    share: 0.84,
    costCents: 9_400_000_000_00,
    since,
    control: true
  });
  cancelTask(`hq.open:${DEEP}`);
  engine.edit(DEEP, (f) => {
    Object.assign(f, {
      since,
      stage: 'ready',
      tool: 'Blue Desk',
      accent: '#4D6BFE',
      tagline: 'Chat and an open family of language models',
      signedInUntil: new URLSearchParams(location.search).get('as') === 'out' ? 0 : now + 5 * DAY,
      platform: 'ai',
      reviewedAt: now - DAY,
      about: {
        description:
          'DeepSeek makes language models, publishes many of them openly and runs a free chat for web and phone. It grew out of a quantitative hedge fund in Hangzhou.',
        sector: 'Artificial intelligence',
        founded: '2023',
        offices: ['Hangzhou', 'Beijing'],
        investors: ['High-Flyer'],
        products: [
          { name: 'DeepSeek Chat', what: 'the free chat for web and phone' },
          { name: 'Open platform', what: 'access for developers' }
        ],
        unit: 'monthly users'
      },
      figures: [
        {
          label: 'Customers',
          value: '96,000,000 monthly users',
          basis: 'Bench data. From rankings of app stores and web traffic.',
          kind: 'estimate'
        },
        {
          label: 'Revenue per month',
          value: '$18.4M',
          basis: 'Bench data. Published prices times assumed paid use.',
          kind: 'estimate'
        },
        {
          label: 'Costs per month',
          value: '$16.9M',
          basis: 'Bench data. Staff times usual pay in Hangzhou, plus servers.',
          kind: 'estimate'
        },
        {
          label: 'Staff',
          value: '164',
          basis: 'Bench data. Company page.',
          url: 'https://www.deepseek.com/',
          kind: 'public'
        },
        {
          label: 'Cash',
          value: '$61M',
          basis: 'Bench data. Nothing is published. Assumes four months of costs.',
          kind: 'estimate'
        }
      ],
      business: {
        at: since,
        revenueCents: 18_400_000_00,
        customers: 96_000_000,
        growth: 0.021,
        growthFrom: since,
        headcount: 164,
        payrollCents: 2_700_000_00,
        variable: 0.58,
        fixedCents: 3_500_000_00,
        cashCents: 61_000_000_00,
        reputation: 0.66,
        mood: 0.55
      },
      departments: [
        { name: 'Engineering', count: 82 },
        { name: 'Product and design', count: 21 },
        { name: 'Trust and safety', count: 26 },
        { name: 'Marketing and communications', count: 9 },
        { name: 'Finance and administration', count: 14 },
        { name: 'Legal', count: 7 },
        { name: 'Management', count: 5 }
      ],
      policy: [{ text: RULES, at: since - 200 * DAY, by: 'Trust & Safety' }],
      roadmap: [
        {
          id: 'r1',
          title: 'Search in old chats',
          detail: 'People scroll for minutes to find a recipe from March.',
          from: 'Customers',
          at: now - 2 * DAY,
          stage: 'requested'
        },
        {
          id: 'r2',
          title: 'Quiet hours for on-call',
          detail: 'No page at night for anything that can wait until eight.',
          from: 'Zhao Kexin',
          at: now - 4 * DAY,
          stage: 'requested'
        },
        {
          id: 'r3',
          title: 'Bigger type in the phone app',
          detail: 'Released in all stores. Two layouts broke in Arabic and were fixed the day after.',
          from: 'Customers',
          at: now - 30 * DAY,
          stage: 'shipped',
          shippedAt: now - 8 * DAY
        }
      ],
      incidents: [
        {
          id: 'i1',
          at: now - 9 * HOUR,
          title: 'Chat was slow for two hours',
          detail:
            'Answers took up to a minute for users in Europe last night. Nobody was paged because the alarm had been muted during maintenance.',
          severity: 'medium',
          status: 'open'
        }
      ],
      log: [
        {
          id: 'l1',
          at: now - 3 * HOUR,
          by: 'Pei Songlan',
          what: 'Banned secure-help-01: pretended to be a bank'
        },
        { id: 'l2', at: now - DAY, by: 'Tang Weimin', what: 'Closed the books of last month' }
      ]
    } satisfies Partial<engine.Firm>);
  });
  const firm = engine.getFirm(DEEP)!;
  const ids: string[] = [];
  PEOPLE.forEach(([name, title, department, above, picture, age, sinceYear, city, mood, stance], i) => {
    const p = join(
      firm,
      {
        name,
        title,
        department,
        picture,
        age,
        city,
        sinceYear,
        salaryUsd: PAY[i],
        skills: [title.toLowerCase()],
        voice: 'short, dry, no greetings',
        stance,
        secret: null,
        mood,
        temper: 0.3,
        techSavvy: 0.8
      },
      above < 0 ? undefined : ids[above],
      now
    );
    ids.push(p.id);
  });
  for (const [on, by, day, why] of [
    ['customers', 0.05, 30, 'Bigger type in the phone app'],
    ['mood', -0.04, 24, 'No answer yet to the question about guarantees'],
    ['reputation', -0.03, 6, 'Slow answers in Europe']
  ] as const)
    books.affect(DEEP, { on, by, rampDays: 8, fadeDays: 120, why, at: now - day * DAY });
  books.book(DEEP, {
    cents: -240_000_00,
    what: 'Bigger type in the phone app',
    kind: 'project',
    at: now - 26 * DAY
  });

  // The first month is closed already, with its report.
  const end = books.startOfMonth(now);
  if (end > since) {
    books.closeMonth(firm, since, end);
    engine.edit(DEEP, (f) => {
      f.months[0].report = {
        by: ids[1],
        at: end + 9 * HOUR,
        title: 'A calm month, paid for by the night shift',
        body: 'We made money, and we made it because nothing was decided. I would not read more into it than that.\n\n**What moved.** Users keep coming, most of them free. Servers cost more than half of what we take in, and that share does not fall by itself. The larger type in the app was cheap and people noticed.\n\n**What worries me.** The night shift is short of three people. I can show you the overtime. The bill for that arrives as resignations, not as an invoice.\n\n**What I would do.** Hire the three. Leave the cash where it is until spring.'
      };
    });
  }
  startMonths(engine.getFirm(DEEP)!);

  const order = engine.openThread({
    firmId: DEEP,
    kind: 'order',
    withId: ids[6],
    title: 'Tell people about the larger type',
    at: now - 5 * HOUR,
    order: {
      text: 'Tell people about the larger type in the app. Not only on X, older people do not read that.',
      stage: 'proposed',
      plan: {
        text: 'Short radio spots in four provinces and a one-page leaflet for pharmacies, with a big picture of the phone and one sentence. I write it, a print shop in Hangzhou prints it. Pharmacies may say no, then it is only radio.',
        cents: 86_000_00,
        days: 15,
        at: now - 4 * HOUR
      }
    }
  });
  engine.put(order.id, 'player', order.order!.text, now - 5 * HOUR);
  engine.put(order.id, ids[6], 'Finally somebody says it.', now - 4.2 * HOUR);
  engine.put(
    order.id,
    ids[6],
    'Radio still works for them. So do pharmacies. I put numbers under this.',
    now - 4.1 * HOUR
  );
  const dm = engine.personThread(firm, ids[8]);
  engine.editThread(dm.id, (t) => void (t.movedAt = since));
  engine.put(
    dm.id,
    ids[8],
    'I am writing for the night shift in Beijing. Eleven people. We would like to know in writing that nobody is let go before summer. We are not asking for more money today.',
    now - 26 * HOUR
  );
  const dm2 = engine.personThread(firm, ids[3]);
  engine.editThread(dm2.id, (t) => void (t.movedAt = since));
  engine.put(dm2.id, 'player', 'Why did nobody wake up last night?', now - 8 * HOUR);
  engine.put(
    dm2.id,
    ids[3],
    'Alarm was muted for maintenance and nobody turned it back on. That nobody is me.',
    now - 7.5 * HOUR
  );
  savePost(DEEP, {
    text: 'The type in our phone app got bigger. If you set it for your parents, tell them the size is under Settings, Display.',
    by: ids[6],
    at: now - 6 * HOUR
  });
  engine.trust.set((s) => {
    s.filledAt[DEEP] = now;
    USERS.forEach(([name, handle, about, plan, country], i) => {
      s.accounts[`bench${i}`] = {
        id: `bench${i}`,
        firmId: DEEP,
        name,
        handle,
        about,
        plan,
        country,
        joinedAt: now - (40 + i * 90) * DAY,
        status: 'active',
        history: [],
        truth: 'Nothing special.'
      };
      s.cases.push({
        ...CASES[i],
        id: `case${i}`,
        firmId: DEEP,
        accountId: `bench${i}`,
        at: now - (i * 3 + 1) * HOUR,
        by: ids[2],
        status: 'open'
      });
    });
  });
}

function ownCompany(): void {
  const now = clock.now();
  if (engine.getFirm('cmp_bench')) return;
  const mira = persona('hq-bench-mira');
  rememberActor(mira);
  saveCompany(
    {
      id: 'cmp_bench',
      name: 'Nimbus Labs',
      legalName: 'Nimbus Labs, Inc.',
      type: 'C Corporation',
      state: 'DE',
      status: 'active',
      sector: 'Software',
      description: 'A notebook app that works without a connection.',
      filedAt: now - 120 * DAY,
      incorporatedAt: now - 115 * DAY,
      sharesAuthorized: 10_000_000,
      holders: [{ name: playerName(), shares: 8_000_000, class: 'common' }]
    },
    'incorporated'
  );
  const account = openAccount({
    kind: 'checking',
    institution: 'mercury',
    name: 'Nimbus Labs',
    owner: 'business'
  });
  credit({
    accountId: account.id,
    amountCents: 180_000_00,
    merchant: 'Founder',
    category: 'investment',
    at: now - 110 * DAY
  });
  for (let i = 1; i < 12; i++)
    credit({
      accountId: account.id,
      amountCents: 2_400_00 + i * 310_00,
      merchant: 'Stripe',
      category: 'payout',
      at: now - (84 - i * 7) * DAY
    });
  employ({
    id: 'emp_bench',
    actorId: mira.id,
    title: 'Engineer',
    department: 'Engineering',
    skills: { frontend: 0.8 },
    salaryCents: 145_000_00,
    equityBps: 80,
    hiredAt: now - 60 * DAY,
    startsAt: now - 55 * DAY,
    status: 'active',
    morale: 0.8
  });
}

/** A start-up bought a moment ago: everything about it is still to be written, by whoever plays Claude. */
function justBought(): void {
  if (engine.getFirm('org:rostera.example')) return;
  rememberActor({
    ...persona('rostera'),
    id: 'org:rostera.example',
    kind: 'org',
    name: 'Rostera',
    avatarUrl: undefined,
    real: false
  });
  setHolding({
    companyId: 'org:rostera.example',
    name: 'Rostera',
    domain: 'rostera.example',
    share: 1,
    costCents: 520_000_00,
    since: clock.now(),
    control: true,
    business: {
      description: 'Rostera plans shifts and holidays for small dental clinics.',
      sector: 'SaaS',
      foundedYear: 2019,
      revenueCents: 17_800_00,
      profitCents: 8_000_00,
      growth: 0.021,
      customers: 187,
      staff: 3,
      techStack: ['Rails', 'Postgres'],
      problems: ['One customer pays a fifth of the revenue.']
    }
  });
}

/** `?with=own`, `with=new`, `with=none`; `as=out` signed out; `key=none` without Claude. */
function seed(): void {
  const params = new URLSearchParams(location.search);
  Object.assign(window, { __hq: { engine, books, exit, talk, trust: trustEngine, weekOf, minute: MINUTE } });
  os.set((s) => {
    if (!s.installed.includes('admin')) s.installed.push('admin');
  });
  const wanted = params.get('with') ?? 'deep';
  if (wanted.includes('deep')) deepseek();
  if (wanted.includes('own')) ownCompany();
  if (wanted.includes('new')) justBought();
  if (params.get('key') === 'none') secrets.set((s) => void (s.anthropicKey = ''));
}

export default function HqBench(): React.JSX.Element {
  return <Bench modules={[google, web, sites, x, market, deals, law, agency, hqModule]} seed={seed} />;
}
