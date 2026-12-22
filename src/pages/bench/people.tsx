import { newId } from '@/kernel/ids';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { Bench } from '@/os/bench';
import agency from '@/modules/agency/module';
import code from '@/modules/code/module';
import deals from '@/modules/deals/module';
import discord from '@/modules/discord/module';
import google from '@/modules/google/module';
import outside from '@/modules/outside/module';
import people from '@/modules/people/module';
import runtime from '@/modules/runtime/module';
import { introduce } from '@/modules/people/engine/folk';
import { postJob } from '@/modules/people/engine/jobs';
import { completeProfile, connect, receiveInvite, savePage } from '@/modules/people/engine/network';
import { notice } from '@/modules/people/engine/notices';
import { draftRows, firstPaydays, nextRun, setUpPayroll, totalsOf } from '@/modules/people/engine/payroll';
import {
  funding,
  hiring,
  linkedin,
  ME,
  members,
  PAGE,
  payroll,
  posts,
  threads
} from '@/modules/people/engine/state';
import { assign } from '@/modules/people/engine/tasks';
import { addDays, dayKey, parseDay } from '@/modules/people/engine/worktime';
import { accountsOf, createAccount } from '@/world/accounts';
import { currentCompany, employ, saveCompany } from '@/world/company';
import { openAccount, usd } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { secrets } from '@/world/settings';
import type { Id } from '@/contracts/common';
import type { Candidate, Post, Resume, Stage } from '@/modules/people/engine/types';

const modules = [google, discord, code, people, deals, outside, agency, runtime];

/** The cast of this bench, written by hand: the mock of Claude has no imagination. */
const CAST: [name: string, picture: 'man' | 'woman', age: number, place: string, headline: string][] = [
  [
    'Priya Raman',
    'woman',
    34,
    'Oakland, CA',
    'Staff ML Engineer at Halvorsen Robotics | Making big models small'
  ],
  [
    'Marcus Feldt',
    'man',
    41,
    'Austin, TX',
    'Head of Infrastructure at Quarrystone | GPUs, power bills, opinions'
  ],
  [
    'Ines Carvalho',
    'woman',
    29,
    'Lisbon, Portugal',
    'Data scientist | Ex-Farfetch | Causal inference for the rest of us'
  ],
  [
    'Tobias Lindqvist',
    'man',
    38,
    'San Francisco, CA',
    'Partner at Lumen Row Ventures | First checks into stubborn founders'
  ],
  ['Dana Okafor', 'woman', 45, 'Brooklyn, NY', 'Fractional CFO for startups that forgot to hire one'],
  ['Kenji Mori', 'man', 27, 'Seattle, WA', 'Research engineer at Tern Labs | Evals nobody asked for'],
  [
    'Hannah Brandt',
    'woman',
    33,
    'Chicago, IL',
    'Technical recruiter | I read your README before I write to you'
  ],
  ['Luis Aguilar', 'man', 36, 'Los Angeles, CA', 'Product designer | Previously three startups and a bakery']
];
const APPLICANTS: [
  name: string,
  picture: 'man' | 'woman',
  place: string,
  current: string,
  years: number,
  asks: number,
  stage: Stage,
  pitch: string
][] = [
  [
    'Grace Whitfield',
    'woman',
    'Denver, CO',
    'Senior ML Engineer at Bluebarrow Health',
    7,
    215_000,
    'interview',
    'I trained and served a 7B model for clinical notes with two colleagues and one angry compliance officer. I would like to do that again with a larger model and a smaller committee.'
  ],
  [
    'Omar Haddad',
    'man',
    'San Jose, CA',
    'ML Engineer at Cartwheel Maps',
    4,
    185_000,
    'screen',
    'Your posting is the first one this month that says what the person will actually do. I have run distributed training on 64 GPUs and lost only one weekend to NCCL.'
  ],
  [
    'Mei-Lin Zhou',
    'woman',
    'New York, NY',
    'Research Scientist at Orrery',
    6,
    240_000,
    'takehome',
    'I care about data quality more than architecture. Happy to explain why over a call.'
  ],
  [
    'Travis Boyle',
    'man',
    'Tampa, FL',
    'AI Visionary, self-employed',
    2,
    260_000,
    'applied',
    'I have built over 40 AI agents and am ready to 10x your company.'
  ],
  [
    'Sofia Petrova',
    'woman',
    'Boston, MA',
    'Applied Scientist at Larkfield Audio',
    5,
    198_000,
    'applied',
    'Speech models by day, a small open-source tokenizer by night. Links in my profile.'
  ],
  [
    'Daniel Achterberg',
    'man',
    'Raleigh, NC',
    'Software Engineer at First Piedmont Bank',
    9,
    160_000,
    'applied',
    'Nine years of backend, two of them moving our fraud models to production. I want to work closer to the models.'
  ]
];
const RESUME: Resume = {
  about:
    'I like problems where the data is messy and the deadline is real. Most of my work is the unglamorous part: cleaning, evaluation, making training runs restartable.',
  experience: [
    {
      title: 'Senior ML Engineer',
      company: 'Bluebarrow Health',
      from: 'Mar 2022',
      place: 'Denver, CO',
      text: 'Took a 7B clinical-notes model from first tokenizer to 40 hospitals. Cut inference cost by two thirds with distillation.'
    },
    {
      title: 'Machine Learning Engineer',
      company: 'Fernhill Logistics',
      from: 'Jun 2019',
      to: 'Feb 2022',
      place: 'Denver, CO',
      text: 'Demand forecasting for 300 warehouses.'
    }
  ],
  education: [
    { school: 'Colorado School of Mines', degree: 'BS, Applied Mathematics', from: '2015', to: '2019' }
  ],
  skills: ['PyTorch', 'Distributed training', 'Data pipelines', 'Evaluation', 'Kubernetes']
};
const POSTS: [who: number, hoursAgo: number, reach: number, text: string][] = [
  [
    0,
    3,
    412,
    'We deleted 40% of our training data last month.\n\nThe model got better.\n\nNot a little better. Embarrassingly better. It turns out that three years of “let’s just keep everything” had taught it mostly how our old web scraper handled cookie banners.\n\nTwo things I would tell myself from a year ago:\n\n1. Read your data. With your eyes. For a whole afternoon.\n2. The person who offers to do that is the most valuable person on your team.\n\n#machinelearning #dataquality'
  ],
  [
    3,
    7,
    238,
    'A founder sent me a cold message last week. No deck. Four sentences: what they build, who pays, how much is in the bank, what they need.\n\nI answered in nine minutes.'
  ],
  [
    1,
    11,
    180,
    'Our electricity contract is now longer than our cloud contract. I have read more about transformers (the humming kind) this quarter than about transformers (the other kind).'
  ],
  [
    6,
    20,
    96,
    'Hiring managers: “We want somebody who has done exactly this before.”\nAlso hiring managers: “Why is nobody applying?”'
  ],
  [
    5,
    28,
    131,
    'I spent the weekend writing an eval that tests whether models admit they don’t know something. Results were humbling, mostly for the author of the eval.'
  ]
];

async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const as = params.get('as');
  if (params.get('key') === 'none') secrets.set((s) => void (s.anthropicKey = ''));
  if (!as || accountsOf('linkedin').length) return;
  const now = clock.now();
  const cast = CAST.map(
    ([name, picture, age, place, headline], i) =>
      introduce(
        { name, picture, age, place, headline, voice: 'dry and friendly' },
        i === 3
          ? {
              connections: 6100,
              resume: RESUME,
              investor: {
                firm: 'Lumen Row Ventures',
                kind: 'seed fund',
                role: 'Partner',
                minCents: 25_000_000,
                maxCents: 200_000_000,
                thesis:
                  'Developer tools and AI infrastructure, before there is revenue. No consumer apps, no hardware.',
                status: 'unknown',
                domain: 'lumenrow.vc'
              }
            }
          : { resume: RESUME }
      )!.actor.id
  );
  if (as !== 'player') found(now);
  await createAccount({
    service: 'linkedin',
    displayName: 'Alex Rivera',
    email: 'alex.rivera.sim@gmail.com',
    password: 'correct-horse'
  });
  completeProfile({
    accountId: accountsOf('linkedin')[0].id,
    firstName: 'Alex',
    lastName: 'Rivera',
    location: 'San Francisco, California, United States',
    headline: as === 'player' ? 'Software developer' : 'Founder at Tidepool',
    about: 'I build tools for people who train models.',
    experience: [
      {
        title: as === 'player' ? 'Software developer' : 'Founder',
        company: as === 'player' ? 'Self-employed' : 'Tidepool',
        from: '2026'
      }
    ]
  });
  if (currentCompany() && params.get('payroll') !== 'none')
    await createAccount({
      service: 'gusto',
      displayName: 'Alex Rivera',
      email: 'alex.rivera.sim@gmail.com',
      password: 'correct-horse'
    });
  talk(cast, now);
  if (as !== 'employer') return;
  await team(now);
  raised(cast, now);
  await createAccount({
    service: 'carta',
    displayName: 'Alex Rivera',
    email: 'alex.rivera.sim@gmail.com',
    password: 'correct-horse'
  });
}

function found(now: number): void {
  if (currentCompany()) return;
  const account = openAccount({
    kind: 'checking',
    institution: 'mercury',
    name: 'Tidepool Labs Operating',
    balanceCents: 240_000_000,
    owner: 'business'
  });
  saveCompany({
    id: newId('co'),
    name: 'Tidepool',
    legalName: 'Tidepool Labs, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'active',
    sector: 'Artificial intelligence',
    description: 'Tidepool trains small language models that run where the data is.',
    domain: 'tidepool.example',
    address: '548 Market St, San Francisco, CA',
    filedAt: now - 60 * DAY,
    incorporatedAt: now - 58 * DAY,
    ein: '88-0142207',
    sharesAuthorized: 10_000_000,
    holders: [{ name: 'Alex Rivera', shares: 8_000_000, class: 'common' }]
  });
  savePage({
    slug: 'tidepool',
    tagline: 'Small language models that run where your data is',
    about:
      'Tidepool trains small language models that run where the data is: in hospitals, on ships, in places without a data center next door.',
    industry: 'Technology, Information and Internet',
    size: '2-10 employees',
    website: 'https://tidepool.example',
    location: 'San Francisco, CA'
  });
  linkedin.set((s) => void (s.page!.followers = 214));
  if (new URLSearchParams(location.search).get('payroll') !== 'none')
    setUpPayroll({ accountId: account.id, plan: 'simple', firstPayday: firstPaydays()[0] });
}

function talk(cast: Id[], now: number): void {
  for (const id of cast.slice(0, 6)) connect(id, now - 3 * DAY);
  members.set((s) => {
    s.suggested = [cast[6], cast[7]];
    s.suggestedAt = now;
  });
  receiveInvite(cast[6], 'Hi Alex, I place ML engineers with small teams. Worth a chat?', now - 2 * HOUR);
  const org = findOrg('anthropic.com');
  const items: Post[] = POSTS.map(([who, hours, reach, text], i) => ({
    id: `lip_bench${i}`,
    authorId: cast[who],
    text,
    at: now - hours * HOUR,
    provenance: 'fictional',
    reach,
    appeal: 0.5,
    comments:
      i === 0
        ? [
            {
              id: 'lic_1',
              authorId: cast[5],
              text: 'The cookie banner part hurts because it is true everywhere.',
              at: now - 2 * HOUR,
              provenance: 'fictional'
            },
            {
              id: 'lic_2',
              authorId: cast[1],
              text: 'What did you use to find the 40%? Asking for a storage budget.',
              at: now - 70 * MINUTE,
              provenance: 'fictional'
            }
          ]
        : [],
    reactedBy: [{ actorId: cast[(who + 2) % 6], kind: 'like' }]
  }));
  if (org)
    items.push({
      id: 'lip_org',
      authorId: orgActor(org).id,
      text: 'We are growing our San Francisco and London teams this year. If you care about how models behave and like to prove it, have a look at our open roles.',
      at: now - 9 * HOUR,
      provenance: 'simulated',
      reach: 5200,
      appeal: 0.5,
      comments: [],
      reactedBy: []
    });
  posts.set((s) => void (s.items = items.sort((a, b) => b.at - a.at)));
  linkedin.set((s) => void (s.feedAt = now));
  threads.set((s) => {
    s.byId[cast[3]] = {
      id: cast[3],
      readAt: now - DAY,
      messages: [
        {
          id: 'lim_1',
          from: 'player',
          text: 'Hi Tobias, we train small models that run on ships and in hospitals. First customer pays $4k a month. Could I show you?',
          at: now - 26 * HOUR,
          provenance: 'player'
        },
        {
          id: 'lim_2',
          from: 'actor',
          text: 'Ships. That is a new one. Who is the customer and why can’t they use an API?',
          at: now - 40 * MINUTE,
          provenance: 'fictional'
        }
      ]
    };
  });
  notice({
    kind: 'viewed',
    actorId: cast[1],
    text: 'and 4 more viewed your profile',
    path: '/me/profile-views',
    at: now - 5 * HOUR
  });
  notice({
    kind: 'accepted',
    actorId: cast[0],
    text: 'accepted your invitation to connect',
    path: '/mynetwork',
    at: now - 26 * HOUR
  });
  linkedin.set(
    (s) => void (s.me!.viewers = [1, 2, 5, 7].map((n, i) => ({ actorId: cast[n], at: now - (i + 2) * HOUR })))
  );
}

/** One investor on a SAFE, and a second one whose papers are being closed. */
function raised(cast: Id[], now: number): void {
  const company = currentCompany()!;
  members.set((s) => {
    Object.assign(s.byId[cast[3]].investor!, {
      status: 'invested',
      investedCents: 50_000_000,
      updatedAt: now - 36 * DAY
    });
  });
  funding.set((s) => {
    s.safes.push({
      holder: 'Tobias Lindqvist',
      investedCents: 50_000_000,
      capCents: 800_000_000,
      discount: 0.2
    });
    s.deals.push({
      id: 'deal_bench',
      companyId: company.id,
      investorId: cast[3],
      investorName: 'Tobias Lindqvist',
      kind: 'safe',
      investCents: 50_000_000,
      capCents: 800_000_000,
      discount: 0.2,
      agreementId: 'none',
      status: 'closed',
      offeredAt: now - 40 * DAY,
      signedAt: now - 38 * DAY,
      closesAt: now - 36 * DAY,
      paperwork: ['Countersigned by the investor', 'Wire instructions confirmed by phone', 'Wire sent'].map(
        (text, i) => ({ text, at: now - (38 - i) * DAY })
      )
    });
  });
  saveCompany({
    ...company,
    valuationCents: 800_000_000,
    holders: [
      ...company.holders,
      { name: 'Amara Nwosu', shares: 120_000, class: 'option' },
      { name: 'Option pool', shares: 880_000, class: 'option' },
      { name: 'Tobias Lindqvist', shares: 0, class: 'safe', investedCents: 50_000_000 }
    ]
  });
}

async function team(now: number): Promise<void> {
  const result = postJob({
    title: 'Machine Learning Engineer',
    department: 'Engineering',
    workplace: 'Remote',
    location: 'United States',
    type: 'Full-time',
    salaryMinCents: 17_000_000,
    salaryMaxCents: 22_000_000,
    description:
      '### About the role\n\nTidepool trains small language models that run where the data is. You own training: data, runs, evaluation.\n\n### What you will do\n\n- Build the data pipeline for our 3B model\n- Make training runs restartable and boring\n- Decide with us what to train next\n\n### What we look for\n\n- You trained a language model that somebody used\n- You read data before you filter it',
    skills: ['PyTorch', 'Distributed training', 'Data quality'],
    questions: [
      'What is the piece of work you are most proud of, and what was your part in it?',
      'When could you start?'
    ],
    dailyBudgetCents: 0,
    source: null
  });
  if (!result.ok) return;
  const { job } = result;
  hiring.set((s) => {
    s.jobs[job.id].postedAt = now - 6 * DAY;
    s.jobs[job.id].views = 418;
  });
  APPLICANTS.forEach(([name, picture, place, current, years, asks, stage, pitch], i) => {
    const { actor } = introduce(
      { name, picture, age: 24 + years, place, headline: current, voice: 'direct', at: now },
      {
        resume:
          i === 3
            ? {
                ...RESUME,
                about: 'Visionary.',
                experience: [{ title: 'AI Visionary', company: 'Self-employed', from: '2024' }]
              }
            : RESUME
      }
    )!;
    const at = now - (i * 14 + 3) * HOUR;
    const c: Candidate = {
      id: `cand_bench${i}`,
      actorId: actor.id,
      jobId: job.id,
      companyId: job.companyId,
      source: 'applied',
      appliedAt: at,
      stage,
      stageAt: at,
      seen: i < 3,
      years,
      current,
      state: place.slice(-2),
      asksCents: asks * 100,
      fit: 0.7,
      skill: 0.7,
      pitch,
      letter: `${pitch}\n\nI have read what you wrote about running models on ships. That is the first use I have seen where being small is the point and not an apology.`,
      answers: [
        'Making our training restartable. Before that, one failed node meant a lost day. I wrote the checkpointing and convinced everybody to test it by pulling the plug.',
        'In four weeks.'
      ],
      truth: 'Solid.',
      rating: i === 0 ? 'good' : i === 3 ? 'no' : undefined,
      notes:
        i === 0
          ? [
              {
                at: at + HOUR,
                text: 'Asks good questions back. Check how much of the distillation was hers.'
              }
            ]
          : [],
      interviews:
        i === 0
          ? [
              {
                id: 'int_bench',
                at: now + 8 * MINUTE,
                minutes: 30,
                code: 'kfw-bqzt-hme',
                status: 'confirmed',
                transcript: []
              }
            ]
          : [],
      references: [],
      log: [{ at, text: 'Applied' }, ...(i === 0 ? [{ at: at + HOUR, text: 'Invited to an interview' }] : [])]
    };
    hiring.set((s) => void (s.candidates[c.id] = c));
  });
  const staff: [string, 'man' | 'woman', string, string, string, string, number, number][] = [
    ['Amara Nwosu', 'woman', 'Oakland, CA', 'Founding Engineer', 'Engineering', 'ml-research', 195_000, 120],
    ['Jonas Reiter', 'man', 'New York, NY', 'Data Engineer', 'Data', 'data', 158_000, 40],
    ['Beatriz Lima', 'woman', 'Austin, TX', 'Product Designer', 'Design', 'design', 142_000, 30],
    ['Colin Shaw', 'man', 'Portland, OR', 'Customer Support Lead', 'Support', 'support', 84_000, 10]
  ];
  for (const [name, picture, place, title, department, skill, salary, equityBps] of staff) {
    const { actor } = introduce(
      { name, picture, age: 31, place, headline: title, voice: 'calm', at: now },
      { resume: RESUME, skills: { [skill]: 0.8 } }
    )!;
    employ({
      id: newId('emp'),
      actorId: actor.id,
      title,
      department,
      skills: { [skill]: 0.8 },
      salaryCents: salary * 100,
      equityBps,
      hiredAt: now - 40 * DAY,
      startsAt: now - 40 * DAY,
      status: 'active',
      morale: 0.78
    });
  }
  const first = Object.values(linkedin.get().connections).length;
  notice({
    kind: 'applicant',
    actorId: Object.values(hiring.get().candidates)[4].actorId,
    text: 'and 2 others applied for Machine Learning Engineer',
    path: `/hiring/jobs/${job.id}/applicants`,
    at: now - 20 * MINUTE
  });
  posts.set(
    (s) =>
      void s.items.unshift({
        id: 'lip_page',
        authorId: PAGE,
        text: `We’re hiring! Tidepool is looking for a Machine Learning Engineer. ${usd(job.salaryMinCents, { compact: true })} to ${usd(job.salaryMaxCents, { compact: true })}, remote.\n\n#hiring`,
        at: now - 2 * HOUR,
        jobId: job.id,
        provenance: 'player',
        reach: first * 3,
        appeal: 0.4,
        comments: [],
        reactedBy: []
      })
  );
  posts.set(
    (s) =>
      void s.items.unshift({
        id: 'lip_me',
        authorId: ME,
        text: 'Our first model runs on a container ship since this morning. The crew asked it about a pump. It was right.',
        at: now - 30 * MINUTE,
        provenance: 'player',
        reach: 260,
        appeal: 0.6,
        comments: [],
        reactedBy: []
      })
  );
  payday();
  if (new URLSearchParams(location.search).has('work')) {
    const { activeEmployees } = await import('@/world/company');
    assign(activeEmployees()[1].id, {
      title: 'Clean the support tickets export',
      detail: 'Remove duplicates and normalise the dates.'
    });
  }
}

/** Two paydays that went well. */
function payday(): void {
  const first = nextRun();
  if (!first) return;
  payroll.set((s) => {
    for (const back of [28, 14]) {
      const moved = (key: string): string => dayKey(addDays(parseDay(key)!, -back));
      const run = {
        ...first,
        id: `pay_bench${back}`,
        from: moved(first.from),
        to: moved(first.to),
        payday: moved(first.payday)
      };
      const rows = draftRows(run);
      s.runs.unshift({
        ...run,
        rows,
        status: 'paid',
        debitCents: totalsOf(rows).debitCents,
        number: `B${back}`,
        paidAt: clock.now() - back * DAY
      });
    }
    s.runs.sort((a, b) => a.payday.localeCompare(b.payday));
  });
}

/**
 * `&as=player` a LinkedIn member, `&as=founder` with a company, `&as=employer` also with a job, applicants and staff.
 * `&key=none` without a Claude key, `&payroll=none` before Gusto is set up, `&work` with something to do.
 */
export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
