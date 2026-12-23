import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { isScheduled, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { findOrg, orgActor } from '@/world/orgs';
import { saveSiteChange, sites } from '@/world/sites';
import { LICENSES } from '../inside/open';
import { labEntry } from '../race/labs';
import { nameKey } from '../race/names';
import { modelById, race } from '../race/state';
import { foundBy } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { PageEdit } from '@/contracts/sites';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Artificial Analysis notices that the weights of a model it lists were given away. */
    'ailabs.relabel': { modelId: string };
  }
}

/* The real pages say of a closed model that it is proprietary. Once its weights are open in this world, they say so. */

const HOST = 'artificialanalysis.ai';
const RETRY = 40 * 60_000;
const keyOf = (modelId: string): string => `ailabs.relabel:${modelId}`;
const idOf = (modelId: string, path: string): Id => `opened:aa:${modelId}:${path}`;

const seen = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

/** What stands on the page of one model and is not true any more. */
export function correctionsFor(page: ParentNode, model: LabModel): PageEdit[] {
  const lab = labEntry(model.labId)?.name ?? 'Its maker';
  const terms =
    !model.license || model.license === 'own' || model.license === 'research'
      ? `${lab}’s own license`
      : `the ${LICENSES[model.license].name} license`;
  const said = new Map(
    [...page.querySelectorAll('p')].flatMap((p): [string, Omit<PageEdit, 'selector' | 'was'>][] => {
      const words = seen(p);
      if (/^Proprietary model$/.test(words))
        return [[words, { op: 'html', value: 'Open weights <span class="text-neutral-600">model</span>' }]];
      if (/^No, .{2,80} is proprietary\. The model weights are not publicly available\.$/.test(words))
        return [
          [
            words,
            {
              op: 'text',
              value: `Yes, ${model.name} is open weights. The model weights are publicly available under ${terms} and can be downloaded for self-hosting.`
            }
          ]
        ];
      if (/\bis a proprietary model and .* has not disclosed\b/.test(words) && words.length < 300)
        return [
          [
            words,
            {
              op: 'text',
              value: `The weights of ${model.name} are public. ${lab} has not said how many parameters the model has.`
            }
          ]
        ];
      return [];
    })
  );
  return [...said].map(([was, edit]) => ({ selector: 'p', was, ...edit }));
}

const read = async (path: string): Promise<Document | null> => {
  const response = await fetch(mirror.pageUrl(`https://${HOST}${path}`));
  return response.ok ? new DOMParser().parseFromString(await response.text(), 'text/html') : null;
};

/** False: the site could not be read just now. */
async function relabel(model: LabModel): Promise<boolean> {
  const org = findOrg(HOST);
  const board = await read('/leaderboards/models');
  if (!org || !board) return false;
  const wanted = nameKey(model.name);
  // A model that thinks for longer or shorter has a page for each.
  const slugs = [...board.querySelectorAll('tr[data-model]')].flatMap((row) => {
    const name = row.querySelector('[data-part="name"]')?.textContent ?? '';
    return nameKey(name) === wanted ? (row.getAttribute('data-model') ?? []) : [];
  });
  for (const slug of new Set(slugs)) {
    const path = `/models/${slug}`;
    const page = await read(path);
    if (!page) return false;
    const edits = correctionsFor(page, model);
    if (edits.length)
      saveSiteChange({
        id: idOf(model.id, path),
        host: HOST,
        path,
        byId: orgActor(org).id,
        at: clock.now(),
        summary: `${model.name} is listed as a model with open weights.`,
        edits
      });
  }
  return true;
}

const plan = ({ id }: LabModel): void =>
  void schedule(
    'ailabs.relabel',
    { modelId: id },
    { in: rng(`relabel:${id}`).float(2, 9) * HOUR, key: keyOf(id) }
  );

export const startOpened = (): Unsubscribe[] => [
  // One of this world has no real page there; its entry is drawn with what it is.
  bus.on('race.opened', ({ model }) => {
    if (!foundBy(model.id, 'aa') && model.provenance !== 'simulated') plan(model);
  }),
  bus.on('world.booted', () => {
    for (const [id, { license }] of Object.entries(race.get().changes)) {
      const model = license && modelById(id);
      if (!model || model.provenance === 'simulated' || isScheduled(keyOf(id))) continue;
      if (!sites.get().changes.some((change) => change.id.startsWith(idOf(id, '')))) plan(model);
    }
  }),
  onTask('ailabs.relabel', async ({ modelId }, task) => {
    const model = modelById(modelId);
    if (!model?.openWeights) return;
    const done = await relabel(model).catch(() => false);
    if (!done && waitedFor(task) < 3 * DAY) return { retryIn: RETRY };
  })
];
