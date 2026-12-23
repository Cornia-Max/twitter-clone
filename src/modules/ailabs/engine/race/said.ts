import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { indexOf } from './capability';
import { LABS } from './labs';
import { lineOf, nameKey, slugOf } from './names';
import { bringOut } from './releases';
import { sizeOf } from './size';
import { allModels, changeModel, liveModels, modelById, race } from './state';
import type { LabModel, RaceService, SaidModel } from '@/contracts/race';
import type { LabEntry } from './labs';

/*
 * What a story of the player says about a model is true in this world, and then it is true wherever one would look for
 * it. It comes with the price and the terms the story gives it, never with a result: nobody has measured it.
 */

const bare = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** 'DeepSeek', 'Google', 'xAI', 'Alibaba Qwen': as people call them. */
export function labNamed(maker: string): LabEntry | undefined {
  const wanted = bare(maker);
  if (wanted.length < 2) return undefined;
  const keys = ({ id, name, xHandle, domain, vendors }: LabEntry): string[] =>
    [id, name, xHandle ?? '', domain, ...vendors].map(bare);
  return (
    LABS.find((lab) => keys(lab).includes(wanted)) ??
    LABS.find(
      ({ id, name }) => wanted.length > 3 && (wanted.startsWith(bare(id)) || wanted.includes(bare(name)))
    ) ??
    LABS.find(({ name }) => wanted.length > 3 && bare(name).startsWith(wanted)) ??
    // Qwen is Alibaba's, Muse is Meta's.
    (/alibaba/.test(wanted) ? LABS.find(({ id }) => id === 'qwen') : undefined)
  );
}

/** The model it would stand next to: the newest of its own line, else the lab's best. */
function siblingOf(name: string, lab: LabEntry): LabModel | undefined {
  const own = liveModels().filter(({ labId }) => labId === lab.id);
  const { line } = lineOf(name);
  const best = (list: LabModel[]): LabModel | undefined =>
    list.length ? list.reduce((a, b) => (indexOf(b.capability) > indexOf(a.capability) ? b : a)) : undefined;
  return own.find((model) => lineOf(model.name).line === line) ?? best(own) ?? best(allModels().slice(-20));
}

/** 'DeepSeek DeepSeek V5' and 'deepseek v5' are DeepSeek V5; what the lab writes in its own names stays. */
function nameOf(said: string, lab: LabEntry): string {
  const clean = oneLine(said).slice(0, 48);
  const twice = new RegExp(
    `^${lab.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?=${lab.name.split(' ')[0]}\\b)`,
    'i'
  );
  return clean.replace(twice, '');
}

export const said: RaceService['said'] = (model, { facts, at, size, quiet }) => {
  const lab = labNamed(model.maker);
  const name = lab && nameOf(model.name, lab);
  if (!lab || !name) return undefined;
  const there = allModels().find((one) => one.labId === lab.id && nameKey(one.name) === nameKey(name));
  if (there) return change(there, model, at);
  if (model.what === 'withdrawn' || !race.get().startedAt) return undefined;

  const like = siblingOf(name, lab);
  if (!like) return undefined;
  const id = `${lab.vendors[0]}/${slugOf(name)}`;
  if (modelById(id)) return undefined;
  const input = clamp(model.inputPerMUsd ?? like.inputPerMUsd, 0, 1000);
  const output = Math.max(input, clamp(model.outputPerMUsd ?? like.outputPerMUsd, 0, 5000));
  const openWeights = model.openWeights ?? (model.license !== undefined || like.openWeights);
  const made: LabModel = {
    id,
    labId: lab.id,
    name,
    releasedAt: at,
    capability: like.capability,
    contextLength: clamp(Math.round(model.contextLength ?? like.contextLength), 1_000, 100_000_000),
    inputPerMUsd: input,
    outputPerMUsd: output,
    openWeights,
    ...(openWeights && model.license && { license: model.license }),
    // Its files need a size. Where the story gives none it is made up, and marked as that.
    ...(model.params
      ? { params: clamp(model.params, 1e6, 1e14) }
      : openWeights && { params: like.params ?? sizeOf(output), sizeInvented: true as const }),
    blurb: oneLine(model.blurb).slice(0, 280) || `${name} is a language model by ${lab.name}.`,
    provenance: 'simulated',
    unmeasured: true
  };
  if (quiet) {
    race.set((s) => void (s.sims = [...s.sims, made]));
    return '';
  }
  return bringOut(made, facts, at, size).id;
};

/** What only came into this world through a story leaves it with the story. */
export const unsaid: RaceService['unsaid'] = (models) => {
  for (const { maker, name } of models) {
    const lab = labNamed(maker);
    const gone = race
      .get()
      .sims.find((one) => one.unmeasured && one.labId === lab?.id && nameKey(one.name) === nameKey(name));
    if (!gone) continue;
    race.set((s) => void (s.sims = s.sims.filter(({ id }) => id !== gone.id)));
    bus.emit('race.unsaid', gone);
  }
};

/** It was there already: only what the story says about it changes. */
function change(there: LabModel, model: SaidModel, at: number): '' {
  const now = clock.now();
  const { inputPerMUsd, outputPerMUsd, license, what } = model;
  const input = inputPerMUsd ?? there.inputPerMUsd;
  if (what === 'withdrawn') changeModel(there.id, { retiredAt: Math.min(at, now), at: now });
  else if (
    inputPerMUsd !== undefined ||
    outputPerMUsd !== undefined ||
    (model.openWeights && !there.openWeights)
  )
    changeModel(there.id, {
      ...((inputPerMUsd !== undefined || outputPerMUsd !== undefined) && {
        inputPerMUsd: input,
        outputPerMUsd: Math.max(input, outputPerMUsd ?? there.outputPerMUsd)
      }),
      ...(model.openWeights && { openWeights: true as const, ...(license && { license }) }),
      at: now
    });
  return '';
}
