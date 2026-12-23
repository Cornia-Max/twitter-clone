import { newId } from '@/kernel/ids';
import { publishHeadline } from '@/world/headlines';
import { recall } from '@/world/journal';
import {
  changesOn,
  editsOf,
  mayChange,
  noteForward,
  ownerOf,
  placeOf,
  saveSiteChange,
  siteOf,
  sites
} from '@/world/sites';
import { designChange } from './design';
import { PageView } from './dom';
import { judge, UNSEEN } from './judge';
import { outlineOf } from './outline';
import { makePictures } from './pictures';
import { planOf } from './plan';
import { openStudio } from './studio';
import type { Design } from './design';
import type { Plan, PlanContext } from './plan';
import type { Studio } from './studio';
import type { Id, Ms } from '@/contracts/common';
import type { PageEdit, SiteChange, SiteImage, SiteProof } from '@/contracts/sites';
import type { Lane } from '@/brain';

export interface ChangeOrder {
  host: string;
  path?: string;
  byId: Id;
  brief: string;
  images?: SiteImage[];
  agreementId?: Id;
  until?: Ms;
  /** Address of a page that exists only here and belongs to this change. */
  pageUrl?: string;
  /** Replaces this change: the real page was rebuilt and the old edits no longer fit. */
  redo?: Id;
  /** Only on this page of the real site: where it cannot be shown, nothing takes its place. */
  thereOnly?: boolean;
  /** Part of something that is reported anyway. */
  quiet?: boolean;
  lane?: Lane;
  /** When it went online, for what happened during an absence. */
  at?: Ms;
  /** What has to be visible afterwards. */
  proof?: SiteProof;
  /** The page itself, for sites that exist only here and cannot be loaded from the web. */
  html?: string;
}

export type Finished = { change: SiteChange; attention: number };
export type Failure = { error: string };

const LETTERS = 'ABCDEFGH';
// The new look that was asked for and is not there: the words around it are not what the order was about.
const BROKEN = /sticks out|wider than|Most of the page|still show|^The new look of/;
const fold = (edit: PageEdit, group: string): PageEdit => ({ ...edit, group });

/** Without the edits that cannot be done, if something worth keeping is left. */
function salvage(plan: Plan, done: boolean[]): PageEdit[] {
  const kept = plan.edits.filter((_, n) => done[n]);
  const carries = kept.some(
    ({ op, value }) => /^(copy|bar|after|image|style)$/.test(op) || (op === 'text' && value)
  );
  return carries || kept.length === plan.edits.length ? kept : [];
}

export interface Attempt {
  edits: PageEdit[];
  problems: string[];
}

/** One design on the open page: planned, dressed, laid over it, looked at. */
export async function tryOut(input: {
  studio: Studio;
  narrow?: Studio | null;
  design: Design;
  context: PlanContext;
  images: Map<string, SiteImage>;
  earlier: PageEdit[];
  group: string;
  proof?: SiteProof;
}): Promise<Attempt> {
  const { studio, narrow, design, context, images, earlier, group, proof } = input;
  const plan = planOf(design, context);
  if (!plan.edits.length) return { edits: [], problems: plan.problems };
  await makePictures(plan.jobs, images, context.view, context.look);
  // Pictures that could not be made keep what is there.
  const edits = plan.edits.map((edit) => ({
    ...edit,
    ...(edit.inside && { inside: edit.inside.filter(({ op, value }) => op !== 'image' || value) })
  }));
  plan.edits = edits.filter(({ op, value }) => op !== 'image' || value);
  const all = [...earlier, ...plan.edits.map((edit) => fold(edit, group))];
  const done = (await studio.apply(all)).slice(earlier.length);
  const after = new PageView(await studio.inspect());
  const problems = [...plan.problems, ...judge({ before: context.view, after, plan, done, group, proof })];
  if (narrow && !narrow.error) {
    await narrow.apply(earlier);
    const before = (await narrow.inspect()).overflow;
    await narrow.apply(all);
    if ((await narrow.inspect()).overflow > Math.max(6, before + 6))
      problems.push('On a phone the page became wider than the screen. Something new is too wide.');
  }
  return { edits: salvage(plan, done), problems };
}

/** The earlier change through which a visitor sees the promised name or logo on the page. */
export function standsThere(
  view: PageView,
  standing: SiteChange[],
  proof?: SiteProof
): SiteChange | undefined {
  if (!proof) return undefined;
  const seen = [...view.body.querySelectorAll('img')].some((img) => {
    const { width, height } = view.box(img);
    return (
      !!img.getAttribute('alt')?.includes(proof.name) && view.visible(img) && width >= 14 && height >= 10
    );
  });
  return seen ? standing.find(({ edits }) => JSON.stringify(edits).includes(proof.name)) : undefined;
}

/** Lets the web team of an organisation change one page of their site. */
export async function changeSite(order: ChangeOrder): Promise<Finished | Failure> {
  const { host } = placeOf(order.host);
  const path = order.path === '*' ? '*' : placeOf(`${host}${order.path ?? '/'}`).path;
  const allowed = mayChange(order.byId, host, path);
  if (allowed !== true) return { error: allowed };
  const url = `https://${host}${path === '*' ? '/' : path}`;

  const [studio, narrow] = await Promise.all([
    openStudio(url, { html: order.html }),
    openStudio(url, { width: 412, html: order.html }).catch(() => null)
  ]);
  try {
    if (studio.error) return { error: studio.error };
    noteForward(url, studio.url);
    const untouched = new PageView(await studio.inspect());
    const standing = changesOn(url).filter(({ id }) => id !== order.redo);
    const earlier = editsOf(standing);
    if (earlier.length) await studio.apply(earlier);
    const view = earlier.length ? new PageView(await studio.inspect()) : untouched;
    const outline = outlineOf(view);
    if (outline.refs.size < 4) return { error: 'needs-js' };

    const images = new Map((order.images ?? []).slice(0, 6).map((image, i) => [LETTERS[i], image]));
    const partner = siteOfBrief(order);
    const context: PlanContext = {
      view,
      untouched,
      outline,
      url: studio.url,
      look: view.seen.look,
      imageIds: [...images.keys()],
      links: [order.pageUrl, partner && `https://${partner}/`].filter((link): link is string => !!link)
    };
    const assignment = {
      byId: order.byId,
      host,
      url: studio.url,
      outline: outline.text,
      brief: order.brief,
      facts: recall({ actorId: order.byId, about: order.brief, limit: 5 }),
      images: [...images],
      links: context.links,
      lane: order.lane ?? 'react'
    };
    const group = order.redo ?? newId('site');
    const attempt = (design: Design): Promise<Attempt> =>
      tryOut({ studio, narrow, design, context, images, earlier, group, proof: order.proof });

    let design = await designChange(assignment);
    let result = await attempt(design);
    // What was agreed can stand there already, from an earlier deal: then nothing has to be done for it to be true.
    const already = result.edits.length ? undefined : standsThere(view, standing, order.proof);
    if (already) return { change: already, attention: 0 };
    if (result.problems.length) {
      const second = await designChange(assignment, { draft: design, problems: result.problems });
      const better = await attempt(second);
      if (better.edits.length && better.problems.length <= result.problems.length)
        [design, result] = [second, better];
    }
    // A blemish may stay, something broken may not go live.
    if (
      !result.edits.length ||
      result.problems.some((problem) => BROKEN.test(problem) || UNSEEN.test(problem))
    )
      return { error: result.problems[0] ?? 'nothing changed' };

    const change = saveSiteChange({
      id: group,
      at: sites.get().changes.find(({ id }) => id === order.redo)?.at ?? order.at,
      host,
      path,
      byId: order.byId === 'player' ? (ownerOf(host)?.id ?? order.byId) : order.byId,
      summary: design.summary.trim().slice(0, 240),
      edits: result.edits,
      brief: order.brief,
      images: order.images,
      agreementId: order.agreementId,
      until: order.until,
      pageUrl: order.pageUrl
    });
    if (!order.quiet) report(change, Math.min(1, Math.max(0, design.attention)));
    return { change, attention: Math.min(1, Math.max(0, design.attention)) };
  } finally {
    studio.close();
    narrow?.close();
  }
}

/** The journal notes every change by itself; only what people would talk about becomes news. */
export function report(change: SiteChange, attention: number): void {
  if (attention < 0.25) return;
  publishHeadline({
    title: change.summary,
    facts: `${change.summary.replace(/\.$/, '')} (${change.host}${/^[/*]$/.test(change.path) ? '' : change.path}). The change is visible on the site since ${new Date(change.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.`,
    kind: 'other',
    about: 'world',
    actorId: change.byId,
    importance: Math.min(0.7, attention),
    url: change.pageUrl ?? `https://${change.host}/`,
    tags: ['website']
  });
}

/** A web address named in the brief that is not their own: where a partner's logo should lead. */
const siteOfBrief = ({ brief, host, byId }: ChangeOrder): string | undefined => {
  const named = [...brief.matchAll(/\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,12})(?=[/\s,.;:)!?]|$)/gi)]
    .map(([, found]) => found.toLowerCase().replace(/^www\./, ''))
    .find((found) => found !== placeOf(host).host && found !== siteOf(byId));
  return named;
};
