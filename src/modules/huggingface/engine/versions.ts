import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { setMeta } from './card';
import { commit, createRepo, deleteRepo, noteInvented } from './repos';
import { findRepo } from './state';
import type { Person, RepoRecord } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody who does so with every open model puts a smaller version of a new one on the Hub. */
    'huggingface.version': { of: string; by: string };
  }
}

/** The bits a number takes in each file of a GGUF repository, as llama.cpp makes them. */
const QUANTS: [string, number][] = [
  ['Q8_0', 8.5],
  ['Q6_K', 6.6],
  ['Q5_K_M', 5.7],
  ['Q4_K_M', 4.85],
  ['Q3_K_M', 3.9],
  ['IQ2_M', 2.7]
];
const pointer = (size: number): string =>
  `version https://git-lfs.github.com/spec/v1\noid sha256:${'0'.repeat(64)}\nsize ${size}\n`;
const gigabytes = (bytes: number): string => `${(bytes / 1e9).toFixed(2)}GB`;

/** Accounts that convert every model worth it. Their pages come out of a script, so they are the same every time. */
const CONVERTERS: Record<
  string,
  (
    id: string,
    name: string,
    params: number
  ) => { repo: string; card: string; files: [string, number][]; library: string }
> = {
  bartowski: (id, name, params) => {
    const files = QUANTS.map(([quant, bits]): [string, number] => [
      `${name}-${quant}.gguf`,
      Math.round((params * bits) / 8)
    ]);
    return {
      repo: `bartowski/${id.replace('/', '_')}-GGUF`,
      library: 'gguf',
      files,
      card: `## Llamacpp imatrix Quantizations of ${name} by ${id.split('/')[0]}\n\nOriginal model: https://huggingface.co/${id}\n\nAll quants made using imatrix option.\n\n| Filename | Quant type | File Size |\n| --- | --- | --- |\n${files.map(([file, size], i) => `| ${file} | ${QUANTS[i][0]} | ${gigabytes(size)} |`).join('\n')}\n`
    };
  },
  'mlx-community': (id, name, params) => ({
    repo: `mlx-community/${name}-4bit`,
    library: 'mlx',
    files: [['model.safetensors', Math.round((params * 4.5) / 8)]],
    card: `# mlx-community/${name}-4bit\n\nThis model was converted to MLX format from [\`${id}\`](https://huggingface.co/${id}) using mlx-lm.\nRefer to the [original model card](https://huggingface.co/${id}) for more details on the model.\n`
  })
};

/** Within a day or so there are versions for smaller computers, as for every open model people care about. */
export function expectVersions(of: string): void {
  const dice = rng(`versions:${of}`);
  for (const by of Object.keys(CONVERTERS))
    schedule(
      'huggingface.version',
      { of, by },
      { in: dice.float(3, 30) * HOUR, key: `hf.version:${by}:${of}` }
    );
}

/** Only what the Hub itself puts into a new repository: nothing was pushed. */
const isBare = (repo: RepoRecord | undefined): repo is RepoRecord =>
  !!repo && repo.by === 'simulated' && repo.files.every(({ path }) => path === '.gitattributes');

/** Whoever finds that their page came out empty pushes once more. */
export function refillVersions(of: string): void {
  for (const [by, make] of Object.entries(CONVERTERS))
    if (isBare(findRepo('model', make(of, of.split('/')[1], 0).repo)))
      schedule('huggingface.version', { of, by }, { in: 5 * MINUTE, key: `hf.version:${by}:${of}` });
}

onTask('huggingface.version', async ({ of, by }, task) => {
  const original = findRepo('model', of);
  const params =
    original?.inspection.params ?? (original?.files.reduce((sum, { size }) => sum + size, 0) ?? 0) / 2;
  // Whoever takes the model down again before that is too early for them.
  if (!original || original.private || original.deletedAt || original.gated === 'manual' || !params) return;
  const made = CONVERTERS[by]?.(of, of.split('/')[1], params);
  if (!made) return;
  const person: Person = { name: by, provenance: 'simulated' };
  const repo = createRepo({
    id: made.repo,
    type: 'model',
    at: Math.min(task.at, clock.now()),
    by: { provenance: 'simulated', person }
  });
  // One that stayed empty is filled now.
  const bare = findRepo('model', made.repo);
  const target = repo.ok ? repo.repo : isBare(bare) ? bare : null;
  if (!target) return;
  const pushed = await commit(target.key, {
    title: 'Upload folder using huggingface_hub',
    author: person,
    at: task.at,
    add: [
      {
        path: 'README.md',
        content: setMeta(`\n${made.card}`, {
          base_model: of,
          base_model_relation: 'quantized',
          library_name: made.library,
          pipeline_tag: original.meta.pipeline ?? 'text-generation',
          ...(original.meta.license && { license: original.meta.license }),
          // Terms of its maker's own have a name and a text, and both go along.
          ...(original.meta.license === 'other' && {
            license_name: original.meta.licenseName ?? 'license',
            license_link:
              original.meta.licenseLink && /^https?:/.test(original.meta.licenseLink)
                ? original.meta.licenseLink
                : `https://huggingface.co/${of}/blob/main/LICENSE`
          })
        })
      },
      ...made.files.map(([path, size]) => ({ path, size, content: pointer(size) }))
    ]
  });
  if (!pushed.ok) {
    console.error(`[huggingface] ${made.repo}: ${pushed.error}`);
    deleteRepo(target.key);
    return;
  }
  if (original.sizeInvented) noteInvented(target.key);
});
