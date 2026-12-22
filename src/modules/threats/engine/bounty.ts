import { z } from 'zod';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { brain, brainAvailable } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { getActor, noteAbout } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { crewOf, openingOf, openings, threats } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { OpeningKind } from '@/contracts/security';

/* The player's bug bounty program on HackerOne. Reports come from people who found something, or say so. */

export const STATES = [
  'new',
  'triaged',
  'needs-more-info',
  'resolved',
  'informative',
  'duplicate',
  'not-applicable',
  'spam'
] as const;
export type ReportState = (typeof STATES)[number];
export const isClosed = (state: ReportState): boolean =>
  !['new', 'triaged', 'needs-more-info'].includes(state);

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export type Activity =
  | { id: Id; at: Ms; by: 'player' | Id; kind: 'comment'; text: string }
  | { id: Id; at: Ms; by: 'player' | Id; kind: 'state'; state: ReportState; text?: string }
  | { id: Id; at: Ms; by: 'player' | Id; kind: 'severity'; severity: Severity }
  | { id: Id; at: Ms; by: 'player' | Id; kind: 'bounty'; cents: Cents; bonusCents: Cents; text?: string };

export interface Report {
  id: Id;
  /** The number on HackerOne. */
  number: number;
  title: string;
  /** Markdown. */
  body: string;
  actorId: Id;
  at: Ms;
  state: ReportState;
  severity: Severity | 'none';
  asset: string;
  weakness: string;
  /** What is really open, when the report is about something that is. */
  openingId?: Id;
  bountyCents: Cents;
  readAt?: Ms;
  activity: Activity[];
}

export interface Asset {
  id: Id;
  name: string;
  type: 'Domain' | 'Wildcard' | 'API' | 'Source code' | 'Other';
  maxSeverity: Severity;
  bounty: boolean;
  inScope: boolean;
  updatedAt: Ms;
}

export interface Program {
  handle: string;
  name: string;
  launchedAt: Ms;
  open: boolean;
  guidelines: string;
  updatedAt: Ms;
  /** Highest reward per severity; 0 when only thanks are offered. */
  table: Record<Severity, Cents>;
  assets: Asset[];
  method: PaySource | null;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.hunter': { reportId: Id };
  }
}

export const bounty = createSlice('hackerone', () => ({
  program: null as Program | null,
  reports: {} as Record<Id, Report>
}));

export const program = (): Program | null => bounty.get().program;
export const reportByNumber = (number: number): Report | undefined =>
  Object.values(bounty.get().reports).find((report) => report.number === number);

const edit = (id: Id, change: (report: Report) => void): void =>
  bounty.set((s) => {
    if (s.reports[id]) change(s.reports[id]);
  });

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'program';

export function launch(input: {
  name: string;
  assets: string[];
  table: Record<Severity, Cents>;
  method: PaySource | null;
}): void {
  const now = clock.now();
  bounty.set((s) => {
    s.program = {
      handle: slug(input.name),
      name: input.name.trim(),
      launchedAt: now,
      open: true,
      updatedAt: now,
      guidelines: `## Response targets\n\n${input.name.trim()} will make a best effort to respond to every report and to keep you informed about our progress.\n\n## Program rules\n\n- Please provide detailed reports with reproducible steps.\n- Submit one vulnerability per report.\n- When duplicates occur, we only award the first report that was received.\n- Only interact with accounts you own or with explicit permission of the account holder.`,
      table: input.table,
      assets: input.assets.map((name) => makeAsset(name, now)),
      method: input.method
    };
  });
}

export const makeAsset = (name: string, at: Ms): Asset => ({
  id: newId('asset'),
  name: name
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, ''),
  type: name.includes('*') ? 'Wildcard' : /github|huggingface/.test(name) ? 'Source code' : 'Domain',
  maxSeverity: 'critical',
  bounty: true,
  inScope: true,
  updatedAt: at
});

export const editProgram = (change: (program: Program) => void): void =>
  bounty.set((s) => {
    if (!s.program) return;
    change(s.program);
    s.program.updatedAt = clock.now();
  });

/* ------------------------------------------------------ hunters --------------------------------------------------- */

const SEVERITY: Partial<Record<OpeningKind, Severity>> = {
  leaked_key: 'critical',
  open_data: 'high',
  open_ssh: 'high',
  open_notebook: 'critical',
  unlimited_cards: 'medium',
  unshielded_site: 'low',
  domain_lapsing: 'low'
};
const WEAKNESS: Partial<Record<OpeningKind, string>> = {
  leaked_key: 'Use of Hard-coded Credentials',
  open_data: 'Improper Access Control - Generic',
  open_ssh: 'Improper Restriction of Authentication Attempts',
  open_notebook: 'Missing Authentication for Critical Function',
  unlimited_cards: 'Business Logic Errors',
  unshielded_site: 'Allocation of Resources Without Limits or Throttling',
  domain_lapsing: 'Misconfiguration'
};

/** What an honest finder could see from outside and has not been reported yet. */
export const reportable = (): { id: Id; what: string; where: string; kind: OpeningKind }[] => {
  const told = new Set(Object.values(bounty.get().reports).map(({ openingId }) => openingId));
  return openings().filter(({ kind, id }) => SEVERITY[kind] && !told.has(id));
};

export function submit(input: {
  actorId: Id;
  title: string;
  body: string;
  openingId?: Id;
  at: Ms;
}): Report | null {
  const active = program();
  if (!active?.open) return null;
  const { actorId, title, body, openingId, at } = input;
  const found = openingId ? openingOf(openingId) : undefined;
  const same = Object.values(bounty.get().reports).filter((r) => r.actorId === actorId);
  if (same.length > 12) return null;
  const id = newId('rep');
  const report: Report = {
    id,
    // HackerOne numbers its reports across all programs; the last ones of 2026 are above three and a half million.
    number: 3_500_000 + Math.floor((at - Date.UTC(2026, 0, 1)) / (HOUR / 6)) + (hash(id) % 6),
    title: title.slice(0, 150),
    body,
    actorId,
    at,
    state: 'new',
    severity: found ? (SEVERITY[found.kind] ?? 'low') : 'none',
    asset:
      active.assets
        .filter(({ name }) => `${found?.where ?? ''} ${title} ${body}`.includes(name.replace('*.', '')))
        .sort((a, b) => b.name.replace('*.', '').length - a.name.replace('*.', '').length)[0]?.name ?? 'None',
    weakness: (found && WEAKNESS[found.kind]) ?? 'Violation of Secure Design Principles',
    openingId: found?.id,
    bountyCents: 0,
    activity: []
  };
  bounty.set((s) => void (s.reports[id] = report));
  const who = getActor(actorId)?.name ?? 'A hacker';
  deliverEmail({
    from: { name: `${active.name} (via HackerOne)`, email: 'no-reply@hackerone.com' },
    brand: 'hackerone',
    subject: `[New report] #${report.number} ${report.title}`,
    text: `${who} submitted a report to ${active.name}.\n\n#${report.number}: ${report.title}\nSeverity: ${report.severity}\nAsset: ${report.asset}\n\nView report: https://hackerone.com/reports/${report.number}`,
    category: 'updates',
    at
  });
  return report;
}

const HUNTER = `You voice one hacker on HackerOne who sent a report to a small company's program and reads what the program did with it. React the way that person would: many just say thanks, some argue about severity or money, some push for disclosure, some never answer. Never explain how to attack anything. Return messages: none to two comments in their voice.`;

/** The hacker reads what the program did, when they are at their desk. */
function wakeHunter(reportId: Id): void {
  const report = bounty.get().reports[reportId];
  const activity = getActor(report?.actorId ?? '')?.traits.activity ?? 0.5;
  schedule(
    'threats.hunter',
    { reportId },
    {
      in: Math.round((chaos.float(0.05, 1) * 9 * HOUR) / clamp(activity + 0.3, 0.3, 1.3)),
      key: `threats.hunter:${reportId}`
    }
  );
}

export function comment(reportId: Id, text: string): void {
  if (!text.trim()) return;
  edit(
    reportId,
    (r) =>
      void r.activity.push({
        id: newId('act'),
        at: clock.now(),
        by: 'player',
        kind: 'comment',
        text: text.trim()
      })
  );
  wakeHunter(reportId);
}

export function setState(reportId: Id, state: ReportState, text?: string): void {
  const report = bounty.get().reports[reportId];
  if (!report || report.state === state) return;
  edit(reportId, (r) => {
    r.state = state;
    r.activity.push({
      id: newId('act'),
      at: clock.now(),
      by: 'player',
      kind: 'state',
      state,
      text: text?.trim() || undefined
    });
  });
  // Being told that something real is nothing is remembered.
  const real = !!report.openingId && !!openingOf(report.openingId);
  if (real && ['informative', 'not-applicable', 'spam'].includes(state))
    noteAbout(
      report.actorId,
      `${playerName()} closed my report "${report.title}" as ${state}, although the hole was still open.`,
      -18
    );
  else if (state === 'resolved')
    noteAbout(report.actorId, `${playerName()} fixed what I reported: "${report.title}".`, 6);
  wakeHunter(reportId);
}

export function setSeverity(reportId: Id, severity: Severity): void {
  edit(reportId, (r) => {
    if (r.severity === severity) return;
    r.severity = severity;
    r.activity.push({ id: newId('act'), at: clock.now(), by: 'player', kind: 'severity', severity });
  });
}

/** HackerOne takes a fifth on top of what the hacker gets. */
export const FEE = 0.2;

export function award(
  reportId: Id,
  cents: Cents,
  bonusCents: Cents,
  text = ''
): { ok: boolean; message?: string } {
  const report = bounty.get().reports[reportId];
  const active = program();
  if (!report || !active) return { ok: false, message: 'This report does not exist.' };
  if (!active.method)
    return { ok: false, message: 'Add a payment method under Billing before you award a bounty.' };
  const total = cents + bonusCents;
  if (!(total > 0)) return { ok: false, message: 'Enter an amount.' };
  const paid = charge({
    source: active.method,
    amountCents: Math.round(total * (1 + FEE)),
    merchant: 'HackerOne',
    memo: `Bounty #${report.number}`,
    category: 'software',
    ref: `hackerone:${report.id}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  edit(reportId, (r) => {
    r.bountyCents += total;
    r.activity.push({
      id: newId('act'),
      at: clock.now(),
      by: 'player',
      kind: 'bounty',
      cents,
      bonusCents,
      text: text.trim() || undefined
    });
  });
  threats.set((s) => {
    if (s.crews[report.actorId]) s.crews[report.actorId].earnedCents += total;
  });
  noteAbout(
    report.actorId,
    `${playerName()} paid me ${usd(total)} for "${report.title}".`,
    clamp(total / 2500, 3, 30)
  );
  wakeHunter(reportId);
  return { ok: true };
}

export function markRead(reportId: Id): void {
  if (!bounty.get().reports[reportId]?.readAt) edit(reportId, (r) => void (r.readAt = clock.now()));
}

export function lineOf(a: Activity, name: string): string {
  const who = a.by === 'player' ? 'program' : name;
  if (a.kind === 'comment') return `${who}: ${quoted(a.text)}`;
  if (a.kind === 'state')
    return `${who} changed the status to ${a.state}${a.text ? `: ${quoted(a.text)}` : ''}`;
  if (a.kind === 'severity') return `${who} set the severity to ${a.severity}`;
  return `${who} awarded ${usd(a.cents + a.bonusCents)}${a.text ? `: ${quoted(a.text)}` : ''}`;
}

export function startBounty(): (() => void)[] {
  return [
    onTask('threats.hunter', async ({ reportId }, task) => {
      const report = bounty.get().reports[reportId];
      const actor = getActor(report?.actorId ?? '');
      if (!report || !actor || clock.now() - task.at > 10 * DAY) return;
      if (!brainAvailable('react')) return { retryIn: 2 * HOUR };
      const crew = crewOf(actor.id);
      const still = report.openingId ? !!openingOf(report.openingId) : false;
      const { messages } = await brain.json({
        task: 'threats.hunter',
        lane: 'react',
        system: HUNTER,
        prompt: [
          `<you>\n${oneLine(actor.name)}, ${crew?.role === 'beggar' ? 'sends weak reports to many programs and begs for rewards' : 'finds real holes'}. ${oneLine(crew?.motive ?? '')}\nVoice: ${oneLine(actor.voice)}\nFeeling about the program: ${Math.round(actor.relation.sentiment)} of 100.\n</you>`,
          `<report program="${oneLine(program()?.name ?? '')}" severity="${report.severity}" state="${report.state}">\n${oneLine(report.title)}\n${quoted(report.body.slice(0, 900))}\n</report>`,
          `<since>\n${report.activity
            .slice(-10)
            .map((a) => lineOf(a, actor.name))
            .join('\n')}\n</since>`,
          `Rewards on the page, at most: ${SEVERITIES.map((s) => `${s} ${usd(program()?.table[s] ?? 0)}`).join(', ')}.`,
          report.openingId
            ? still
              ? 'You checked again: it is still there.'
              : 'You checked again: it is gone.'
            : 'You know there was not much to it.'
        ].join('\n'),
        schema: z.object({ messages: z.array(z.string()) }),
        maxTokens: 400
      });
      const texts = messages
        .map((m) => m.trim())
        .filter(Boolean)
        .slice(0, 2);
      if (!texts.length) return;
      edit(reportId, (r) => {
        for (const text of texts)
          r.activity.push({
            id: newId('act'),
            at: task.at,
            by: actor.id,
            kind: 'comment',
            text: text.slice(0, 1500)
          });
      });
      deliverEmail({
        from: { name: `${actor.name} (via HackerOne)`, email: 'no-reply@hackerone.com' },
        brand: 'hackerone',
        subject: `Re: #${report.number}: ${report.title}`,
        text: `${actor.name} posted a comment.\n\n${texts.join('\n\n')}\n\nView report: https://hackerone.com/reports/${report.number}`,
        category: 'updates',
        threadId: `h1:${report.id}`,
        at: task.at
      });
    })
  ];
}
