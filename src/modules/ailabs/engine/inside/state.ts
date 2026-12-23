import { createSlice } from '@/kernel/slice';
import { capabilityOf } from '../race/releases';
import { modelById } from '../race/state';
import type { Id, Ms } from '@/contracts/common';
import type { LabModel, OpenLicense } from '@/contracts/race';
import type { Candidate } from '../race/pipeline';

/** Somebody who works at the lab. Always invented. `actorId` when the company console knows them. */
export interface Colleague {
  name: string;
  title: string;
  actorId?: Id;
}

/** What one team says about a model, in its own words. */
export interface Voice {
  id: Id;
  who: Colleague;
  team: string;
  stance: 'for' | 'against' | 'torn';
  text: string;
}

/** What the player decided about how a model goes out. */
export interface Launch {
  name: string;
  at: Ms;
  audience: 'all' | 'preview';
  /** Plans of the chat app that get it. */
  planIds: string[];
  inputPerMUsd: number;
  outputPerMUsd: number;
  /** Tokens of context customers get. */
  contextLength: number;
  openWeights: boolean;
  /** Model whose place it takes. */
  replaces?: string;
  /** What the announcement is about, in the player's words. */
  stress: string;
  /** What it is for, where the head of the lab said so. The assistant is told, and so is the public. */
  purpose?: string;
  /** On what terms, when the weights are given away. */
  license?: OpenLicense;
  decidedAt: Ms;
  /** Who was against it when the decision fell. */
  against: Colleague[];
}

/** A model this lab has not released. Everything about it but the candidate is invented by Claude. */
export interface InternalModel {
  id: string;
  labId: Id;
  codename: string;
  /** What it is for, in one sentence. */
  purpose: string;
  keeper: Colleague;
  /** How it talks. */
  manner: string;
  better: string;
  odd: string;
  /** What the staff say about its rough edges. */
  rough: string[];
  candidate: Candidate;
  at: Ms;
  voices?: Voice[];
  /** Questions nobody has answered yet. */
  open?: string[];
  launch?: Launch;
  state: 'inside' | 'planned' | 'never' | 'out';
  /** The model of the world it became. */
  releasedAs?: string;
}

/** Keyed by lab. What went out or was given up stays for the old chats, up to a limit. */
export const inside = createSlice(
  'ailabs_inside',
  () => ({ models: {} as Record<string, InternalModel>, castAt: {} as Record<Id, Ms>, told: [] as string[] }),
  {
    compact: (s) => {
      const all = Object.values(s.models);
      if (all.length <= 60) return s;
      const old = all
        .filter(({ state }) => state === 'never' || state === 'out')
        .sort((a, b) => a.at - b.at)
        .slice(0, all.length - 60);
      const drop = new Set(old.map(({ id }) => id));
      return {
        ...s,
        models: Object.fromEntries(all.filter(({ id }) => !drop.has(id)).map((m) => [m.id, m]))
      };
    }
  }
);

export const isInternal = (id: string | undefined): id is string => !!id?.startsWith('internal/');
export const internalById = (id: string | undefined): InternalModel | undefined =>
  isInternal(id) ? inside.get().models[id] : undefined;
export const editInternal = (id: string, change: (model: InternalModel) => void): void =>
  inside.set((s) => {
    if (s.models[id]) change(s.models[id]);
  });

/** Those that can be talked to today, the one the race holds next first. */
export const internalsOf = (labId: Id, models = inside.get().models): InternalModel[] =>
  Object.values(models)
    .filter((model) => model.labId === labId && (model.state === 'inside' || model.state === 'planned'))
    .sort((a, b) => a.candidate.readyAt - b.candidate.readyAt || (a.id < b.id ? -1 : 1));

const seen = new WeakMap<InternalModel, { base: LabModel; model: LabModel }>();
/** In the shape every other part of the chat apps knows. It never gets into the list of models of the world. */
export function asModel(internal: InternalModel): LabModel | undefined {
  const base = modelById(internal.candidate.basedOn);
  if (!base) return undefined;
  const known = seen.get(internal);
  if (known?.base === base) return known.model;
  const model: LabModel = {
    ...base,
    id: internal.id,
    name: internal.codename,
    labId: internal.labId,
    releasedAt: internal.at,
    capability: capabilityOf(internal.candidate, base),
    blurb: internal.purpose,
    provenance: 'simulated',
    results: undefined,
    replaces: undefined,
    retiredAt: undefined,
    changedAt: undefined
  };
  seen.set(internal, { base, model });
  return model;
}

/** Any model an answer can come from: of the world, or from inside a lab. */
export function anyModel(id: string): LabModel | undefined {
  const internal = internalById(id);
  return internal ? asModel(internal) : modelById(id);
}

/**
 * A model the head of the lab wants and that has nothing behind it yet: a name, a purpose, a price and a day. As soon as
 * the lab has something free it becomes the `launch` of that model, and this entry is gone.
 */
export interface Wanted extends Omit<Launch, 'decidedAt' | 'against' | 'purpose'> {
  id: Id;
  labId: Id;
  purpose: string;
  decidedAt: Ms;
  /** What the lab will have ready next, kept for this plan. */
  candidate?: Candidate;
}
/** What is being filled in, by lab: a page that is loaded again goes on where it was. */
export interface WantedDraft {
  /** The plan that is being changed. */
  about?: string;
  form: Omit<Wanted, 'id' | 'labId' | 'decidedAt' | 'candidate'>;
  input: string;
  output: string;
}
export const wanted = createSlice(
  'ailabs_wanted',
  () => ({
    plans: [] as Wanted[],
    drafts: {} as Record<Id, WantedDraft>,
    /** The model a plan has found: pages and forms that were opened before still know it by the plan. */
    became: {} as Record<Id, string>,
    /** Plans nobody in the company has said anything to yet, the oldest first. */
    unsaid: [] as { labId: Id; id: Id }[]
  }),
  {
    compact: (s) => ({
      ...s,
      plans: s.plans.slice(-40),
      became: Object.fromEntries(Object.entries(s.became).slice(-40)),
      unsaid: s.unsaid.slice(-12)
    })
  }
);
export const wantedOf = (labId: Id, plans = wanted.get().plans): Wanted[] =>
  plans.filter((one) => one.labId === labId).sort((a, b) => a.at - b.at);
