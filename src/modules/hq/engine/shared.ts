import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { letGo } from './crew';
import { isTooClose, join } from './opening';
import { approve, companyActorId, drop, insideOf, orderFor, personLine, propose, shiftMood } from './talk';
import { appPath, consoleUrl, getFirm, personOf, runs, talks } from './state';
import type { FirmRequest, HqService } from '@/contracts/hq';
import type { Thread } from './state';

/* What other products of the company's people (their chat) get to see and do through the console. */

const requestOf = (t: Thread): FirmRequest[] => {
  const firm = getFirm(t.firmId);
  if (!t.order || !firm) return [];
  const { text, stage, plan, result } = t.order;
  return [
    {
      id: t.id,
      companyId: t.firmId,
      title: t.title,
      text,
      withId: t.withId || undefined,
      stage,
      plan: plan && { text: plan.text, cents: plan.cents, days: plan.days },
      movedAt: t.movedAt,
      result,
      url: appPath(firm, `/requests/${t.id}`)
    }
  ];
};

export const insideService: Pick<
  HqService,
  | 'mind'
  | 'inside'
  | 'facts'
  | 'insider'
  | 'requests'
  | 'propose'
  | 'decide'
  | 'incidents'
  | 'enlist'
  | 'dismiss'
  | 'moveMood'
> = {
  mind: (id) => {
    const firm = getFirm(id);
    return firm && runs(id) ? companyActorId(firm) : null;
  },
  inside: (id) => {
    const firm = getFirm(id);
    if (!firm || !runs(id)) return null;
    const own = firm.kind === 'own';
    const team = own ? activeEmployees() : [];
    return {
      id,
      name: firm.name,
      domain: firm.domain,
      real: firm.real,
      own,
      ready: firm.stage === 'ready',
      since: firm.since,
      logoUrl: firm.logoUrl ?? getActor(firm.id)?.avatarUrl,
      accent: firm.accent,
      tool: firm.tool,
      description: firm.about.description,
      sector: firm.about.sector,
      offices: firm.about.offices,
      products: firm.about.products,
      departments: own
        ? [...new Set(team.map((e) => e.department))].map((name) => ({
            name,
            count: team.filter((e) => e.department === name).length
          }))
        : firm.departments,
      headcount: own ? team.length : Math.round(firm.business?.headcount ?? 0)
    };
  },
  facts: (id) => {
    const firm = getFirm(id);
    return firm && runs(id) ? insideOf(firm) : '';
  },
  insider: (actorId) => {
    const person = personOf(actorId);
    if (!person) return '';
    return oneLine(
      [
        personLine(person),
        person.secret && `keeps to themselves: ${person.secret}`,
        `mood at work ${Math.round(person.mood * 100)}/100`
      ]
        .filter(Boolean)
        .join('; ')
    );
  },
  requests: (id) =>
    runs(id)
      ? Object.values(talks.get().byId)
          .filter((t) => t.firmId === id && t.kind === 'order')
          .sort((a, b) => b.movedAt - a.movedAt)
          .flatMap(requestOf)
      : [],
  propose: ({ companyId, actorId, wanted, plan }) => {
    const firm = getFirm(companyId);
    const person = personOf(actorId);
    if (!firm || !person || person.status === 'left' || !runs(companyId) || !plan.text.trim()) return null;
    const thread = orderFor(firm, actorId, wanted.trim() || plan.text);
    propose(
      thread.id,
      {
        text: plan.text.trim(),
        cents: Math.max(0, Math.round(plan.cents)),
        days: clamp(plan.days, 0.1, 540)
      },
      clock.now(),
      true
    );
    return thread.id;
  },
  decide: (requestId, yes) => {
    if (yes) return approve(requestId);
    const stage = talks.get().byId[requestId]?.order?.stage;
    if (stage !== 'proposed') return { ok: false, message: 'There is no plan to decline.' };
    drop(requestId);
    return { ok: true };
  },
  incidents: (id) => {
    const firm = getFirm(id);
    return firm && runs(id)
      ? firm.incidents.map((i) => ({
          id: i.id,
          at: i.at,
          title: i.title,
          detail: i.detail,
          open: i.status === 'open',
          url: firm.domain ? consoleUrl(firm, '/security') : ''
        }))
      : [];
  },
  enlist: (companyId, people) => {
    const firm = getFirm(companyId);
    if (!firm || firm.kind !== 'held' || !runs(companyId)) return people.map(() => null);
    const departments = firm.departments.map(({ name }) => name);
    return people.map((who) => {
      if (!who.name.trim() || isTooClose(who.name, firm.avoid)) return null;
      const department = departments.includes(who.department)
        ? who.department
        : (departments[0] ?? 'General');
      return join(firm, {
        ...who,
        department,
        skills: [],
        secret: null,
        techSavvy: 0.6
      }).id;
    });
  },
  dismiss: letGo,
  moveMood: shiftMood
};
