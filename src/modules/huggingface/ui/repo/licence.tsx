import { useState } from 'react';
import cn from 'clsx';
import { LICENSES } from '../../data/facets';
import { setMeta } from '../../engine/card';
import { commit, readFile } from '../../engine/repos';
import { repos } from '../../engine/state';
import { btn, Busy, input } from '../kit';
import type { RepoView } from './view';

/** A model goes public together with the terms it may be used on: weights without a licence may be used by nobody. */
export function GoPublic({
  repo,
  onPublic,
  onError
}: {
  repo: RepoView;
  onPublic: () => void;
  onError: (text: string) => void;
}): React.JSX.Element {
  const before = [repo.meta.license].flat()[0] ?? '';
  const [license, setLicense] = useState(before);
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    setBusy(true);
    const record = repos.get().byKey[repo.key];
    if (record && license && license !== before) {
      const card = await readFile(record, 'README.md').catch(() => `# ${repo.name}\n`);
      const done = await commit(repo.key, {
        title: 'Update README.md',
        add: [{ path: 'README.md', content: setMeta(card, { license }) }]
      });
      if (!done.ok) {
        setBusy(false);
        return onError(done.error);
      }
    }
    setBusy(false);
    onPublic();
  };
  return (
    <div className='mt-3'>
      <label className='block text-sm font-medium'>
        Licence
        <select
          value={license}
          onChange={(event) => setLicense(event.target.value)}
          className={cn(input, 'mt-1 border! @3xl:max-w-xs!')}
        >
          <option value=''>None: nobody may use it</option>
          {LICENSES.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <p className='mt-1.5 text-sm text-gray-500'>
        Once it is public, anybody can download the weights. You can hide the page again, but not call copies
        back.
      </p>
      <button type='button' disabled={busy} className={cn(btn, 'mt-3')} onClick={() => void go()}>
        {busy ? <Busy /> : 'Make public'}
      </button>
    </div>
  );
}
