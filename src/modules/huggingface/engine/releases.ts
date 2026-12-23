import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { DAY, HOUR } from '@/kernel/clock';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { findActor } from '@/world/actors';
import { findOrg, orgActor } from '@/world/orgs';
import { compact } from '@/ui/format';
import { setMeta } from './card';
import { namespaceOf } from './me';
import { commit, createRepo, deleteRepo, noteInvented, setGated } from './repos';
import { findRepo } from './state';
import { expectVersions, refillVersions } from './versions';
import type { LabModel, OpenLicense } from '@/contracts/race';
import type { Person } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A lab of this world puts the weights it announced on the Hub. */
    'huggingface.release': { model: LabModel; gated?: boolean; text?: string };
  }
}

const SYSTEM = `Write the README body (Markdown, no YAML header) of the official Hugging Face model card for a model a lab has just released in this world. Use only the supplied facts. Benchmarks, dates, sizes or partners that are not supplied do not exist: leave such sections out. Usual parts: one paragraph on what it is, what it is for, how to load it with transformers, limitations, licence. Sober, in the house style of that lab's real cards. Under 350 words.`;

/** As the Hub writes them, and what the file next to the weights says. */
const TERMS: Record<OpenLicense, { license: string; named?: string; words: string }> = {
  'apache-2.0': {
    license: 'apache-2.0',
    words:
      'Licensed under the Apache License, Version 2.0. You may use, change and distribute it, also in products you sell, if you keep this notice and say what you changed. The full text: https://www.apache.org/licenses/LICENSE-2.0'
  },
  mit: {
    license: 'mit',
    words:
      'MIT License. You may use, copy, change, merge, publish, distribute and sell it, if you keep this notice. The full text: https://opensource.org/license/mit'
  },
  own: { license: 'other', named: 'license', words: '' },
  research: {
    license: 'other',
    named: 'research-license',
    words:
      'For research and evaluation only. No commercial use, neither of the weights nor of what is made with them.'
  }
};

/** Stands in the card itself, so that everybody who reads or copies it knows. */
const madeUp = (lab: string, params = 0): string =>
  `\n## Size\n\n${lab} has never said how large the real model is. The ${compact(params)} parameters and the file sizes here were made up for this simulation.\n`;

const addressOf = (namespace: string, name: string): string =>
  `${namespace}/${name
    .replace(/[^\w.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')}`;
const orgOfLab = (labId: string): ReturnType<typeof findOrg> => {
  const lab = tryService('race')
    ?.labs()
    .find(({ id }) => id === labId);
  return lab && (findOrg(lab.name) ?? findOrg(lab.xHandle ?? '') ?? findOrg(lab.chatHost ?? ''));
};

/** Models that were given away before a made-up size was marked as one, and versions of them that came out empty. */
function mend(): void {
  for (const model of tryService('race')?.models() ?? []) {
    if (!model.openWeights || !model.license) continue;
    const namespace = namespaceOf(orgOfLab(model.labId)?.domain ?? '');
    const repo = namespace && findRepo('model', addressOf(namespace, model.name));
    if (!repo || repo.by !== 'simulated') continue;
    if (model.sizeInvented && !repo.sizeInvented) noteInvented(repo.key);
    refillVersions(repo.id);
  }
}

onTask('huggingface.release', async ({ model, gated, text }, task) => {
  const lab = tryService('race')
    ?.labs()
    .find(({ id }) => id === model.labId);
  const org = orgOfLab(model.labId);
  const namespace = org && namespaceOf(org.domain);
  if (!lab || !org || !namespace) return;
  const weights = model.params ? Math.round(model.params * 2) : 0;
  // Weights that are given away later come with a word of the lab, a new model does not.
  const opened = text !== undefined;
  const terms = model.license && TERMS[model.license];
  const conditions = [terms?.words, text].filter(Boolean).join('\n\n');
  const facts = `Lab: ${lab.name}. Model: ${model.name}.${terms ? (opened ? ` Until now it ran only with ${lab.name}; today its weights were given away for good, ${gated ? 'to everybody who leaves a name and an address, ' : ''}on these terms: ${conditions}` : ` It is new, and its weights are open from the first day. ${conditions}`) : ''} Context length: ${compact(model.contextLength)} tokens.${model.params && !model.sizeInvented ? ` Parameters: ${compact(model.params)}.` : ''} ${model.blurb}${model.sizeInvented ? ` Leave out how large it is, with every word about parameters: a section of its own on that is added below your text.` : ''}`;
  const id = addressOf(namespace, model.name);
  let body = `# ${model.name}\n\n${model.blurb}\n`;
  // Somebody has just given the order and looks for the page.
  const lane = terms || skipping() ? 'react' : 'ambient';
  if (brainAvailable(lane))
    try {
      body = await brain.text({
        task: 'huggingface.release',
        lane,
        system: SYSTEM,
        prompt: `<facts>\n${facts}\nAddress: https://huggingface.co/${id}\n</facts>`
      });
    } catch (error) {
      if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < DAY)
        return { retryIn: HOUR };
    }
  const actor = (org.x && findActor('x', org.x)) || orgActor(org);
  const person: Person = {
    name: namespace,
    avatarUrl: actor.avatarUrl,
    actorId: actor.id,
    provenance: 'simulated'
  };
  const made = createRepo({
    id,
    type: 'model',
    at: task.at,
    by: { provenance: 'simulated', actorId: actor.id, person }
  });
  if (!made.ok) return;
  const shards = Math.max(1, Math.ceil(weights / 5e9));
  await commit(made.repo.key, {
    title: 'Upload folder using huggingface_hub',
    author: person,
    at: task.at,
    add: [
      {
        path: 'README.md',
        content: setMeta(`\n${body.trim()}\n${model.sizeInvented ? madeUp(lab.name, model.params) : ''}`, {
          library_name: 'transformers',
          pipeline_tag: 'text-generation',
          license: terms?.license ?? 'other',
          ...((!terms || terms.named) && {
            license_name: `${namespace}-${terms?.named ?? 'license'}`,
            ...(conditions && { license_link: 'LICENSE' })
          })
        })
      },
      ...(conditions ? [{ path: 'LICENSE', content: `${conditions}\n` }] : []),
      ...(weights
        ? [
            {
              path: 'config.json',
              content: `${JSON.stringify(
                {
                  model_type: namespace.toLowerCase(),
                  architectures: [`${namespace.replace(/\W/g, '')}ForCausalLM`],
                  max_position_embeddings: model.contextLength,
                  torch_dtype: 'bfloat16'
                },
                null,
                2
              )}\n`
            }
          ]
        : []),
      ...(weights
        ? Array.from({ length: Math.min(shards, 200) }, (_, i) => {
            const size = Math.round(weights / Math.min(shards, 200));
            return {
              path:
                shards === 1
                  ? 'model.safetensors'
                  : `model-${String(i + 1).padStart(5, '0')}-of-${String(Math.min(shards, 200)).padStart(5, '0')}.safetensors`,
              size,
              content: `version https://git-lfs.github.com/spec/v1\noid sha256:${'0'.repeat(64)}\nsize ${size}\n`
            };
          })
        : [])
    ]
  });
  if (model.sizeInvented) noteInvented(made.repo.key);
  if (gated) setGated(made.repo.key, 'auto');
  if (weights) expectVersions(id);
});

export const startReleases = (): (() => void)[] => [
  bus.on('world.booted', mend),
  bus.on('race.opened', ({ model, gated, text }) =>
    schedule('huggingface.release', { model, gated, text }, { in: 20_000, key: `hf.release:${model.id}` })
  ),
  bus.on('race.release', (model) => {
    if (!model.openWeights || model.provenance !== 'simulated') return;
    schedule('huggingface.release', { model }, { in: 1000 * 60, key: `hf.release:${model.id}` });
  }),
  bus.on('race.unsaid', (model) => {
    cancelTask(`hf.release:${model.id}`);
    const namespace = namespaceOf(orgOfLab(model.labId)?.domain ?? '');
    const repo = namespace && findRepo('model', addressOf(namespace, model.name));
    if (repo && repo.by === 'simulated') deleteRepo(repo.key);
  })
];
