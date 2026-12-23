import { untouched } from '@/mirror';
import { apiOf } from '../data/api';
import { getHub, getHubText } from '../data/client';
import { isText } from './inspect';
import { commit, createRepo, noteCopy, settled } from './repos';
import { findRepo, pathOf } from './state';
import type { RepoType } from '@/contracts/hub';
import type { RepoInfo, TreeEntry } from '../data/api';
import type { Outcome, Upload } from './repos';
import type { RepoRecord } from './types';

/** So many files are read one by one. What a bigger repository has on top of that is listed with its size. */
const MOST_READ = 60;
const PICTURE = /\.(png|jpe?g|gif|webp|svg|ico|woff2?)$/i;
const SMALL = 1_500_000;

/** What git keeps in place of a big file. The size is right, the numbers inside stay on the real Hub. */
const pointer = (entry: TreeEntry): string =>
  `version https://git-lfs.github.com/spec/v1\noid sha256:${entry.lfs?.oid ?? entry.oid ?? ''}\nsize ${entry.lfs?.size ?? entry.size}\n`;

const toBytes = (body: string): Uint8Array => Uint8Array.from(atob(body), (letter) => letter.charCodeAt(0));

async function contentOf(type: RepoType, id: string, entry: TreeEntry): Promise<string | Uint8Array> {
  const address = `${pathOf(type, id)}/resolve/main/${entry.path.split('/').map(encodeURIComponent).join('/')}`;
  if (!entry.lfs && isText(entry.path, entry.size)) {
    const { text, truncated } = await getHubText(address);
    if (text !== null && !truncated) return text;
  }
  // A page without its pictures is not a copy of it.
  if (type === 'space' && PICTURE.test(entry.path) && (entry.lfs?.size ?? entry.size) < SMALL) {
    const answer = await untouched
      .raw(`https://huggingface.co${address}`, { base64: true })
      .catch(() => null);
    if (answer?.status === 200 && !answer.truncated)
      return answer.encoding ? toBytes(answer.body) : answer.body;
  }
  return pointer(entry);
}

async function filesOfReal(type: RepoType, id: string): Promise<Upload[] | null> {
  const tree = await getHub<TreeEntry[]>(`${apiOf(type, id)}/tree/main?recursive=true`);
  const files = tree.data?.filter((entry) => entry.type === 'file' && entry.path !== '.gitattributes');
  if (!files) return null;
  const read = files.slice(0, MOST_READ);
  const out: Upload[] = files
    .slice(MOST_READ)
    .map((entry) => ({ path: entry.path, content: pointer(entry) }));
  for (let i = 0; i < read.length; i += 6)
    out.push(
      ...(await Promise.all(
        read
          .slice(i, i + 6)
          .map(async (entry) => ({ path: entry.path, content: await contentOf(type, id, entry) }))
      ))
    );
  return out;
}

const filesOfOurs = ({ files, volume }: RepoRecord): Upload[] =>
  files
    .filter(({ path }) => path !== '.gitattributes')
    .map(({ path, size, nominal }) => ({
      path,
      from: { volume, path: `/${path}` },
      ...(nominal && { size })
    }));

/** "Duplicate this Space": an own repository with the same files, which then goes its own way. */
export async function duplicate(input: {
  type: RepoType;
  from: string;
  to: string;
  private: boolean;
}): Promise<Outcome<{ repo: RepoRecord }>> {
  const { type, from, to } = input;
  const ours = findRepo(type, from);
  if (ours) await settled(ours.key);
  const source = findRepo(type, from);
  const add = source ? filesOfOurs(source) : await filesOfReal(type, from);
  if (!add) return { ok: false, error: `The files of ${from} could not be read just now. Try again.` };
  const info = source ? null : (await getHub<RepoInfo>(apiOf(type, from))).data;
  const made = createRepo({ id: to, type, private: input.private });
  if (!made.ok) return made;
  const done = await commit(made.repo.key, { title: `Duplicate from ${from}`, add, quiet: true });
  if (!done.ok) return done;
  noteCopy(made.repo.key, source?.id ?? info?.id ?? from, done.sha);
  return { ok: true, repo: findRepo(type, to) ?? made.repo };
}
