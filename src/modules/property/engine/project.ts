import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard } from '@/world/actors';
import { getAgreement, offerAgreement, payObligation } from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { designHall, firstPlan, plantFor } from './design';
import { onEnergised, planMeasure, tariffOf } from './grid';
import { planCooler, planTenant } from './holding';
import { covers, pay } from './money';
import {
  dayOf,
  editHolding,
  editProject,
  fullAddress,
  holdingById,
  live,
  no,
  ok,
  projectById,
  property
} from './state';
import { fileTown, tellNeighbours } from './town';
import { letter, person, tellPeople } from './voice';
import { daysOf, finishOf, layOut, tasksFor } from './works';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Hazard } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Bid, ChangeOrder, HallPlan, Holding, Project, WorkTask } from '@/contracts/property';
import type { Power } from '@/world/powers';
import type { Result } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'property.bid': { projectId: Id; index: number };
    /** The next thing on the building site: something starts, ends or is noticed. */
    'property.works': { projectId: Id };
  }
}

export function savePlan(holdingId: Id, plan: HallPlan, name?: string): Project {
  const holding = holdingById(holdingId);
  if (!holding) throw new Error(`No holding ${holdingId}`);
  const known = holding.projectId ? projectById(holding.projectId) : undefined;
  const design = designHall(holding, plan);
  if (known && (known.stage === 'planning' || known.stage === 'bidding')) {
    editProject(known.id, (p) => {
      p.plan = plan;
      p.design = design;
      p.name = name?.trim() || p.name;
      // Bids were made for something else.
      if (p.stage === 'bidding') Object.assign(p, { stage: 'planning', bids: [], askedAt: undefined });
    });
    return projectById(known.id) ?? known;
  }
  if (known && known.stage !== 'stopped') return known;
  const project: Project = {
    id: newId('project'),
    holdingId,
    name: name?.trim() || `${holding.title} hall`,
    plan,
    design,
    stage: 'planning',
    bids: [],
    tasks: [],
    changes: [],
    defects: [],
    spentCents: 0,
    log: []
  };
  property.set((s) => {
    s.projects[project.id] = project;
    s.holdings[holdingId].projectId = project.id;
  });
  return project;
}

const log = (projectId: Id, text: string, at: Ms): void =>
  editProject(projectId, (p) => void p.log.push({ at, text }));

/* -------------------------------------------------------- bids ---------------------------------------------------- */

interface FirmKind {
  job: string;
  bio: string;
  price: [number, number];
  pace: [number, number];
  greed: [number, number];
  care: [number, number];
  staff: [number, number];
}
const FIRMS: FirmKind[] = [
  {
    job: 'Owner of a mid-sized building contractor',
    bio: 'Underbids to win and earns on change orders. Short of people, optimistic about dates, answers late.',
    price: [0.84, 0.95],
    pace: [1.08, 1.3],
    greed: [0.35, 0.8],
    care: [0.25, 0.55],
    staff: [14, 40]
  },
  {
    job: 'Managing director of a data centre builder',
    bio: 'Has built halls before, names risks before they happen, does not haggle much, hates changes of plan.',
    price: [1.0, 1.12],
    pace: [0.94, 1.06],
    greed: [0.05, 0.2],
    care: [0.75, 0.95],
    staff: [60, 240]
  },
  {
    job: 'Project director at a general contractor',
    bio: 'Sells speed: two shifts, own switchgear stock, a price that shows it. Impatient with slow customers.',
    price: [1.14, 1.3],
    pace: [0.74, 0.88],
    greed: [0.12, 0.35],
    care: [0.6, 0.85],
    staff: [120, 600]
  }
];
const builderOf = (holding: Holding, index: number): Actor => {
  const { city } = holding.listing.place;
  const seed = `builder:${city}:${index}`;
  const last = person(seed, {
    job: FIRMS[index].job,
    place: holding.listing.place,
    domain: 'builders.example',
    bio: FIRMS[index].bio
  });
  return last;
};
export const firmName = (actor: Pick<Actor, 'name' | 'id'>): string =>
  `${actor.name.split(' ').at(-1)} ${rng(`firm:${actor.id}`).pick(['Construction', 'Build', '& Sons Contracting', 'Engineering', 'Projects'])}`;

export function askBids(projectId: Id): Result {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (!project || !holding || !live(holding)) return no('Not found.');
  if (project.stage !== 'planning') return no('Bids have already been asked for.');
  const stop = project.design.issues.find(({ stops }) => stops);
  if (stop) return no(stop.text);
  const at = clock.now();
  editProject(projectId, (p) => {
    p.stage = 'bidding';
    p.askedAt = at;
    p.bids = [];
  });
  log(projectId, 'Drawings sent to three contractors', at);
  FIRMS.forEach((_, index) => {
    const r = rng(`${projectId}:${at}:${index}`);
    schedule(
      'property.bid',
      { projectId, index },
      { at: at + r.float(4, 19) * DAY, key: `property:bid:${projectId}:${index}` }
    );
  });
  return ok;
}

const EXTRAS = [
  'Snagging after handover',
  'Disposal of contaminated soil',
  'Work on the public pavement',
  'Temporary power during the works',
  'Fees of the town',
  'Winter protection',
  'Scaffolding longer than eight weeks'
];
onTask('property.bid', async ({ projectId, index }, { at }) => {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (
    !project ||
    !holding ||
    project.stage !== 'bidding' ||
    project.bids.some(({ id }) => id === `${projectId}:${index}`)
  )
    return;
  const firm = FIRMS[index];
  const r = rng(`bid:${projectId}:${project.askedAt}:${index}`);
  const actor = builderOf(holding, index);
  const plan = layOut(
    tasksFor(holding.listing, project.plan, project.design, { permitDays: 45, utilityDays: 0 }),
    0
  );
  const usual = Math.round(finishOf(plan) / DAY);
  const bid: Bid = {
    id: `${projectId}:${index}`,
    firm: firmName(actor),
    actorId: actor.id,
    email: actor.handles.email ?? '',
    at,
    amountCents: Math.round((project.design.totalUsd * 100 * r.float(...firm.price)) / 100_000) * 100_000,
    days: Math.round(usual * r.float(...firm.pace)),
    letter: '',
    excludes: r.sample(EXTRAS, index === 1 ? 1 : index === 0 ? 3 : 2),
    staff: r.int(...firm.staff),
    secret: { slack: r.float(0.02, 0.09), greed: r.float(...firm.greed), care: r.float(...firm.care) },
    status: 'open'
  };
  const facts = `${bid.firm} bids ${usd(bid.amountCents)} and ${bid.days} days for "${project.name}": ${project.design.itKw} kW of computers in ${project.plan.racks} racks, ${project.plan.cooling} cooling, ${project.plan.redundancy}, at ${fullAddress(holding.listing)}. Not included: ${bid.excludes.join(', ')}. ${bid.staff} employees.`;
  // The numbers count from now on; the words may take a moment.
  editProject(projectId, (p) => void p.bids.push({ ...bid }));
  tellPeople([actor.id], facts, at, 0.4);
  if (brainAvailable('react'))
    bid.letter = await brain
      .json({
        task: 'property.bid',
        lane: 'react',
        system:
          'You write the cover letter of a bid for building works in the voice of the person described: what they noticed on the drawings, why the price is what it is, one worry, one thing they are proud of. 50 to 110 words, plain text, no greeting line, no signature. Use the numbers of the facts exactly, invent no other customer or company.',
        prompt: `${actorCard(actor)}\n<facts>\n${facts}\nWeak points of the design: ${project.design.issues.map(({ text }) => text).join(' ') || 'none'}\n</facts>`,
        schema: z.object({ text: z.string() }),
        maxTokens: 340
      })
      .then(({ text }) => text.trim())
      .catch(() => '');
  editProject(projectId, (p) => {
    const target = p.bids.find(({ id }) => id === bid.id);
    if (target) target.letter = bid.letter;
  });
  deliverEmail({
    from: { name: bid.firm, email: bid.email },
    subject: `Bid: ${project.name}`,
    text: `${bid.letter ? `${bid.letter}\n\n` : ''}Price: ${usd(bid.amountCents)}\nDuration: ${bid.days} days\nNot included: ${bid.excludes.join(', ')}\n\n${actor.name}\n${bid.firm}`,
    actorId: actor.id,
    important: true,
    at,
    provenance: 'simulated'
  });
});

export function choose(projectId: Id, bidId: Id, source: PaySource): Result {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  const bid = project?.bids.find(({ id }) => id === bidId);
  if (!project || !holding || !bid || project.stage !== 'bidding') return no('This bid is no longer open.');
  const first = Math.round(bid.amountCents * 0.25);
  const enough = covers(source, first);
  if (!enough.ok) return enough;
  const waiting = project.agreementId ? getAgreement(project.agreementId) : undefined;
  if (waiting?.status === 'offered' && project.bidId === bidId)
    return no('The contract is waiting in DocuSign.');
  const share = (part: number): number => Math.round(bid.amountCents * part);
  const span = bid.days * DAY;
  const { design, plan } = project;
  const agreement = offerAgreement({
    kind: 'service',
    title: `Building works: ${project.name}`,
    counterpartyId: bid.actorId,
    counterpartyName: bid.firm,
    counterpartyEmail: bid.email,
    companyId: currentCompany()?.id,
    previousId: waiting?.status === 'offered' ? waiting.id : undefined,
    text: `# Contract for building works\n\n**Client:** ${currentCompany()?.name ?? playerName()}\n**Contractor:** ${bid.firm}\n**Site:** ${fullAddress(holding.listing)}\n\n## Works\nA data hall for ${design.itKw} kW in ${plan.racks} racks of ${plan.rackKw} kW, ${plan.cooling} cooling, redundancy ${plan.redundancy}, ${design.generators.units ? `${design.generators.units} generators of ${design.generators.unitKw} kW` : 'without generators'}.\n\n${design.costs.map(({ label }) => `- ${label}`).join('\n')}\n\n## Price\n${usd(bid.amountCents)}, in instalments with the progress of the works. Not included: ${bid.excludes.join(', ')}.\n\n## Time\n${bid.days} days from the first payment, if the permit and the connection of the utility come in time. Weather, changes and finds in the building extend it.\n\n## Changes\nWhat was not on the drawings is offered as a change order. Without an answer within three days the site waits.\n\n## Defects\nThe client takes the works over once nothing serious is left. The last 5 % are due 60 days later.`,
    obligations: [
      {
        by: 'player',
        text: 'Pay 25 % at the start',
        dueInMs: 5 * DAY,
        check: { kind: 'payment', amountCents: first }
      },
      {
        by: 'player',
        text: 'Pay 25 % after a third of the works',
        dueInMs: span * 0.33,
        check: { kind: 'payment', amountCents: share(0.25) }
      },
      {
        by: 'player',
        text: 'Pay 25 % after two thirds',
        dueInMs: span * 0.66,
        check: { kind: 'payment', amountCents: share(0.25) }
      },
      {
        by: 'player',
        text: 'Pay 20 % at the end',
        dueInMs: span,
        check: { kind: 'payment', amountCents: share(0.2) }
      },
      {
        by: 'player',
        text: 'Pay the last 5 %',
        dueInMs: span + 60 * DAY,
        check: { kind: 'payment', amountCents: share(0.05) }
      }
    ],
    penaltyCents: share(0.08),
    cureMs: 14 * DAY,
    expiresAt: clock.now() + 14 * DAY,
    owner: 'property',
    ref: projectId
  });
  editProject(projectId, (p) => {
    p.agreementId = agreement.id;
    p.bidId = bidId;
    p.payWith = source;
  });
  return ok;
}

/* -------------------------------------------------------- start --------------------------------------------------- */

function begin(projectId: Id, at: Ms): void {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  const bid = project?.bids.find(({ id }) => id === project.bidId);
  if (!project || !holding || !bid || project.stage !== 'bidding') return;
  if (!project.permit) fileTown(projectId, at);
  const permit = projectById(projectId)?.permit;
  const accepted = holding.grid.studies.findLast(({ status }) => status === 'accepted');
  const short = holding.grid.contractKw < project.design.meterKw;
  const drafts = tasksFor(holding.listing, project.plan, project.design, {
    permitDays:
      permit?.status === 'granted' ? 1 : Math.max(5, Math.ceil(((permit?.decideAt ?? at) - at) / DAY)),
    utilityDays: !short ? 0 : accepted?.readyBy ? Math.max(2, (accepted.readyBy - at) / DAY) : 60
  });
  // The contractor's own speed and crew against the usual.
  const usual = finishOf(layOut(drafts, 0)) / DAY;
  const factor = clamp(bid.days / Math.max(1, usual), 0.7, 1.35);
  const tasks = layOut(
    drafts.map((task) =>
      ['permit', 'utility', 'supply'].includes(task.trade)
        ? task
        : { ...task, days: Math.max(1, Math.round(task.days * factor)) }
    ),
    at
  );
  const promisedAt = finishOf(tasks);
  const siteId = newId('dc');
  editProject(projectId, (p) => {
    p.stage = 'building';
    p.startedAt = at;
    p.promisedAt = promisedAt;
    p.tasks = tasks;
    p.siteId = siteId;
    for (const other of p.bids) other.status = other.id === bid.id ? 'chosen' : 'lost';
  });
  editHolding(holding.id, (h) => void (h.siteId = siteId));
  adopt(projectById(projectId) ?? project, holdingById(holding.id) ?? holding, siteId, at, promisedAt);
  log(projectId, `${bid.firm} started`, at);
  record({
    text: `${currentCompany()?.name ?? playerName()} started to build a data hall of ${project.design.itKw} kW at ${fullAddress(holding.listing)} with ${bid.firm}.`,
    who: [bid.actorId],
    public: true,
    weight: 0.6,
    at
  });
  tellNeighbours(
    holding,
    `Construction of a data hall with ${project.design.coolers.units} cooling units${project.design.generators.units ? ` and ${project.design.generators.units} diesel generators` : ''} has begun at ${fullAddress(holding.listing)}, ${holding.listing.homesM} m from the nearest homes.`
  );
  planWorks(projectId, at);
}

function adopt(project: Project, holding: Holding, siteId: Id, at: Ms, readyAt: Ms): void {
  const { listing, grid } = holding;
  const { plan, design } = project;
  const regions = (tryService('compute')?.regions() ?? []).filter(({ kind }) => kind !== 'home');
  const region = [...regions].sort((a, b) => distance(a, listing.place) - distance(b, listing.place))[0];
  const tariff = tariffOf(listing);
  const rate = tryService('locality')?.perUsd(tariff.currency) ?? 1;
  const energy = tariff.bands.reduce((sum, band) => sum + band.energy, 0) / Math.max(1, tariff.bands.length);
  tryService('halls')?.adopt({
    id: siteId,
    name: project.name,
    kind: 'build',
    regionId: region?.id ?? '',
    planId: `property:${holding.id}`,
    status: 'building',
    createdAt: at,
    readyAt,
    powerKw: design.itKw,
    racks: plan.racks,
    rackKw: plan.rackKw,
    pue: design.pue,
    redundancy: plan.redundancy,
    upsMinutes: plan.upsMinutes,
    generatorHours: plan.generatorHours,
    fibreCarriers: plan.carriers,
    uplinkGbps: plan.carriers * 100,
    // Technicians on call, tests, spare parts; guards around the clock cost four people.
    monthlyCents: Math.round(
      (900 +
        design.itKw * 7.5 +
        (plan.security === 'guards' ? 14_500 : plan.security === 'cameras' ? 600 : 0)) *
        100
    ),
    kwhCents: Math.round((energy / rate) * 1000) / 10,
    termEndsAt: at + 3650 * DAY,
    payWith: project.payWith ?? holding.payWith ?? null,
    plant: plantFor(
      listing,
      plan,
      {
        feeder: { ...grid.feeder },
        contractKw: grid.contractKw,
        transformerKva: Math.max(grid.transformerKva, design.transformerKva),
        tariff
      },
      design,
      holding.id
    )
  });
}
const distance = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number =>
  Math.hypot(a.lat - b.lat, (((a.lon - b.lon + 540) % 360) - 180) * Math.cos((a.lat * Math.PI) / 180));

export function projectContractChanged(agreementId: Id, event: string, at: Ms): void {
  const project = Object.values(property.get().projects).find((p) => p.agreementId === agreementId);
  if (!project) return;
  if (event === 'signed' && project.payWith) {
    const agreement = getAgreement(agreementId);
    const first = agreement?.obligations.find((o) => o.by === 'player' && o.status !== 'met');
    if (first) payObligation(agreementId, first.id, project.payWith, at);
  }
  if (event === 'met') {
    const paid =
      getAgreement(agreementId)?.obligations.reduce(
        (sum, o) => sum + (o.status === 'met' && o.check?.kind === 'payment' ? o.check.amountCents : 0),
        0
      ) ?? 0;
    editProject(
      project.id,
      (p) =>
        void (p.spentCents =
          paid +
          p.changes.filter(({ status }) => status === 'approved').reduce((sum, c) => sum + c.amountCents, 0))
    );
    begin(project.id, at);
  }
  if (event === 'breached' && project.stage !== 'done') {
    editProject(project.id, (p) => void (p.stage = 'stopped'));
    log(project.id, 'The contractor left the site because an instalment was not paid', at);
  }
}

/* -------------------------------------------------------- works --------------------------------------------------- */

function planWorks(projectId: Id, at: Ms): void {
  const project = projectById(projectId);
  if (!project || (project.stage !== 'building' && project.stage !== 'inspection')) return;
  const next = project.tasks
    .flatMap(({ startAt, endAt, startedAt, doneAt }) => (doneAt ? [] : [startedAt ? endAt : startAt, endAt]))
    .filter((when) => when > at);
  const due = Math.min(...next, at + 21 * DAY);
  schedule(
    'property.works',
    { projectId },
    { at: Math.max(at + 60_000, due), key: `property:works:${projectId}` }
  );
}
onTask('property.works', ({ projectId }, { at }) => {
  work(projectId, at);
  planWorks(projectId, at);
});

const FINDS: Record<string, string[]> = {
  ground: ['soil', 'survey', 'title'],
  fitout: ['structure', 'visit'],
  pads: ['soil']
};

function work(projectId: Id, at: Ms): void {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  const bid = project?.bids.find(({ id }) => id === project.bidId);
  if (!project || !holding || !bid || project.stage !== 'building') return;
  payInstalments(project, at);
  let tasks = structuredClone(project.tasks) as WorkTask[];
  const lines: { at: Ms; text: string }[] = [];
  const changes: ChangeOrder[] = [];
  // Several tasks can begin and end between two looks after an absence: go on until nothing moves.
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (const task of tasks) {
      if (task.doneAt) continue;
      const free = task.after.every((id) => tasks.find((t) => t.id === id)?.doneAt);
      if (!task.startedAt && free && task.startAt <= at) {
        task.startedAt = task.startAt;
        moved = true;
        lines.push({ at: task.startAt, text: `${task.title} started` });
        for (const delay of trouble(project, holding, task, bid)) {
          task.delays.push(delay);
          lines.push({ at: delay.at, text: `${task.title}: ${delay.days} days later, ${delay.why}` });
        }
        const hidden = holding.listing.secret.faults.filter(
          ({ id, shows, costUsd }) =>
            costUsd > 0 && !holding.known.includes(id) && FINDS[task.id]?.includes(shows)
        );
        for (const fault of hidden) {
          changes.push({
            id: newId('change'),
            at: task.startAt + DAY,
            title: fault.text,
            reason: `Found during: ${task.title.toLowerCase()}`,
            amountCents: Math.round((fault.costUsd * 100 * (1 + bid.secret.greed)) / 10_000) * 10_000,
            days: fault.days,
            taskId: task.id,
            status: 'open'
          });
        }
        if (hidden.length) editHolding(holding.id, (h) => void h.known.push(...hidden.map(({ id }) => id)));
        break;
      }
      if (task.startedAt && task.endAt <= at) {
        const blocked =
          task.id === 'permit'
            ? permitProblem(projectId)
            : task.id === 'utility'
              ? utilityProblem(holding, project)
              : changesOpen(project, changes, task.id);
        if (blocked) {
          const days = Math.max(1, Math.ceil((at - task.endAt) / DAY) + 6);
          const same = task.delays.find(({ why }) => why === blocked);
          if (same) same.days += days;
          else {
            task.delays.push({ days, why: blocked, at: task.endAt });
            lines.push({ at: task.endAt, text: `${task.title}: ${blocked}` });
          }
        } else {
          task.doneAt = task.endAt;
          lines.push({ at: task.endAt, text: `${task.title} finished` });
        }
        moved = true;
        break;
      }
    }
    if (!moved) break;
    tasks = layOut(tasks, project.startedAt ?? at);
  }
  editProject(projectId, (p) => {
    p.tasks = tasks;
    p.log.push(...lines);
    p.changes.push(...changes);
  });
  if (holding.siteId)
    tryService('halls')?.adjust(
      holding.siteId,
      (site) => void (site.readyAt = Math.max(at, finishOf(tasks)))
    );
  for (const change of changes) announce(project, bid, change);
  if (tasks.every(({ doneAt }) => doneAt))
    inspect(projectId, Math.max(...tasks.map(({ doneAt = 0 }) => doneAt)));
  else if (rng(`${projectId}:talk:${Math.floor(at / (30 * DAY))}`).chance(0.5)) {
    const running = tasks.filter(({ startedAt, doneAt }) => startedAt && !doneAt);
    tryService('agency')?.stir({
      actorIds: [bid.actorId],
      about: `Your site "${project.name}" for ${playerName()}: running are ${running.map(({ title }) => title).join(', ') || 'no works, everybody waits'}; planned end ${dayOf(finishOf(tasks))}, promised was ${dayOf(project.promisedAt ?? at)}.`
    });
  }
}
/** Sickness, late trucks, rain. Drawn once per task from who they are and what the season is like there. */
function trouble(project: Project, holding: Holding, task: WorkTask, bid: Bid): WorkTask['delays'] {
  const r = rng(`${project.id}:trouble:${task.id}`);
  const found: WorkTask['delays'] = [];
  if (task.outside) {
    const { meanC } = tryService('locality')?.climate(holding.listing.place) ?? { meanC: 14 };
    const month = new Date(task.startAt).getUTCMonth();
    // Rainy seasons of the tropics are long; elsewhere winter stops concrete.
    const wet =
      meanC > 23 ? (month >= 4 && month <= 10 ? 0.16 : 0.06) : month <= 1 || month === 11 ? 0.2 : 0.09;
    const days = Math.round(task.days * wet * r.float(0.3, 1.9));
    if (days)
      found.push({
        days,
        why: meanC > 23 || (month > 1 && month < 11) ? 'rain' : 'frost and rain',
        at: task.startAt
      });
  }
  if (task.trade === 'supply' && r.chance(0.4))
    found.push({
      days: Math.round(task.days * r.float(0.08, 0.35)),
      why: 'the factory is late',
      at: task.startAt
    });
  if (['civil', 'electrical', 'mechanical'].includes(task.trade) && r.chance(0.55 - bid.secret.care * 0.45))
    found.push({
      days: Math.max(1, Math.round(task.days * r.float(0.1, 0.45))),
      why: 'too few people on site',
      at: task.startAt
    });
  if (task.trade === 'fibre' && r.chance(0.45))
    found.push({
      days: r.int(7, 45),
      why: 'the carrier waits for the permit to open the road',
      at: task.startAt
    });
  if (task.trade === 'testing' && r.chance(0.5 - bid.secret.care * 0.4))
    found.push({ days: r.int(3, 12), why: 'a load test failed and is repeated', at: task.startAt });
  return found;
}
const permitProblem = (projectId: Id): string | undefined => {
  const permit = projectById(projectId)?.permit;
  return permit?.status === 'granted'
    ? undefined
    : permit?.status === 'refused'
      ? 'the town refused the permit'
      : 'the town has not decided';
};
const utilityProblem = (holding: Holding, { design }: Project): string | undefined => {
  const now = holdingById(holding.id)?.grid ?? holding.grid;
  if (now.contractKw >= design.meterKw) return undefined;
  return now.studies.some(({ status }) => status === 'accepted')
    ? 'the utility is not ready'
    : 'nobody has ordered the power yet';
};
const changesOpen = (project: Project, fresh: ChangeOrder[], taskId: string): string | undefined =>
  [...project.changes, ...fresh].some((c) => c.taskId === taskId && c.status === 'open') ? WAITED : undefined;

function payInstalments({ agreementId, payWith }: Project, at: Ms): void {
  const agreement = agreementId ? getAgreement(agreementId) : undefined;
  if (agreement?.status !== 'signed' || !payWith) return;
  for (const duty of agreement.obligations)
    if (duty.by === 'player' && duty.status !== 'met' && duty.dueAt && duty.dueAt <= at)
      payObligation(agreement.id, duty.id, payWith, at);
}
export function payProjects(at: Ms): void {
  for (const project of Object.values(property.get().projects))
    if (['building', 'inspection', 'defects', 'done'].includes(project.stage)) payInstalments(project, at);
}

function announce(project: Project, bid: Bid, change: ChangeOrder): void {
  void letter(bid.actorId, {
    subject: `Change order: ${project.name}`,
    facts: `${change.reason}. ${change.title}. ${bid.firm} asks for ${usd(change.amountCents)} and ${change.days} more days. The work on it stands still until ${playerName()} approves or refuses it.`,
    at: change.at
  });
}
const WAITED = 'a change order waits for an answer';
export function decideChange(projectId: Id, changeId: Id, approve: boolean, source: PaySource): Result {
  const project = projectById(projectId);
  const change = project?.changes.find(({ id }) => id === changeId);
  if (!project || change?.status !== 'open') return no('This change order is closed.');
  if (approve) {
    const paid = pay({
      source,
      amountCents: change.amountCents,
      merchant: project.bids.find(({ id }) => id === project.bidId)?.firm ?? 'Contractor',
      memo: `Change order: ${change.title}`,
      category: 'hardware'
    });
    if (!paid.ok) return paid;
  }
  const at = clock.now();
  const waited = Math.max(0, Math.round((at - change.at) / DAY) - 3);
  editProject(projectId, (p) => {
    const target = p.changes.find(({ id }) => id === changeId);
    if (!target) return;
    target.status = approve ? 'approved' : 'refused';
    target.decidedAt = at;
    if (approve) p.spentCents += target.amountCents;
    else if (target.taskId && FINDS[target.taskId])
      p.defects.push({ id: newId('defect'), text: target.title, serious: true });
    const task = p.tasks.find(({ id }) => id === target.taskId);
    if (task && !task.doneAt) {
      // The site stood still once, however many answers it waited for.
      const counted = task.delays
        .filter(({ why }) => why === WAITED)
        .reduce((sum, { days }) => sum + days, 0);
      if (waited > counted) task.delays.push({ days: waited - counted, why: WAITED, at });
      if (approve) task.delays.push({ days: target.days, why: 'change order', at });
    }
    p.tasks = layOut(p.tasks, p.startedAt ?? at);
    p.log.push({ at, text: `Change order ${approve ? 'approved' : 'refused'}: ${target.title}` });
  });
  planWorks(projectId, at);
  return ok;
}

/** Real storms reach the building site too. */
export function hazardHits(hazard: Hazard): void {
  const weather = ['hurricane', 'storm', 'flood', 'winter_storm', 'heatwave'].includes(hazard.kind);
  if (!weather || !hazard.regionId) return;
  const at = hazard.startsAt;
  for (const project of Object.values(property.get().projects)) {
    const site = project.siteId ? tryService('datacenter')?.site(project.siteId) : undefined;
    if (project.stage !== 'building' || site?.regionId !== hazard.regionId) continue;
    const days = { minor: 1, moderate: 3, severe: 8, extreme: 20 }[hazard.severity];
    editProject(project.id, (p) => {
      for (const task of p.tasks)
        if (task.outside && task.startedAt && !task.doneAt) task.delays.push({ days, why: hazard.title, at });
      p.tasks = layOut(p.tasks, p.startedAt ?? at);
      p.log.push({
        at,
        text: `${hazard.title}: work outside stopped for ${days} ${days === 1 ? 'day' : 'days'}`
      });
    });
    planWorks(project.id, clock.now());
  }
}
/** Thieves were on the site. The builder has to buy it again and somebody has to put it in again. */
export function robbed(projectId: Id, { what, days, at }: { what: string; days: number; at: Ms }): void {
  const project = projectById(projectId);
  if (project?.stage !== 'building') return;
  editProject(projectId, (p) => {
    const open = p.tasks.filter(({ startedAt, doneAt }) => startedAt && !doneAt);
    const task =
      open.find(({ trade }) => trade === 'electrical') ?? open[0] ?? p.tasks.find(({ doneAt }) => !doneAt);
    if (!task) return;
    task.delays.push({ days, why: `${what} was stolen from the site`, at });
    p.tasks = layOut(p.tasks, p.startedAt ?? at);
    p.log.push({ at, text: `Stolen in the night: ${what}. ${task.title} ${days} days later` });
  });
  planWorks(projectId, clock.now());
  const bid = project.bids.find(({ id }) => id === project.bidId);
  if (bid)
    void letter(bid.actorId, {
      subject: `Theft on site: ${project.name}`,
      facts: `In the night thieves took ${what} from the site "${project.name}". The crew found it in the morning. It has to be ordered again and put in again: ${days} days. The builder's insurance pays for the material, not for the lost time. Guards at night cost extra and were ${project.plan.security === 'guards' ? 'there, and saw nothing' : 'not ordered'}.`,
      at: at + 8 * HOUR
    });
}
onEnergised((holdingId, at) => {
  const holding = holdingById(holdingId);
  const project = projectById(holding?.projectId ?? '');
  if (!project || project.stage !== 'building') return;
  editProject(project.id, (p) => {
    const task = p.tasks.find(({ id }) => id === 'utility');
    if (!task || task.doneAt || holding!.grid.contractKw < p.design.meterKw) return;
    task.startedAt ??= p.startedAt ?? at;
    task.doneAt = at;
    task.endAt = at;
    p.tasks = layOut(p.tasks, p.startedAt ?? at);
    p.log.push({ at, text: 'The utility connected the building' });
  });
  planWorks(project.id, at);
});

/* ------------------------------------------------------- handover ------------------------------------------------- */

const SMALL = [
  'Doors of two racks rows jam',
  'Cable trays without earthing in one corner',
  'Labels on the breakers do not match the plan',
  'A pump is louder than ordered',
  'Paint missing in the switch room',
  'One camera looks at a wall',
  'Drain of the cooling units runs slowly'
];
const SERIOUS = [
  'One generator does not start under load',
  'The fire dampers do not close',
  'A UPS module drops out at 80 % load',
  'Leak in the main cooling pipe',
  'The emergency stop is not wired'
];
function inspect(projectId: Id, at: Ms): void {
  const project = projectById(projectId);
  const bid = project?.bids.find(({ id }) => id === project.bidId);
  if (!project || !bid || project.stage !== 'building') return;
  const r = rng(`${projectId}:inspection`);
  const defects = [
    ...r
      .sample(SMALL, Math.round((1 - bid.secret.care) * 6) + 1)
      .map((text) => ({ id: newId('defect'), text, serious: false })),
    ...(r.chance(1.05 - bid.secret.care)
      ? [
          {
            id: newId('defect'),
            text: r.pick(project.design.generators.units ? SERIOUS : SERIOUS.slice(1)),
            serious: true
          }
        ]
      : [])
  ].map((defect) => ({ ...defect, fixBy: at + (defect.serious ? r.int(6, 20) : r.int(14, 50)) * DAY }));
  editProject(projectId, (p) => {
    p.stage = 'defects';
    p.defects = [...p.defects.map((d) => ({ ...d, fixBy: d.fixBy ?? at + 25 * DAY })), ...defects];
    p.log.push({
      at,
      text: `Inspection: ${p.defects.length} defects, ${p.defects.filter(({ serious }) => serious).length} of them serious`
    });
  });
  const all = projectById(projectId)?.defects ?? [];
  void letter(bid.actorId, {
    subject: `${project.name} is ready for handover`,
    facts: `The works at ${project.name} are finished. The inspection noted: ${all.map(({ text, serious }) => `${text}${serious ? ' (serious)' : ''}`).join('; ')}. ${all.some(({ serious }) => serious) ? `Serious defects are fixed by ${dayOf(Math.max(...all.filter(({ serious }) => serious).map(({ fixBy = at }) => fixBy)))}; until then nobody may move in.` : 'You can take the hall over now.'}`,
    at
  });
}
export const openDefects = (project: Project, at: Ms = clock.now()): Project['defects'] =>
  project.defects.filter(({ fixed, fixBy = Infinity }) => !fixed && fixBy > at);

export function handover(projectId: Id): Result {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (!project || !holding?.siteId || project.stage !== 'defects') return no('The works are not finished.');
  const at = clock.now();
  const serious = openDefects(project, at).filter(({ serious: bad }) => bad);
  if (serious.length) return no(`${serious[0].text}. It is fixed by ${dayOf(serious[0].fixBy ?? at)}.`);
  editProject(projectId, (p) => {
    p.stage = 'done';
    p.doneAt = at;
    p.log.push({ at, text: 'Handed over' });
  });
  // What was known is part of the works, except for what the player refused to pay.
  const left = project.changes.filter(({ status }) => status === 'refused').map(({ title }) => title);
  editHolding(
    holding.id,
    (h) =>
      void (h.repaired = h.listing.secret.faults
        .filter(({ id, text }) => h.known.includes(id) && !left.includes(text))
        .map(({ id }) => id))
  );
  tryService('halls')?.open(holding.siteId, at);
  planMeasure(holding.id, at);
  planTenant(holding.id, at);
  planCooler(holding.id, project.design.coolers.units, at);
  record({
    text: `${currentCompany()?.name ?? playerName()} opened a data hall of ${project.design.itKw} kW at ${fullAddress(holding.listing)}.`,
    public: true,
    weight: 0.7,
    at
  });
  return ok;
}

/** 0.35 % of the works, as many towns charge. */
export const permitFeeCents = ({ design: { totalUsd } }: Project): Cents =>
  Math.round((900 + totalUsd * 0.0035) * 100);
export function filePermit(projectId: Id, source: PaySource): Result {
  const project = projectById(projectId);
  const holding = holdingById(project?.holdingId ?? '');
  if (!project || !holding) return no('Not found.');
  if (project.permit && project.permit.status !== 'refused') return no('The application is with the town.');
  const paid = pay({
    source,
    amountCents: permitFeeCents(project),
    merchant: tryService('locality')?.townHall(holding.listing.place).name ?? 'Building department',
    memo: `Permit: ${project.name}`,
    category: 'fees'
  });
  if (!paid.ok) return paid;
  fileTown(projectId, clock.now());
  return ok;
}

export const defaultPlan = (holding: Holding): HallPlan => firstPlan(holding);
export const design = designHall;

/* ------------------------------------------------- what contractors can do ---------------------------------------- */

export function builderPowers(actor: Actor): Power[] {
  const mine = Object.values(property.get().projects).flatMap((project) => {
    const bid = project.bids.find(
      (b) => b.actorId === actor.id && (b.status === 'open' || b.status === 'chosen')
    );
    return bid && project.stage !== 'done' && project.stage !== 'stopped' ? [{ project, bid }] : [];
  });
  const last = mine.at(-1);
  if (!last) return [];
  const { project, bid } = last;
  if (bid.status === 'open' && project.stage === 'bidding') {
    const floor = Math.round(bid.amountCents * (1 - bid.secret.slack));
    return [
      {
        id: 'lower_bid',
        what: `lower your bid of ${usd(bid.amountCents)} for "${project.name}". amount: the new price in dollars; below ${usd(floor)} you lose money, which you say only if pressed.`,
        weight: 0.35,
        when: 'talk',
        allow: ({ amount = 0 }) =>
          amount * 100 >= floor && amount * 100 <= bid.amountCents ? true : 'you would lose money on it',
        run: ({ amount = 0 }) => {
          editProject(project.id, (p) => {
            const target = p.bids.find(({ id }) => id === bid.id);
            if (target && p.stage === 'bidding') target.amountCents = Math.round(amount * 100);
          });
          return `${bid.firm} lowered its bid for ${project.name} to ${usd(Math.round(amount * 100))}.`;
        }
      },
      {
        id: 'withdraw_bid',
        what: `withdraw your bid for "${project.name}" because you do not want this job.`,
        weight: 0.4,
        run: () => {
          editProject(project.id, (p) => {
            const target = p.bids.find(({ id }) => id === bid.id);
            if (target) target.status = 'withdrawn';
          });
          return `${bid.firm} withdrew its bid for ${project.name}.`;
        }
      }
    ];
  }
  if (project.stage !== 'building') return [];
  const running = project.tasks.filter(({ startedAt, doneAt }) => startedAt && !doneAt);
  const slow = running.find(({ critical }) => critical) ?? running[0];
  if (!slow) return [];
  return [
    {
      id: 'propose_change',
      what: `send a change order for "${project.name}". amount: dollars, at most ${usd(Math.round(bid.amountCents * 0.06))}. text: what for, one sentence, something that belongs to "${slow.title}".`,
      weight: 0.35,
      allow: ({ amount = 0, text }) =>
        project.changes.some(({ status }) => status === 'open')
          ? 'one is still waiting for an answer'
          : amount > 0 && amount * 100 <= bid.amountCents * 0.06 && text
            ? true
            : 'too much',
      run: ({ amount = 0, text = '' }, moment) => {
        const change: ChangeOrder = {
          id: newId('change'),
          at: moment?.at ?? clock.now(),
          title: text.slice(0, 160),
          reason: `During: ${slow.title.toLowerCase()}`,
          amountCents: Math.round(amount * 100),
          days: 2,
          taskId: undefined,
          status: 'open'
        };
        editProject(project.id, (p) => void p.changes.push(change));
        return `${bid.firm} asked ${playerName()} for ${usd(change.amountCents)} more: ${change.title}`;
      }
    },
    {
      id: 'work_faster',
      what: `put more people on "${slow.title}" for "${project.name}", which has ${Math.round(daysOf(slow))} days. amount: how many days earlier, at most ${Math.max(1, Math.floor(slow.days * 0.2))}. Only if the player convinced you or paid for it.`,
      weight: 0.3,
      when: 'talk',
      allow: ({ amount = 0 }) =>
        ['supply', 'permit', 'utility', 'fibre'].includes(slow.trade)
          ? 'that is not in your hands'
          : amount > 0 && amount <= Math.max(1, slow.days * 0.2)
            ? true
            : 'impossible',
      run: ({ amount = 1 }) => {
        editProject(project.id, (p) => {
          p.tasks
            .find(({ id }) => id === slow.id)
            ?.delays.push({ days: -Math.round(amount), why: 'more people', at: clock.now() });
          p.tasks = layOut(p.tasks, p.startedAt ?? clock.now());
        });
        planWorks(project.id, clock.now());
        return `${bid.firm} will finish "${slow.title}" ${Math.round(amount)} days earlier.`;
      }
    },
    {
      id: 'report_delay',
      what: `take people off "${project.name}" or admit a problem: "${slow.title}" takes longer. amount: days, 1 to 14. text: the reason.`,
      weight: 0.35,
      allow: ({ amount = 0 }) => (amount >= 1 && amount <= 14 ? true : 'not believable'),
      run: ({ amount = 3, text = '' }, moment) => {
        editProject(project.id, (p) => {
          p.tasks
            .find(({ id }) => id === slow.id)
            ?.delays.push({
              days: Math.round(amount),
              why: text.slice(0, 120) || 'the crew is on another site',
              at: moment?.at ?? clock.now()
            });
          p.tasks = layOut(p.tasks, p.startedAt ?? clock.now());
        });
        planWorks(project.id, clock.now());
        return `"${slow.title}" at ${project.name} takes ${Math.round(amount)} days longer: ${text}`;
      }
    }
  ];
}
export function stopWorks(projectId: Id, why: string, at: Ms): void {
  const project = projectById(projectId);
  if (!project || project.stage === 'done') return;
  editProject(projectId, (p) => {
    for (const task of p.tasks) if (task.startedAt && !task.doneAt) task.delays.push({ days: 21, why, at });
    p.tasks = layOut(p.tasks, p.startedAt ?? at);
    p.log.push({ at, text: why });
  });
  planWorks(projectId, at);
}
