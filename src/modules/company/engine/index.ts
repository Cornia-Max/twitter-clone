import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { brainAvailable } from '@/brain';
import { activeEmployees, companies, currentCompany, saveCompany } from '@/world/company';
import { draw } from '@/world/pictures';
import { keepsSignatures, startPapers } from '@/world/papers';
import { getPlayer, playerName } from '@/world/player';
import { fileAbroad, sheetOfDraft, startAbroad } from './abroad';
import { canvas, decodeUrl, dropLogo, keepLogo, letterLogo } from './logo';
import { desk, newDraft, studio } from './state';
import { parseVfsUrl } from '@/ui/media-url';
import type {} from '@/contracts/register';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { RegisterService } from '@/contracts/register';
import type { Draft, Kind, Logo } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Everything a new company finds in place: its papers in Files and its account on X. */
    'company.settleIn': { companyId: Id };
  }
}

export const register = (): RegisterService | undefined => tryService('register');

/* ------------------------------------------------------ names ----------------------------------------------------- */

const ENDING =
  /,?\s*\b(l\.?\s?l\.?\s?c\.?|limited liability company|inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited)$/i;

/** Without the ending: the app adds the right one. */
export const plainName = (typed: string): string => {
  const name = typed.replace(/\s+/g, ' ').trim();
  return name.replace(ENDING, '').trim() || name;
};
export const legalNameOf = (typed: string, kind: Kind): string => {
  const name = plainName(typed);
  return name && `${name} ${kind === 'LLC' ? 'LLC' : 'Inc.'}`;
};
/** Whoever types "Inc." wants one. */
export const kindIn = (typed: string): Kind | null =>
  /\b(inc\.?|incorporated|corp\.?|corporation)$/i.test(typed.trim())
    ? 'C Corporation'
    : /\bl\.?l\.?c\.?$/i.test(typed.trim())
      ? 'LLC'
      : null;

/* ------------------------------------------------------ draft ----------------------------------------------------- */

export function homeAddress(): string {
  const home = getPlayer()?.home;
  if (!home) return '';
  return [home.city, home.region !== home.city && home.region, home.country].filter(Boolean).join(', ');
}

export function editDraft(patch: Partial<Draft>): void {
  desk.set((s) => {
    s.draft = { ...(s.draft ?? newDraft(newId('draft'))), ...patch };
  });
}
export function chooseLogo(logo: Logo | null): void {
  const before = desk.get().draft?.logo;
  editDraft({ logo });
  if (before && before.url !== logo?.url) void dropLogo(before);
}

export const holdersOf = (draft: Draft): { name: string; shares: number }[] => {
  const all = draft.kind === 'LLC' ? 100 : draft.shares;
  const theirs = draft.second?.name.trim() ? Math.round((all * draft.second.percent) / 100) : 0;
  return [
    // The one above it, when a company of the player is to own this one.
    { name: companies.get().items[draft.parent ?? '']?.legalName ?? playerName(), shares: all - theirs },
    ...(theirs ? [{ name: draft.second!.name.trim(), shares: theirs }] : [])
  ];
};

/* ----------------------------------------------------- filing ----------------------------------------------------- */

const becameOf = new Map<Id, Id>();

export async function file(
  draft: Draft,
  source: PaySource,
  strokes: string | null
): Promise<{ ok: true; companyId: Id } | { ok: false; message: string }> {
  const office = register();
  if (!office) return { ok: false, message: 'The register does not answer. Try again in a moment.' };
  const name = plainName(draft.name);
  const logo = draft.logo ?? (await letterLogo(name).catch(() => null));
  const sheet = sheetOfDraft(draft);
  const result = sheet
    ? await fileAbroad(draft, sheet, source, logo)
    : await office.fileOnline(
        {
          legalName: legalNameOf(draft.name, draft.kind),
          type: draft.kind,
          description: draft.what.trim(),
          address: draft.address?.trim() || homeAddress(),
          sharesAuthorized: draft.kind === 'LLC' ? 100 : draft.shares,
          holders: holdersOf(draft),
          signature: draft.signature.trim() || playerName(),
          logoUrl: logo?.url
        },
        source
      );
  if (!result.ok) {
    if (!draft.logo) void dropLogo(logo);
    return result;
  }
  const { companyId } = result;
  becameOf.set(draft.id, companyId);
  desk.set((s) => {
    if (logo) s.logos[companyId] = logo;
    if (strokes) s.strokes[companyId] = strokes;
    s.draft = null;
    // Offices of other countries take days: that is shown on the page of the company.
    s.open = sheet ? null : companyId;
  });
  // Money and company belong together, also if the page goes away in the next second.
  await slices.flushAll().catch(() => undefined);
  return { ok: true, companyId };
}

/* ------------------------------------------------------ logo ------------------------------------------------------ */

const folderOf = (company: Company): string => {
  const first = register()?.filings(company.id).at(-1)?.name ?? company.legalName;
  return `/Documents/${
    plainName(first)
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .trim() || 'Company'
  }`;
};

async function copyLogo(company: Company, logo: Logo): Promise<void> {
  const from = parseVfsUrl(logo.mark ?? logo.url);
  if (!from) return;
  const data = await vfs.read(from.volume, from.path);
  await vfs.write('phone', `${folderOf(company)}/logo${from.path.slice(from.path.lastIndexOf('.'))}`, data);
}

/** Everybody who shows the company listens for the change. */
export function setCompanyLogo(companyId: Id, logo: Logo): void {
  const company = companies.get().items[companyId];
  if (!company) return;
  desk.set((s) => void (s.logos[companyId] = logo));
  saveCompany({ ...company, logoUrl: logo.url });
  void copyLogo(company, logo).catch(() => undefined);
}

/**
 * Has Claude draw a logo. `id` is a draft or a company; a draft may have become a company by the time it is done. A
 * picture the player chose in the meantime stays.
 */
export async function drawLogo(id: Id, name: string, what: string): Promise<void> {
  if (studio.get().drawing[id]) return;
  const done = (trouble?: string): void =>
    studio.set((s) => {
      delete s.drawing[id];
      if (trouble) s.trouble[id] = trouble;
    });
  if (!brainAvailable('live'))
    return done('Claude is not available right now, so this one is made from your first letter.');
  const wantedOver = logoOf(id)?.url;
  studio.set((s) => {
    s.drawing[id] = true;
    delete s.trouble[id];
  });
  try {
    const picture = await draw({
      brief: `The logo of a young company called "${plainName(name)}"${what.trim() ? `, which does this: ${what.trim().slice(0, 300)}` : ''}. The square picture is nothing but the logo itself, as it is uploaded for a profile picture: one single mark, large, exactly in the middle, on one flat ground that fills the square to all four edges. One idea that belongs to this company and to nobody else: its initial treated in a particular way, or one thing from its work reduced to a few bold shapes. Two or three flat colours. It has to be recognised at 32 pixels, so: thick shapes, no thin lines, no gradients, no shadows, no mockup, no frame, no rounded card, no small print. At most one or two letters, never the whole name, no other words. It resembles no existing brand.`,
      width: 1080,
      height: 1080,
      care: 'quick',
      lane: 'live',
      task: 'company.logo'
    });
    const square = picture && (await decodeUrl(picture.url));
    if (!square) return done('No drawing came back. Try it once more.');
    const logo = await keepLogo(await trimmed(square), 'drawn');
    const target = becameOf.get(id) ?? id;
    const now = logoOf(target);
    const untouched = now?.url === wantedOver || now?.made === 'letter' || !now;
    if (untouched && desk.get().draft?.id === target) chooseLogo(logo);
    else if (untouched && companies.get().items[target]) setCompanyLogo(target, logo);
    else void dropLogo(logo);
    done();
  } catch (error) {
    console.error('[company]', error);
    done('The drawing did not work out. Try it once more.');
  }
}

export const logoOf = (id: Id): Logo | null | undefined => {
  const { draft, logos } = desk.get();
  return draft?.id === id ? draft.logo : logos[id];
};

/** The square from the middle, in case a drawing came in another shape. */
async function trimmed(picture: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const side = Math.min(picture.width, picture.height);
  const [element, context] = canvas(side);
  context.drawImage(picture, (side - picture.width) / 2, (side - picture.height) / 2);
  return element;
}

/* ---------------------------------------------------- afterwards --------------------------------------------------- */

async function savePapers(company: Company): Promise<void> {
  const folder = folderOf(company);
  for (const paper of register()?.papers(company.id) ?? []) {
    const path = `${folder}/${paper.title.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`;
    if (await vfs.exists('phone', path)) continue;
    const binary = atob(paper.url.slice(paper.url.indexOf(',') + 1));
    await vfs.write(
      'phone',
      path,
      Uint8Array.from(binary, (c) => c.charCodeAt(0))
    );
  }
}

/** What the player does from now on is done for this company. */
export function actFor(companyId: Id): void {
  companies.set((s) => void (s.currentId = companyId));
}

const slug = (name: string): string =>
  plainName(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
/** Whether a domain was plainly bought for this company. */
const isNameOf = (domain: string, company: Company): boolean => {
  const word = slug(company.name);
  return word.length > 2 && domain.replace(/[^a-z0-9]/g, '').includes(word);
};
export const wantedDomain = (company: Company): string => `${slug(company.name) || 'company'}.com`;

/** Papers from the time before this app are in the mail; the app keeps a set of its own for what it files. */
const madeHere = (companyId: Id): boolean =>
  register()
    ?.filings(companyId)
    .some(({ via, kind }) => via === 'company' && kind === 'formation') ?? false;

export function startCompany(): Unsubscribe[] {
  const settleIn = (companyId: Id): void =>
    void schedule('company.settleIn', { companyId }, { in: 0, key: `company.settleIn:${companyId}` });
  // Drawn under the founding, or typed: from then on it stands under every paper that is signed with one tap.
  keepsSignatures((companyId) => ({
    name: playerName(),
    strokes: desk.get().strokes[companyId] || undefined
  }));
  return [
    ...startAbroad(),
    ...startPapers(),
    bus.on('company.changed', ({ company, event, previous }) => {
      const { id } = company;
      if (event === 'incorporated' && madeHere(id)) {
        const now = currentCompany();
        // Somebody with a team stays where the team is until they say otherwise.
        if (now?.id !== id && (now?.status !== 'active' || !activeEmployees().length)) actFor(id);
        settleIn(id);
      }
      if (event === 'incorporated' && !company.domain) {
        const own = tryService('web')
          ?.domains()
          .find(({ name }) => isNameOf(name, company));
        if (own) saveCompany({ ...(companies.get().items[id] ?? company), domain: own.name });
      }
      if (event === 'dissolved') {
        const next = Object.values(companies.get().items).find((c) => c.status === 'active');
        if (companies.get().currentId === id && next) actFor(next.id);
      }
      if (madeHere(id) && previous && (event === 'dissolved' || previous.legalName !== company.legalName))
        settleIn(id);
    }),
    bus.on('domain.registered', ({ name }) => {
      const company = currentCompany();
      if (company && !company.domain && isNameOf(name, company)) saveCompany({ ...company, domain: name });
    }),
    onTask('company.settleIn', async ({ companyId }) => {
      const company = companies.get().items[companyId];
      if (!company) return;
      await savePapers(company);
      if (company.status !== 'active') return;
      const logo = desk.get().logos[companyId];
      if (logo) await copyLogo(company, logo).catch(() => undefined);
      await tryService('social')?.openCompanyAccount({
        companyId,
        name: company.name,
        bio: company.description,
        avatarUrl: company.logoUrl
      });
    })
  ];
}
