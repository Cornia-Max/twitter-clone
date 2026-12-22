import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { DAY, HOUR } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { findActor } from '@/world/actors';
import { findOrg, orgActor } from '@/world/orgs';
import { compact } from '@/ui/format';
import { setMeta } from './card';
import { namespaceOf } from './me';
import { commit, createRepo } from './repos';
import type { LabModel } from '@/contracts/race';
import type { Person } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A lab of this world puts the weights it announced on the Hub. */
    'huggingface.release': { model: LabModel };
  }
}

const SYSTEM = `Write the README body (Markdown, no YAML header) of the official Hugging Face model card for a model a lab has just released in this world. Use only the supplied facts. Benchmarks, dates, sizes or partners that are not supplied do not exist: leave such sections out. Usual parts: one paragraph on what it is, what it is for, how to load it with transformers, limitations, licence. Sober, in the house style of that lab's real cards. Under 350 words.`;

onTask('huggingface.release', async ({ model }, task) => {
  const lab = tryService('race')
    ?.labs()
    .find(({ id }) => id === model.labId);
  const org = lab && (findOrg(lab.name) ?? findOrg(lab.xHandle ?? '') ?? findOrg(lab.chatHost ?? ''));
  const namespace = org && namespaceOf(org.domain);
  if (!lab || !org || !namespace) return;
  const weights = model.params ? Math.round(model.params * 2) : 0;
  const facts = `Lab: ${lab.name}. Model: ${model.name}. Context length: ${compact(model.contextLength)} tokens.${model.params ? ` Parameters: ${compact(model.params)}.` : ''} ${model.blurb}`;
  let body = `# ${model.name}\n\n${model.blurb}\n`;
  if (brainAvailable('ambient'))
    try {
      body = await brain.text({
        task: 'huggingface.release',
        lane: 'ambient',
        system: SYSTEM,
        prompt: `<facts>\n${facts}\n</facts>`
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
  const id = `${namespace}/${model.name
    .replace(/[^\w.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')}`;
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
        content: setMeta(`\n${body.trim()}\n`, {
          library_name: 'transformers',
          pipeline_tag: 'text-generation',
          license: 'other',
          license_name: `${namespace}-license`
        })
      },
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
});

export const startReleases = (): (() => void)[] => [
  bus.on('race.release', (model) => {
    if (!model.openWeights || model.provenance !== 'simulated') return;
    schedule('huggingface.release', { model }, { in: 1000 * 60, key: `hf.release:${model.id}` });
  })
];
