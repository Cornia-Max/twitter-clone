import { clock, DAY, MINUTE, WEEK } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { publishHeadline } from '@/world/headlines';
import { findOrg, orgActor } from '@/world/orgs';
import { labEntry } from './race/labs';
import type { Id, Ms } from '@/contracts/common';

/** The services whose machines can fail, and what their status pages list. */
export interface StatusPage {
  host: string;
  labId: Id;
  name: string;
  components: string[];
  /** Failures a week, all sizes. */
  perWeek: number;
}

export const PAGES: StatusPage[] = [
  {
    host: 'status.claude.com',
    labId: 'anthropic',
    name: 'Claude',
    components: [
      'claude.ai',
      'Claude Console (platform.claude.com)',
      'Claude API (api.anthropic.com)',
      'Claude Code',
      'Claude Cowork'
    ],
    perWeek: 1.6
  },
  {
    host: 'status.openai.com',
    labId: 'openai',
    name: 'OpenAI',
    components: ['ChatGPT', 'APIs', 'Codex', 'Images', 'Login'],
    perWeek: 1.6
  },
  {
    host: 'aistudio.google.com/status',
    labId: 'google',
    name: 'Google AI Studio and Gemini API',
    components: ['Gemini app', 'Gemini API', 'Google AI Studio'],
    perWeek: 0.7
  },
  {
    host: 'status.x.ai',
    labId: 'xai',
    name: 'xAI',
    components: ['Grok', 'xAI API'],
    perWeek: 1
  }
];

export type Impact = 'minor' | 'major' | 'critical';
export type Stage = 'investigating' | 'identified' | 'monitoring' | 'resolved';
export interface Incident {
  id: Id;
  page: string;
  labId: Id;
  title: string;
  impact: Impact;
  components: string[];
  from: Ms;
  to: Ms;
  /** Share of requests that fail while it lasts. */
  failing: number;
  updates: { at: Ms; stage: Stage; text: string }[];
}

/** What people wrote about failures: explanations afterwards, and failures a lab brought on itself. */
export const statusBook = createSlice(
  'ailabs_status',
  () => ({
    since: 0 as Ms,
    notes: {} as Record<Id, { at: Ms; text: string }>,
    announced: [] as Id[],
    /** Something went wrong because of what somebody did, not by chance. */
    caused: [] as Incident[]
  }),
  { compact: (s) => ({ ...s, announced: s.announced.slice(-80), caused: s.caused.slice(-40) }) }
);

const CAUSES = [
  'a bad configuration change',
  'a capacity shortfall in one region',
  'a failing network device',
  'an overloaded database',
  'a faulty deployment',
  'expired credentials of an internal service'
];

const poisson = (mean: number, roll: number): number => {
  let k = 0;
  let p = Math.exp(-mean);
  let sum = p;
  while (roll > sum && k < 12) {
    k++;
    p *= mean / k;
    sum += p;
  }
  return k;
};

/** What broke in one week. A law of nature: the same week always had the same failures. */
export function failuresIn(page: StatusPage, week: number): Incident[] {
  const dice = rng(hash(`${page.host}:${week}`));
  return Array.from({ length: poisson(page.perWeek, dice.next()) }, (_, i) => {
    const size = dice.next();
    const impact: Impact = size > 0.97 ? 'critical' : size > 0.78 ? 'major' : 'minor';
    const minutes = clamp(Math.exp(dice.gauss(impact === 'minor' ? 3.7 : 4.4, 0.7)), 9, 9 * 60);
    const from = Math.round(week * WEEK + dice.next() * WEEK);
    const to = from + minutes * MINUTE;
    const components =
      impact === 'critical'
        ? page.components.slice(0, 3)
        : dice.sample(page.components, impact === 'major' ? 2 : 1);
    const cause = dice.pick(CAUSES);
    const title =
      impact === 'critical'
        ? `${page.name} is unavailable`
        : dice.chance(0.6)
          ? `Elevated errors on ${components[0]}`
          : `Degraded performance on ${components[0]}`;
    const at = (share: number): Ms => Math.round(from + (to - from) * share);
    return {
      id: `${page.labId}-${week}-${i}`,
      page: page.host,
      labId: page.labId,
      title,
      impact,
      components,
      from,
      to,
      failing:
        impact === 'critical' ? 0.97 : impact === 'major' ? dice.float(0.35, 0.6) : dice.float(0.05, 0.18),
      updates: [
        { at: at(0.12), stage: 'investigating', text: 'We are currently investigating this issue.' },
        {
          at: at(0.45),
          stage: 'identified',
          text: `We have identified ${cause} as the cause and a fix is being implemented.`
        },
        {
          at: at(0.8),
          stage: 'monitoring',
          text: 'A fix has been implemented and we are monitoring the results.'
        },
        { at: to, stage: 'resolved', text: 'This incident has been resolved.' }
      ]
    };
  });
}

/** Everything that happened on a page since this world exists, newest first. Never more than what is over or running. */
export function incidentsOf(host: string, days = 90, now: Ms = clock.now()): Incident[] {
  const page = PAGES.find((entry) => entry.host === host);
  const { since, caused, notes } = statusBook.get();
  if (!page || !since) return [];
  const start = Math.max(since, now - days * DAY);
  const weeks = Array.from(
    { length: Math.floor(now / WEEK) - Math.floor(start / WEEK) + 1 },
    (_, i) => Math.floor(start / WEEK) + i
  );
  return [
    ...weeks.flatMap((week) => failuresIn(page, week)),
    ...caused.filter((entry) => entry.page === host)
  ]
    .filter(({ from }) => from >= start && from <= now)
    .map((incident) => ({
      ...incident,
      updates: [
        ...incident.updates.filter(({ at }) => at <= now),
        ...(notes[incident.id] ? [{ ...notes[incident.id], stage: 'resolved' as const }] : [])
      ].reverse()
    }))
    .sort((a, b) => b.from - a.from);
}

/** What is broken at a lab right now, worst first. `component` narrows it down. */
export function troubleAt(labId: Id, component?: RegExp, now: Ms = clock.now()): Incident | undefined {
  const page = PAGES.find((entry) => entry.labId === labId);
  if (!page) return undefined;
  return incidentsOf(page.host, 2, now)
    .filter(
      ({ from, to, components }) =>
        from <= now && now < to && (!component || components.some((c) => component.test(c)))
    )
    .sort((a, b) => b.failing - a.failing)[0];
}

export const noteOn = (incidentId: Id, text: string, at: Ms): void =>
  statusBook.set((s) => void (s.notes[incidentId] = { at, text }));

/** Failures big enough to be noticed become news, once, a few minutes after they began. */
export function announceTrouble(now: Ms = clock.now()): void {
  for (const page of PAGES)
    for (const incident of incidentsOf(page.host, 2, now)) {
      const minutes = Math.round((Math.min(now, incident.to) - incident.from) / MINUTE);
      if (incident.impact === 'minor' || minutes < 12 || statusBook.get().announced.includes(incident.id))
        continue;
      statusBook.set((s) => void s.announced.push(incident.id));
      const entry = labEntry(page.labId);
      const org = findOrg(entry?.xHandle ?? page.name);
      const over = now >= incident.to;
      publishHeadline({
        title: `${incident.title}${over ? ', now resolved' : ''}`,
        facts: `${entry?.name ?? page.name} reports a ${incident.impact} incident since ${new Date(incident.from).toUTCString()}. Affected: ${incident.components.join(', ')}. About ${Math.round(incident.failing * 100)}% of requests fail. ${over ? `It was resolved after ${minutes} minutes.` : 'It is not resolved yet.'}`,
        kind: 'outage',
        about: 'rival',
        actorId: org && orgActor(org).id,
        importance: incident.impact === 'critical' ? 0.6 : 0.3,
        url: `https://${page.host}/`,
        at: incident.from + 12 * MINUTE,
        tags: ['outage', page.labId]
      });
    }
}

export function startStatus(): void {
  if (!statusBook.get().since) statusBook.set((s) => void (s.since = clock.now()));
}

/** Share of the time a component was working. */
export function uptime(host: string, component: string, days: number, now: Ms = clock.now()): number {
  const down = incidentsOf(host, days, now)
    .filter(({ components }) => components.includes(component))
    .reduce((sum, { from, to, failing }) => sum + (Math.min(now, to) - from) * failing, 0);
  return 1 - down / (days * DAY);
}
