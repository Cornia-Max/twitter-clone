import { bus } from '@/kernel/bus';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { companies } from '@/world/company';
import { countryName } from '@/world/governments';
import { officeKnown } from '@/world/head-office';
import { getActor } from '@/world/actors';
import { orgOf } from '@/world/orgs';
import { actUrl, editAct, effectsOf, government } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { GovernmentService, Rule, RuleOn } from '@/contracts/government';
import type { Act, ActStatus } from './state';

/* What a decision really changes, where, and for whom. */

const UNION = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
/** Rules of the Union hold in every member; everybody else's end at the border. */
export const holdsIn = (act: string, country: string): boolean =>
  act === country || (act === 'EU' && UNION.includes(country));

export interface Firm {
  id: Id;
  name: string;
  own: boolean;
  country: string;
}

/** Where a company is registered or has its head office. */
function countryOf(id: Id, own: boolean): string {
  if (own) return (companies.get().items[id]?.country ?? 'US-DE').slice(0, 2);
  const actor = getActor(id);
  return officeKnown(id)?.place.countryCode ?? (actor && orgOf(actor)?.country) ?? 'US';
}
export const firms = (): Firm[] =>
  (tryService('hq')?.firms() ?? []).map(({ id, name, own }) => ({
    id,
    name,
    own,
    country: countryOf(id, own)
  }));

/** How much of the business of a house that sells all over the world hangs on one place. */
const MARKET: Record<string, number> = { US: 0.45, EU: 0.25, CN: 0.12, IN: 0.08, GB: 0.08, JP: 0.07 };

/** How strongly an act reaches a company, 0..1: fully at home, by its share of the business elsewhere. */
export function reach(country: string, firm: Pick<Firm, 'own' | 'country'>): number {
  if (holdsIn(country, firm.country)) return 1;
  // A company the player founded does its business where it is; one bought or led is known everywhere.
  return firm.own ? 0 : (MARKET[country] ?? 0.02);
}
export const firmsOf = (act: Act): Firm[] =>
  act.concerns === 'other' ? [] : firms().filter((firm) => reach(act.country, firm) >= 0.05);

/** A large company buys machines and builds: what those cost and how long permits take is part of what it spends. */
const SHARE: Partial<Record<RuleOn | 'revenue' | 'growth', number>> = {
  costs: 1,
  hardware: 0.2,
  permits: 0.04
};

/** What this act does to one company, as a share of its costs and points of its reputation. */
export function burden(act: Act, firm: Firm): { on: 'costs' | 'reputation'; by: number }[] {
  const weight = reach(act.country, firm);
  const costs = effectsOf(act).reduce((sum, { on, percent }) => sum + (percent / 100) * (SHARE[on] ?? 0), 0);
  // Before there were prices and permits an act could weigh on revenue: that hurts how it stands, not what it sells.
  const image = effectsOf(act).reduce(
    (sum, { on, percent }) => sum - (['reputation', 'revenue', 'growth'].includes(on) ? percent / 100 : 0),
    0
  );
  return [
    { on: 'costs' as const, by: costs * weight },
    { on: 'reputation' as const, by: image * weight }
  ].filter(({ by }) => Math.abs(by) >= 0.001);
}

/** It takes hold, or ends. */
export function feel(act: Act, status: ActStatus, at: Ms): void {
  const effects = effectsOf(act);
  if (!effects.length) return;
  const on = status === 'in_force';
  const held = effects.some(({ doneAt }) => doneAt);
  if (on === held) return;
  const why = on ? `${act.title} (${countryName(act.country)})` : `${act.title} no longer holds`;
  const hq = tryService('hq');
  const felt = on
    ? firmsOf(act).flatMap((firm) => burden(act, firm).map((one) => ({ companyId: firm.id, ...one })))
    : (act.felt ?? []);
  for (const { companyId, on: lever, by } of felt)
    hq?.affect(companyId, { on: lever, by: on ? by : -by, rampDays: 20, why, at });
  editAct(act.id, (one) => {
    for (const effect of one.effects ?? (one.effect ? [one.effect] : [])) {
      if (on) effect.doneAt = at;
      else delete effect.doneAt;
    }
    if (on) one.felt = felt;
    else delete one.felt;
  });
  const countries = act.country === 'EU' ? UNION : [act.country];
  for (const { on: what, percent } of effects)
    if (what === 'permits' || what === 'hardware') {
      const factor = 1 + percent / 100;
      bus.emit('government.rule', {
        on: what,
        country: act.country,
        countries,
        ratio: on ? factor : 1 / factor,
        why,
        at
      });
    }
}

const rules: GovernmentService['rules'] = (on, country) =>
  government.get().acts.flatMap((act): Rule[] =>
    act.status === 'in_force' && holdsIn(act.country, country)
      ? effectsOf(act)
          .filter((effect) => effect.on === on && effect.doneAt)
          .map(({ percent }) => ({
            actId: act.id,
            title: act.title,
            country: act.country,
            on,
            percent,
            url: actUrl(act.id)
          }))
      : []
  );
export const service: GovernmentService = {
  rules,
  factor: (on, country) =>
    clamp(
      rules(on, country).reduce((all, { percent }) => all * (1 + percent / 100), 1),
      0.3,
      2
    )
};

/** As it stands in a sentence: the United States, but Jamaica. */
export const theCountry = (code: string): string => {
  const name = code === 'EU' ? 'European Union' : countryName(code);
  return /^(united|european|netherlands|philippines|bahamas)/i.test(name) ? `the ${name}` : name;
};

/** What it means, in words, for the page of the document. */
export function changesText(act: Act): string[] {
  const where = theCountry(act.country);
  const [now, verb] =
    act.status === 'in_force' ? ['', 's'] : [act.status === 'announced' ? 'will ' : 'would have ', ''];
  const much = (percent: number): string => `${Math.abs(Math.round(percent * 10) / 10)}%`;
  const lines = effectsOf(act).map(({ on, percent }) => {
    const more = percent > 0;
    if (on === 'hardware')
      return `Servers and graphics cards ${now}cost ${much(percent)} ${more ? 'more' : 'less'} in ${where}.`;
    if (on === 'permits')
      return `Building permits and grid connections in ${where} ${now}take ${much(percent)} ${more ? 'longer' : 'less time'}.`;
    if (on === 'costs')
      return `Running a company of this business ${now}cost${verb} ${much(percent)} ${more ? 'more' : 'less'} there.`;
    return more
      ? `The companies concerned ${now}lose some of their good name.`
      : `The companies concerned ${now}gain in good name.`;
  });
  const own = firmsOf(act).flatMap((firm) => {
    const costs = burden(act, firm).find(({ on }) => on === 'costs')?.by ?? 0;
    return !firm.own && Math.abs(costs) >= 0.001
      ? [`${firm.name}: running costs ${costs > 0 ? 'up' : 'down'} by ${much(costs * 100)} in all.`]
      : [];
  });
  return [...lines, ...own];
}

/** Whether the player is one of those it is about. */
export const reachesPlayer = (act: Act): boolean =>
  act.concerns === 'player' || (act.concerns === 'ai' && firmsOf(act).length > 0);
