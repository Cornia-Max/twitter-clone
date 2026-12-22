import { clock, DAY } from '@/kernel/clock';
import { currentCompany } from './company';
import { headlines } from './headlines';
import { getPlayer, playerName } from './player';

type Contributor = () => string | string[] | null | undefined;
const contributors = new Map<string, Contributor>();

/** Modules add one to three factual lines about the state of their corner of the world. Keep it short and current. */
export function contributeBrief(id: string, lines: Contributor): void {
  contributors.set(id, lines);
}

/** What everyone in the world could know right now. Goes into the user turn of most calls. */
export function worldBrief(options: { only?: string[]; news?: number } = {}): string {
  const now = clock.now();
  const me = getPlayer();
  const company = currentCompany();
  const lines = [
    `Now: ${new Date(now).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: me?.home.timezone })} (${me?.home.timezone ?? 'UTC'}).`
  ];
  if (me)
    lines.push(`Player: ${playerName()}, based in ${me.home.city || me.home.region}, ${me.home.country}.`);
  if (company)
    lines.push(
      `Player's company: ${company.name} (${company.type}, ${company.state}, ${company.status}), ${company.sector}. ${company.description}`.trim()
    );
  for (const [id, contribute] of contributors) {
    if (options.only && !options.only.includes(id)) continue;
    try {
      const added = contribute();
      if (added) lines.push(...(Array.isArray(added) ? added : [added]));
    } catch (error) {
      console.error(`[brief] ${id}`, error);
    }
  }
  const recent = headlines
    .get()
    .items.filter(({ at }) => now - at < 14 * DAY)
    .slice(0, options.news ?? 6);
  if (recent.length) {
    lines.push('Recent events in this world:');
    for (const { at, title } of recent)
      lines.push(
        `- ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: ${title}`
      );
  }
  return `<world>\n${lines.join('\n')}\n</world>`;
}
