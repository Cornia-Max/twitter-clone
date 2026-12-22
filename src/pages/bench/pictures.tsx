import { useState } from 'react';
import { brainState } from '@/brain';
import { Bench } from '@/os/bench';
import { Media } from '@/ui/media';
import { findOrg, orgActor } from '@/world/orgs';
import { draw, look, shown } from '@/world/pictures';
import type { MediaItem } from '@/contracts/common';
import type { ModuleDef } from '@/contracts/module';

const field = 'w-full rounded-md bg-white/8 px-3 py-2 text-[13px] text-white outline-none';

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

  const original: MediaItem | undefined = source
    ? { id: 'source', kind: 'image', url: source, provenance: 'mirrored' }
    : undefined;
  const run = async (): Promise<void> => {
    setResult(undefined);
    const org = findOrg(handle);
    const by = org && orgActor(org);
    setResult(await draw({ brief, by, from: original && [{ item: original, what: 'the original' }] }));
  };
  const see = async (): Promise<void> => {
    if (!original) return;
    await look([original]);
    setSight(shown(original) ?? 'nothing');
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
