import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { actors, getActor } from '@/world/actors';
import { companies, currentCompany } from '@/world/company';
import { controls, holdings } from '@/world/holdings';
import { findOrg } from '@/world/orgs';
import { playerName } from '@/world/player';
import { placeOf } from '@/world/sites';
import type { Id } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';

export const PLAYER = 'player';

/** Whether the player answers for it: they themselves, a company they founded, or one they run. */
export const isOurs = (by: Id): boolean =>
  by === PLAYER || by in companies.get().items || controls(by) || !!holdings.get().items[by]?.control;

export const hostsOf = (project: HostingProject): string[] => [
  ...project.domains.filter(({ redirect }) => !redirect).map(({ name }) => name),
  project.defaultHost
];

export function projectAt(host: string): HostingProject | undefined {
  return tryService('web')
    ?.projects()
    .find((project) => hostsOf(project).includes(host));
}

/** The address people know a site by. */
export const homeOf = (project: HostingProject): string => {
  const own = project.domains.find(({ verified, redirect }) => verified && !redirect);
  return own?.name ?? project.defaultHost;
};

/** In whose name a site of the player speaks: the company it belongs to, or the player. */
export function ownerOfSite(host: string, text = ''): { by: Id; name: string } {
  const company = currentCompany();
  const theirs =
    company && (company.domain === host || (company.name.length > 2 && text.includes(company.name)));
  return theirs ? { by: company.id, name: company.name } : { by: PLAYER, name: host };
}

export const nameOf = (by: Id): string =>
  by === PLAYER ? playerName() : (companies.get().items[by]?.name ?? getActor(by)?.name ?? by);

/** Who is behind it, for a prompt: what it is, who runs it, how well it is known. */
export function subjectCard(by: Id, name: string, host?: string): string {
  const actor = getActor(by);
  const company = companies.get().items[by];
  const what = company
    ? `${company.name}: ${company.sector}. ${company.description}`
    : by === PLAYER
      ? `${name}, a site run by ${playerName()} alone`
      : `${name}: ${actor?.headline ?? actor?.bio ?? actor?.occupation ?? 'a company'}`;
  const boss = isOurs(by) && by !== PLAYER ? ` Run by ${playerName()}.` : '';
  const size = audience(by, host);
  const known =
    size < 60
      ? 'Practically unknown: a handful of people have ever seen it.'
      : size < 1500
        ? 'Small: some hundred people know it, mostly its own users.'
        : size < 40_000
          ? 'Known in its niche.'
          : size < 400_000
            ? 'Well known in its trade.'
            : 'Known to nearly everybody; whatever it does is watched by users, rivals and the press.';
  return `${what}${/[.!?]$/.test(what) ? '' : '.'}${boss} ${known}`;
}

/** About how many people would notice something about them: readers on X, visitors, buyers. */
export function audience(by: Id, host?: string): number {
  const social = tryService('social');
  const web = tryService('web');
  let people = 0;
  if (isOurs(by)) {
    const own = social?.mine() ?? [];
    const account =
      by === PLAYER
        ? own.filter(({ companyId }) => !companyId)
        : [social?.companyAccount(by) ?? own.find(({ companyId }) => companyId === by)];
    people += Math.max(0, ...account.map((one) => one?.followers ?? 0));
    const now = clock.now();
    const sites = web?.projects() ?? [];
    const site = host ? sites.find((project) => hostsOf(project).includes(host)) : undefined;
    for (const project of site ? [site] : controls(by) ? [] : sites) {
      const week = web?.traffic(project.id, { from: now - 7 * DAY, to: now, buckets: 1 })[0];
      people += (week?.visitors ?? 0) * 3;
    }
    if (!controls(by)) people += 30_000 * (social?.buzz() ?? 0) ** 2;
  }
  const actor = getActor(by);
  if (actor) {
    const handle = actor.handles.x;
    people = Math.max(people, (handle && social?.account(handle)?.followers) || 0, actor.reach);
    // The big names are watched whatever their account says.
    if (findOrg(placeOf(actor.website ?? '').host)) people = Math.max(people, 150_000);
  }
  return Math.round(people);
}

/** The handle people would tag. */
export function handleOf(by: Id): string | undefined {
  const social = tryService('social');
  if (by === PLAYER) return social?.mine().find(({ companyId }) => !companyId)?.handle;
  return (
    social?.companyAccount(by)?.handle ?? getActor(by)?.handles.x ?? social?.mine().find(() => true)?.handle
  );
}

/** People who have had to do with the player and might care, none of whom works for them. */
export function acquaintances(about: Id[]): { id: Id; line: string }[] {
  const firms = [
    ...Object.values(companies.get().items).map(({ name }) => name),
    ...Object.values(holdings.get().items)
      .filter(({ control }) => control)
      .map(({ companyId }) => nameOf(companyId))
  ];
  // Whoever is on the payroll does not complain about it in public.
  const staff = (occupation = ''): boolean =>
    /works? (for|at) the player/i.test(occupation) || firms.some((name) => occupation.includes(name));
  return Object.values(actors.get().byId)
    .filter(
      ({ id, kind, simulatable, real, relation, occupation }) =>
        kind === 'persona' &&
        simulatable &&
        !real &&
        !staff(occupation) &&
        (about.includes(id) || relation.familiarity >= 8 || relation.notes.length > 1)
    )
    .sort(
      (a, b) =>
        Number(about.includes(b.id)) - Number(about.includes(a.id)) ||
        (b.relation.lastContactAt ?? 0) - (a.relation.lastContactAt ?? 0)
    )
    .slice(0, 6)
    .map((actor) => ({
      id: actor.id,
      line: [
        actor.name,
        actor.age && `${actor.age}`,
        actor.occupation,
        actor.relation.notes.at(-1)?.text.slice(0, 160)
      ]
        .filter(Boolean)
        .join(', ')
    }));
}
