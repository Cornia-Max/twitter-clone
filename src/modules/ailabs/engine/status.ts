import { clock, DAY, MINUTE, WEEK } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { headlines, publishHeadline } from '@/world/headlines';
import { findOrg, orgActor } from '@/world/orgs';
import { PRODUCTS } from './chat/products';
import { rulesOf } from './chat/rules';
import { labEntry } from './race/labs';
import type { Id, Ms } from '@/contracts/common';
import type { ProductOutage, StatusIncident } from '@/contracts/status';
import type { Headline } from '@/world/headlines';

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
  /** Put up in one line by whoever runs the page, and taken off again the same way. */
  notice?: true;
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
    .filter((entry) => (entry.from >= start || isOpen(entry)) && entry.from <= now)
    .map((incident) => ({
      ...incident,
      updates: [
        ...incident.updates.filter(({ at }) => at <= now),
        ...(notes[incident.id] ? [{ ...notes[incident.id], stage: 'resolved' as const }] : [])
      ].reverse()
    }))
    .sort((a, b) => b.from - a.from);
}

/** For others in this world, by the domain of whoever runs the service. */
export function incidentsAt(domain: string, days: number): StatusIncident[] {
  const now = clock.now();
  const page = PAGES.find(({ labId }) => labEntry(labId) && siteOf(labId) === domain);
  return page
    ? incidentsOf(page.host, days, now).map((i) => ({
        id: i.id,
        title: i.title,
        impact: i.impact,
        components: i.components,
        from: i.from,
        ...(i.to <= now && { resolvedAt: i.to }),
        updates: i.updates,
        url: `https://${page.host}/`
      }))
    : [];
}

/** What people cannot use: failures big enough to be felt, those a lab declared itself, and an app that was switched off. */
export function outagesSince(since: Ms, now: Ms = clock.now()): ProductOutage[] {
  const declared = new Set(statusBook.get().caused.map(({ id }) => id));
  return PAGES.flatMap((page) => {
    const domain = siteOf(page.labId);
    if (!domain) return [];
    const statusUrl = `https://${page.host}/`;
    const app = Object.values(PRODUCTS).find(({ labId }) => labId === page.labId);
    const paused = app && rulesOf(app.id).paused;
    return [
      ...incidentsOf(page.host, Math.max(1, (now - since) / DAY), now)
        .filter(
          ({ id, impact, to, from }) =>
            to > since && (impact !== 'minor' || (declared.has(id) && now - from < 14 * DAY))
        )
        .map(({ id, title, components, from, to, updates }): ProductOutage => ({
          id,
          domain,
          name: page.name,
          what: `${title}. Affected: ${components.join(', ')}`,
          from,
          ...(to <= now && { endedAt: to }),
          statusUrl,
          said: updates.map(({ at, text }) => ({ at, text })).reverse()
        })),
      ...(app && paused
        ? [
            {
              id: `pause:${app.id}:${paused.at}`,
              domain,
              name: app.name,
              what: `${app.name} is switched off for everybody`,
              from: paused.at,
              statusUrl,
              said: [{ at: paused.at, text: paused.text }]
            }
          ]
        : [])
    ];
  });
}

const siteOf = (labId: Id): string | undefined => findOrg(labEntry(labId)?.xHandle ?? labId)?.domain;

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

const RESOLVED = ', now resolved';
/**
 * Failures big enough to be noticed become news, once, a few minutes after they began. When one is over, the news says
 * so too: whoever reads it a day later must not believe that it still lasts.
 */
export function announceTrouble(now: Ms = clock.now()): void {
  for (const page of PAGES)
    for (const incident of incidentsOf(page.host, 2, now)) {
      const minutes = Math.round((Math.min(now, incident.to) - incident.from) / MINUTE);
      if (incident.impact === 'minor') continue;
      const entry = labEntry(page.labId);
      const over = now >= incident.to;
      const at = incident.from + 12 * MINUTE;
      const url = `https://${page.host}/`;
      const title = `${incident.title}${over ? RESOLVED : ''}`;
      const facts = `${entry?.name ?? page.name} reports a ${incident.impact} incident since ${new Date(incident.from).toUTCString()}. Affected: ${incident.components.join(', ')}. About ${Math.round(incident.failing * 100)}% of requests ${over ? 'failed' : 'fail'}. ${over ? `It was resolved after ${minutes} minutes.` : `At ${new Date(now).toUTCString()} it was still going on.`}`;
      const org = findOrg(entry?.xHandle ?? page.name);
      const tell = (news: Pick<Headline, 'title' | 'facts' | 'at' | 'importance'>): void =>
        void publishHeadline({
          ...news,
          kind: 'outage',
          about: 'rival',
          actorId: org && orgActor(org).id,
          url,
          tags: ['outage', page.labId]
        });
      if (statusBook.get().announced.includes(incident.id)) {
        const told = headlines.get().items.find((news) => news.url === url && news.at === at);
        if (over && told && told.facts !== facts)
          headlines.set((s) => {
            const news = s.items.find(({ id }) => id === told.id);
            if (news) Object.assign(news, { title, facts });
          });
        // The big ones are worth a second story: that it works again.
        if (over && told && incident.impact === 'critical' && !told.title.endsWith(RESOLVED))
          tell({
            title: `${entry?.name ?? page.name} works again after ${minutes} minutes`,
            facts,
            at: incident.to,
            importance: 0.3
          });
        continue;
      }
      if (minutes < 12) continue;
      statusBook.set((s) => void s.announced.push(incident.id));
      tell({ title, facts, at, importance: incident.impact === 'critical' ? 0.6 : 0.3 });
    }
}

/** Until somebody closes it. */
const OPEN_END: Ms = 8.64e15;
const FAILING: Record<Impact, number> = { minor: 0.15, major: 0.5, critical: 0.97 };
export const isOpen = ({ to }: Incident): boolean => to === OPEN_END;

/** Somebody at the lab puts an incident on the status page. While it is open, that part of the product really fails. */
export function declareIncident(
  host: string,
  input: { title: string; impact: Impact; components: string[]; text: string }
): Id | null {
  const page = PAGES.find((entry) => entry.host === host);
  if (!page || !input.components.length) return null;
  const at = clock.now();
  const incident: Incident = {
    id: newId('inc'),
    page: host,
    labId: page.labId,
    title: input.title,
    impact: input.impact,
    components: input.components,
    from: at,
    to: OPEN_END,
    failing: FAILING[input.impact],
    updates: [{ at, stage: 'investigating', text: input.text }]
  };
  statusBook.set((s) => void s.caused.push(incident));
  return incident.id;
}

/** The next line on the status page. 'monitoring' means that most of it works again, 'resolved' closes it. */
export const updateIncident = (id: Id, stage: Stage, text: string): void =>
  statusBook.set((s) => {
    const incident = s.caused.find((entry) => entry.id === id);
    if (!incident || !isOpen(incident)) return;
    const at = clock.now();
    incident.updates.push({ at, stage, text });
    if (stage === 'monitoring') incident.failing = Math.min(incident.failing, 0.05);
    if (stage === 'investigating' || stage === 'identified') incident.failing = FAILING[incident.impact];
    if (stage === 'resolved') incident.to = at;
  });

/** The notice that stands open on a status page because somebody there put it up. */
export const openNotice = (host: string): Incident | undefined =>
  statusBook.get().caused.findLast((one) => one.page === host && isOpen(one));
const wordsOf = ({ title, updates }: Incident): string => `${title}: ${updates.at(-1)?.text ?? ''}`;
export const noticeNow = (host: string): string => {
  const one = openNotice(host);
  return one ? wordsOf(one) : '';
};
/**
 * Puts a notice on a status page in one line: 'title: what happens'. 'over: …' closes the open one, also right behind
 * the words that open it, '' takes it off as if it had never been there, and a line that stood there before brings that
 * notice back. Gives back in words what stands on the page then.
 */
export function putNotice(host: string, line: string): string {
  const page = PAGES.find((entry) => entry.host === host);
  if (!page) return '';
  const running = openNotice(host);
  // The word for the place comes along as if it belonged to the headline.
  const [text, last] = line
    .trim()
    .replace(/^["“]?(?:title|headline)\s*:\s*/i, '')
    .split(/(?<=\S)[\s"”]+over\s*:\s*/i);
  if (last !== undefined) {
    const said = putNotice(host, text);
    const ended = /^["”]?\s*$/.test(last) ? '' : putNotice(host, `over: ${last}`);
    return [said, ended].filter(Boolean).join(' ');
  }
  const change = (id: Id, how: (incident: Incident) => void): void =>
    statusBook.set((s) => {
      const incident = s.caused.find((entry) => entry.id === id);
      if (incident) how(incident);
    });
  if (!text) {
    const off =
      running ??
      statusBook
        .get()
        .caused.findLast((one) => one.page === host && one.notice && clock.now() - one.from < 2 * DAY);
    if (off) statusBook.set((s) => void (s.caused = s.caused.filter(({ id }) => id !== off.id)));
    return '';
  }
  const over = /^over\b\s*:?\s*/i.exec(text);
  if (over) {
    if (!running) return '';
    const words = text.slice(over[0].length) || 'This incident has been resolved.';
    updateIncident(running.id, 'resolved', words);
    return `Resolved: ${words}`;
  }
  const colon = text.indexOf(':');
  const head = (colon < 0 ? text : text.slice(0, colon)).trim().replace(/\.$/, '');
  const rest = colon < 0 ? '' : text.slice(colon + 1).trim();
  const earlier = statusBook
    .get()
    .caused.findLast((one) => one.page === host && one.title === head && clock.now() - one.from < 2 * DAY);
  if (earlier && !isOpen(earlier) && earlier.updates.at(-2)?.text === rest) {
    change(earlier.id, (one) => {
      one.updates.pop();
      one.to = OPEN_END;
    });
    return text;
  }
  if (running?.title === head) {
    if (running.updates.at(-2)?.text === rest) change(running.id, (one) => void one.updates.pop());
    else updateIncident(running.id, 'identified', rest || text);
    return text;
  }
  const said = text.toLowerCase();
  const hit = page.components.filter((name) => said.includes(name.split(' (')[0].toLowerCase()));
  const id = declareIncident(host, {
    title: head.slice(0, 120),
    impact: /unavailable|outage|offline|\bdown\b/i.test(head) ? 'critical' : 'minor',
    components: hit.length ? hit : page.components.slice(0, 1),
    text: rest || text
  });
  if (id) change(id, (one) => void (one.notice = true));
  return text;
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
