import { clock, DAY } from '@/kernel/clock';
import { bytes, compact } from '@/ui/format';
import { libraryOf, pipelineOf, relationOf, splitCard } from './card';
import { gainedSince, lastMonth, totalAt } from './growth';
import { isText } from './inspect';
import { hasWork, readFile } from './repos';
import { commits, grantOf, threads } from './state';
import type { RepoRecord, Thread } from './types';

const ago = (at: number, now = clock.now()): string => {
  const days = (now - at) / DAY;
  return days < 1 ? `${Math.max(1, Math.round(days * 24))} hours ago` : `${Math.round(days)} days ago`;
};

export const threadsOf = (key: string): Thread[] =>
  Object.values(threads.get().byId)
    .filter((thread) => thread.key === key)
    .sort((a, b) => b.num - a.num);

const WORTH_READING =
  /(^|\/)(config\.json|adapter_config\.json|generation_config\.json|training_args\.json|requirements\.txt|app\.py|index\.html|train[\w-]*\.py|[\w-]+\.py|[\w-]+\.ya?ml|[\w-]+\.(jsonl|csv))$/;

/** Everything a visitor of the page could see, as facts. What the player wrote is fenced off as data. */
export async function dossier(repo: RepoRecord, options: { files?: boolean } = {}): Promise<string> {
  const now = clock.now();
  const { meta, inspection, files, type } = repo;
  const { yaml, body } = splitCard(repo.readme ?? '');
  const relation = relationOf(meta, files);
  const missing = [
    !repo.readme && 'there is no README.md',
    repo.readme &&
      yaml === null &&
      'the README has no YAML metadata, so the page shows no licence, task or tags',
    repo.readme && !meta.license && 'no licence is given',
    !hasWork(files) && 'the repo contains nothing but its first files',
    type === 'model' &&
      files.some(({ path }) => /\.safetensors$/.test(path)) &&
      !files.some(({ path }) => /config\.json$/.test(path)) &&
      'there are weights but no config.json',
    type === 'model' &&
      inspection.architecture &&
      !files.some(({ path }) => /tokenizer|spiece|vocab/.test(path)) &&
      'no tokenizer files',
    files.some(({ path }) => /pytorch_model.*\.bin$|\.pt$|\.pkl$/.test(path)) &&
      'some files are pickles, which many people refuse to load'
  ].filter(Boolean);
  const facts = [
    `${type} "${repo.id}", published ${ago(repo.publishedAt ?? repo.createdAt)}, last commit ${ago(repo.updatedAt)}`,
    `downloads last month: ${lastMonth(repo.growth, now)}; likes: ${totalAt(repo.growth, 'likes', now)} (${gainedSince(repo.growth, 'likes', now - 7 * DAY, now)} this week)`,
    meta.license && `licence: ${meta.license}${meta.licenseName ? ` (${meta.licenseName})` : ''}`,
    repo.gated &&
      `gated: people have to ask for access (${repo.gated === 'auto' ? 'given at once' : 'approved by hand'})`,
    type === 'model' && libraryOf(meta, files) && `library: ${libraryOf(meta, files)}`,
    type === 'model' && pipelineOf(meta, inspection) && `task: ${pipelineOf(meta, inspection)}`,
    relation && `${relation} of ${meta.baseModels.join(', ')}`,
    meta.datasets.length && `trained on: ${meta.datasets.join(', ')}`,
    inspection.params &&
      `parameters, counted from the files: ${compact(inspection.params)} (${Object.keys(inspection.dtypes ?? {}).join(', ')})`,
    inspection.architecture &&
      `architecture: ${inspection.architecture}, context ${inspection.contextLength ?? 'not stated'}`,
    type === 'space' &&
      `Space: ${meta.sdk ?? 'no sdk set'}, hardware ${grantOf(repo.key)?.hardware ?? 'cpu-basic'}`,
    meta.results.length &&
      `scores the author claims: ${meta.results.map((r) => `${r.dataset} ${r.metric} ${r.value}`).join('; ')} (nobody has verified them)`,
    missing.length && `what is off: ${missing.join('; ')}`
  ].filter(Boolean);
  const listing = files
    .slice(0, 45)
    .map(({ path, size }) => `${path} (${bytes(size)})`)
    .join('\n');
  const log = (commits.get().byKey[repo.key] ?? [])
    .slice(0, 6)
    .map(({ title, author, at }) => `${ago(at)} ${author.name}: ${title}`)
    .join('\n');
  const short = (text = ''): string => text.replace(/\s+/g, ' ').trim().slice(0, 260);
  const known = threadsOf(repo.key)
    .slice(0, 15)
    .map(({ num, title, author, status, pull, events }) => {
      const said = events.filter(({ kind, hidden }) => kind === 'comment' && !hidden);
      const last = said.length > 1 ? said[said.length - 1] : undefined;
      return [
        `#${num} ${pull ? 'pull request' : 'discussion'} "${title}" by ${author.name}, ${status}, ${said.length} comments: ${short(said[0]?.text)}`,
        last && `  last, ${last.author.name}: ${short(last.text)}`
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  let room = 7000;
  const excerpts: string[] = [];
  if (options.files !== false)
    for (const file of files) {
      if (room < 500 || !WORTH_READING.test(file.path) || file.nominal || !isText(file.path, file.size))
        continue;
      const text = (await readFile(repo, file.path).catch(() => '')).slice(0, Math.min(2200, room));
      if (!text) continue;
      excerpts.push(`<file path="${file.path}">\n${text}\n</file>`);
      room -= text.length;
    }
  return [
    `<repo>\n${facts.join('\n')}\n</repo>`,
    `<files total="${files.length}">\n${listing}\n</files>`,
    log && `<commits>\n${log}\n</commits>`,
    known && `<community_tab>\n${known}\n</community_tab>`,
    `<readme>\n${yaml ? `---\n${yaml.slice(0, 1800)}\n---\n` : ''}${body.slice(0, 7000) || '(empty)'}\n</readme>`,
    ...excerpts
  ]
    .filter(Boolean)
    .join('\n');
}
