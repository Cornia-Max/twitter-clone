import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { describeCompany } from '@/world/companies';
import { currentCompany } from './company';
import { headlines } from './headlines';
import { getPlayer, playerName } from './player';
import type { Ms } from '@/contracts/common';

/** Dates and times in prompts are the player's local ones, wherever the browser is. */
export const inHomeTime = (at: Ms, format: Intl.DateTimeFormatOptions): string =>
  new Date(at).toLocaleString('en-US', { ...format, timeZone: getPlayer()?.home.timezone });

/** Corners that describe the inside of the player's business: machines, credits, revenue, wages owed. */
const CONFIDENTIAL = new Set(['compute', 'stripe', 'autopilot', 'workplace']);

type Contributor = () => string | string[] | null | undefined;
const contributors = new Map<string, Contributor>();

/** Modules add one to three factual lines about the state of their corner of the world. Keep it short and current. */
export function contributeBrief(id: string, lines: Contributor): void {
  contributors.set(id, lines);
}

/**
 * What everyone in the world could know right now. Goes into the user turn of most calls. `insider`: for the player's own
 * people, who see the business from the inside; `only` names corners and gets them whatever they are; `at`: the moment it
 * is read, when that lies in the past.
 */
export function worldBrief(
  options: { only?: string[]; news?: number; insider?: boolean; at?: Ms } = {}
): string {
  const now = options.at ?? clock.now();
  const me = getPlayer();
  const company = currentCompany();
  const lines = [
    `Now: ${inHomeTime(now, { dateStyle: 'full', timeStyle: 'short' })} (${me?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}).`
  ];
  if (me)
    lines.push(
      `Player: ${playerName()}, lives in ${me.home.city || me.home.region}, ${me.home.country}. Only the player does: everybody else is from where their own life is, and that is rarely there.`
    );
  if (company)
    lines.push(
      `Player's company: ${company.name} (${describeCompany(company)}, ${company.status}), ${company.sector}. ${company.description}`.trim()
    );
  for (const [id, contribute] of contributors) {
    if (options.only ? !options.only.includes(id) : CONFIDENTIAL.has(id) && !options.insider) continue;
    try {
      const added = contribute();
      if (added) lines.push(...(Array.isArray(added) ? added : [added]));
    } catch (error) {
      console.error(`[brief] ${id}`, error);
    }
  }
  const recent = headlines
    .get()
    .items.filter(({ at }) => at <= now && now - at < 14 * DAY)
    .slice(0, options.news ?? 6);
  if (recent.length) {
    lines.push('Recent events in this world:');
    for (const { at, title } of recent)
      lines.push(`- ${inHomeTime(at, { month: 'short', day: 'numeric' })}: ${title}`);
  }
  return `<world>\n${lines.map(oneLine).join('\n')}\n</world>`;
}
