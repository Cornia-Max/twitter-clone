import { useEffect, useState } from 'react';
import { brainState } from '@/brain';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { saveProfile } from '@/modules/x/engine/accounts';
import { Bench } from '@/os/bench';
import { Media } from '@/ui/media';
import { parseVfsUrl } from '@/ui/media-url';
import { getActor } from '@/world/actors';
import { findOrg, orgActor } from '@/world/orgs';
import { draw, foundBy, look, shown } from '@/world/pictures';
import { setUp } from '@/world/pictures/easel';
import { dataUrlOf, load } from '@/world/pictures/files';
import { sheetOf } from '@/world/pictures/film';
import { softness } from '@/world/pictures/prints';
import { secrets } from '@/world/settings';
import type { Actor } from '@/contracts/actors';
import type { MediaItem } from '@/contracts/common';
import type { ModuleDef } from '@/contracts/module';
import type { DrawRequest } from '@/world/pictures';

const field = 'w-full rounded-md bg-white/8 px-3 py-2 text-[13px] text-white outline-none';

interface Job extends Omit<DrawRequest, 'by' | 'from'> {
  /** Of a real account. */
  handle?: string;
  /** Or somebody invented. */
  person?: Partial<Actor>;
  from?: { url: string; what: string }[];
  key?: string;
}

const remote = (url: string): MediaItem => ({ id: url, kind: 'image', url, provenance: 'mirrored' });

async function work({ handle, person, from, key, ...request }: Job): Promise<MediaItem | null> {
  if (key) secrets.set((s) => void (s.anthropicKey = key));
  const org = handle ? findOrg(handle) : undefined;
  let profile = handle && !org ? await mirror.xProfile(handle) : null;
  for (let more = 5; handle && !org && !profile && more; more--) {
    await new Promise((done) => setTimeout(done, 10_000));
    profile = await mirror.xProfile(handle);
  }
  const by = org
    ? orgActor(org)
    : profile
      ? getActor(saveProfile(profile).actorId ?? '')
      : person && ({ id: person.name, kind: 'persona', real: false, handles: {}, ...person } as Actor);
  return draw({ ...request, by, from: from?.map(({ url, what }) => ({ item: remote(url), what })) });
}

/** For scripts: draws and hands over the files. */
async function deliver(job: Job): Promise<unknown> {
  const item = await work(job);
  const file = item && parseVfsUrl(item.url);
  if (!file) return null;
  const bytes = await vfs.read(file.volume, file.path);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    item,
    picture: btoa(text),
    page: await vfs.readText(file.volume, file.path.replace(/\.\w+$/, '.html'))
  };
}

/** For scripts: turns a page that Claude wrote into a picture again, without asking anybody. */
async function paint(
  html: string,
  width: number,
  height: number,
  refs: { seen: string; url: string }[] = []
): Promise<unknown> {
  const material = await Promise.all(
    refs.map(async ({ seen, url }) => ({
      picture: (await load(remote(seen), 560))!,
      full: () => dataUrlOf(url)
    }))
  );
  const shot = async (
    page: string
  ): Promise<{ flaws: string[]; picture: string; mended: string[] } | null> => {
    const easel = await setUp(page, material, { width, height });
    if (!easel) return null;
    try {
      const flaws = await easel.flaws();
      const picture = (await easel.paint(width)).toDataURL('image/png').split(',')[1];
      return { flaws, picture, mended: easel.mended() };
    } finally {
      easel.close();
    }
  };
  const first = await shot(html);
  return first && { ...first, mended: await Promise.all(first.mended.map(shot)) };
}

/** For scripts: is it a photograph or a drawing? */
const soft = async (urls: string[]): Promise<(number | null)[]> =>
  Promise.all(
    urls.map(async (url) => {
      const picture = await load(remote(url), 900);
      return picture && softness(picture.canvas);
    })
  );

/** For scripts: the sheet Claude gets to see, and what it makes of it. */
async function tell(item: MediaItem, words?: string, key?: string): Promise<unknown> {
  if (key) secrets.set((s) => void (s.anthropicKey = key));
  if (words) foundBy(item, words);
  const sheet = (await sheetOf(item)) ?? (await load(item));
  await look([item], 'live');
  return { sheet: sheet?.dataUrl, shown: shown(item) };
}

/** Development: what Claude sees in a picture, and what it draws for whom. */
function Studio(): React.JSX.Element {
  const [handle, setHandle] = useState('AnthropicAI');
  const [brief, setBrief] = useState(
    'Announcement picture for the partnership of Anthropic and Alex Labs, a small AI company in Kingston, Jamaica.'
  );
  const [source, setSource] = useState('');
  const [result, setResult] = useState<MediaItem | null>();
  const [sight, setSight] = useState('');
  const problem = brainState.use((s) => s.problem);
  useEffect(
    () => void Object.assign(window, { __studio: deliver, __paint: paint, __soft: soft, __look: tell }),
    []
  );

  const run = async (): Promise<void> => {
    setResult(undefined);
    setResult(
      await work({ brief, handle, from: source ? [{ url: source, what: 'the original' }] : undefined })
    );
  };
  const see = async (): Promise<void> => {
    if (!source) return;
    await look([remote(source)]);
    setSight(shown(remote(source)) ?? 'nothing');
  };
  return (
    <div className='flex h-full flex-col gap-3 overflow-y-auto bg-neutral-950 p-4 text-white'>
      <input
        className={field}
        value={handle}
        onChange={(e) => setHandle(e.target.value)}
        placeholder='X handle'
      />
      <textarea className={field} rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} />
      <input
        className={field}
        value={source}
        onChange={(e) => setSource(e.target.value)}
        placeholder='Address of a picture to look at or to work with'
      />
      <div className='flex gap-2'>
        <button className='rounded-md bg-sky-600 px-4 py-2 text-[13px]' onClick={() => void run()}>
          Draw
        </button>
        <button className='rounded-md bg-white/10 px-4 py-2 text-[13px]' onClick={() => void see()}>
          Look at it
        </button>
      </div>
      {problem && <p className='text-[13px] text-amber-300'>{problem.message}</p>}
      {sight && <p className='text-[13px]'>{sight}</p>}
      {result === null && <p className='text-[13px]'>No picture.</p>}
      {result && (
        <figure>
          <Media item={result} className='w-full rounded-lg' />
          <figcaption className='mt-1 text-[12px] text-white/60'>
            {result.alt} ({result.provenance})
          </figcaption>
        </figure>
      )}
    </div>
  );
}

const bench: ModuleDef = {
  id: 'pictures-bench',
  apps: [{ id: 'pictures-bench', name: 'Pictures', brand: 'claude', component: Studio, preinstalled: true }]
};
const modules = [bench];

export default function PicturesBench(): React.JSX.Element {
  return <Bench modules={modules} />;
}
