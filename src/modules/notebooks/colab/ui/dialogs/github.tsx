import { useEffect, useState } from 'react';
import cn from 'clsx';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { branchesOf, saveToGitHub } from '../../engine/github';
import { useNotebook } from '../context';
import { Check, FIELD, Note, Pill } from '../parts';
import { Frame } from './frame';

/** 'Save a copy in GitHub': a commit in one of the player's repositories. */
export function GitHubDialog(): React.JSX.Element {
  const { doc, view } = useNotebook();
  const account = useAccount('github');
  const repos = account ? (tryService('github')?.mine() ?? []) : [];
  const from = /^github:([^/]+\/[^/]+)\/([^/]+)\/(.+)$/.exec(doc.key);
  const own = from && repos.find(({ fullName }) => fullName === from[1]);
  const [fullName, setFullName] = useState((own ?? repos[0])?.fullName ?? '');
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState(own && from ? from[2] : '');
  const [path, setPath] = useState(own && from ? from[3] : doc.get().title);
  const [message, setMessage] = useState('Created using Colab');
  const [link, setLink] = useState(true);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const close = (): void => view.set({ dialog: null });

  useEffect(() => {
    let alive = true;
    void branchesOf(fullName).then((found) => {
      if (!alive) return;
      setBranches(found);
      setBranch((old) => (found.includes(old) ? old : (found[0] ?? '')));
    });
    return () => {
      alive = false;
    };
  }, [fullName]);

  const send = async (): Promise<void> => {
    setState({ busy: true });
    const done = await saveToGitHub(doc.get(), { fullName, branch, path, message, link });
    if (!done.ok) return setState({ error: done.error });
    close();
    openUrl(done.url);
  };

  if (!account || !repos.length)
    return (
      <Frame
        title='Copy to GitHub'
        buttons={
          <>
            <Pill tone='text' onClick={close}>
              Cancel
            </Pill>
            <Pill
              autoFocus
              onClick={() => {
                close();
                openUrl(account ? 'https://github.com/new' : 'https://github.com/login');
              }}
            >
              {account ? 'New repository' : 'Sign in to GitHub'}
            </Pill>
          </>
        }
      >
        <Note>
          {account
            ? `${account.username} has no repository yet. A copy of the notebook needs one to go to.`
            : 'Colab needs your GitHub account to commit to your repositories.'}
        </Note>
      </Frame>
    );
  return (
    <Frame
      title='Copy to GitHub'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill disabled={state.busy || !path.trim() || !branch} onClick={() => void send()}>
            OK
          </Pill>
        </>
      }
    >
      <div className='grid gap-4 @md:grid-cols-2'>
        <label className='min-w-0 text-xs text-(--c-quiet)'>
          Repository
          <select
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className={cn(FIELD, 'mt-1')}
          >
            {repos.map((repo) => (
              <option key={repo.fullName}>{repo.fullName}</option>
            ))}
          </select>
        </label>
        <label className='min-w-0 text-xs text-(--c-quiet)'>
          Branch
          <select
            value={branch}
            onChange={(event) => setBranch(event.target.value)}
            className={cn(FIELD, 'mt-1')}
          >
            {branches.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <label className='mt-4 block text-xs text-(--c-quiet)'>
        File path
        <input value={path} onChange={(event) => setPath(event.target.value)} className={cn(FIELD, 'mt-1')} />
      </label>
      <label className='mt-4 block text-xs text-(--c-quiet)'>
        Commit message
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          className={cn(FIELD, 'mt-1 block h-20 resize-none py-2')}
        />
      </label>
      <div className='mt-3'>
        <Check checked={link} onChange={setLink}>
          Include a link to Colab
        </Check>
      </div>
      {state.error && (
        <p role='alert' className='mt-3 text-sm text-(--c-error)'>
          {state.error}
        </p>
      )}
    </Frame>
  );
}
