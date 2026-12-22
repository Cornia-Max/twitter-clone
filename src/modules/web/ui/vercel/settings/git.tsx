import { useEffect, useState } from 'react';
import { openUrl, toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { linkRepo, unlinkRepo } from '../engine/git';
import { ownRepos } from '../engine/sources';
import { vercel } from '../engine/state';
import { Button, TextLink } from '../kit/controls';
import { GitHubMark } from '../kit/marks';
import { Modal, Setting } from '../kit/surface';
import type { HostingProject } from '@/contracts/web';
import type { OwnRepo } from '../engine/sources';

export function GitSettings({ project }: { project: HostingProject }): React.JSX.Element {
  const account = useAccount('github');
  const { repo } = vercel.use((s) => ({ repo: s.repos[project.id] }));
  const [repos, setRepos] = useState<OwnRepo[]>();
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let alive = true;
    void ownRepos().then((list) => alive && setRepos(list));
    return () => {
      alive = false;
    };
  }, [account?.id]);
  // A deployment builds what lies in the project's own volume, so only the repository it came from can feed it.
  const fitting = repos?.filter(({ volume }) => volume === project.volume);
  return (
    <>
      <Setting
        title='Connected Git Repository'
        text='Seamlessly create Deployments for any commits pushed to your Git repository.'
        note={repo ? `Pushes to ${repo.branch} are deployed to production.` : undefined}
        action={
          repo && (
            <Button size='small' look='secondary' onClick={() => setAsking(true)}>
              Disconnect
            </Button>
          )
        }
      >
        {repo ? (
          <div className='flex items-center gap-3 rounded-lg px-4 py-3 shadow-[0_0_0_1px_var(--edge)]'>
            <GitHubMark size={20} />
            <button
              type='button'
              onClick={() => openUrl(`https://github.com/${repo.fullName}`, { preferApp: true })}
              className='min-w-0 truncate font-medium hover:underline'
            >
              {repo.fullName}
            </button>
          </div>
        ) : !account ? (
          <Button
            icon={<GitHubMark />}
            look='secondary'
            onClick={() => openUrl('https://github.com/login', { preferApp: true })}
          >
            Continue with GitHub
          </Button>
        ) : fitting?.length ? (
          fitting.map((r) => (
            <div
              key={r.fullName}
              className='flex items-center gap-3 rounded-lg px-4 py-3 shadow-[0_0_0_1px_var(--edge)]'
            >
              <GitHubMark size={20} />
              <span className='min-w-0 flex-1 truncate font-medium'>{r.fullName}</span>
              <Button
                size='small'
                onClick={() =>
                  void linkRepo(project.id, r.fullName).then((problem) =>
                    toast(problem ?? `Connected ${r.fullName}`)
                  )
                }
              >
                Connect
              </Button>
            </div>
          ))
        ) : (
          <p className='rounded-lg bg-(--hover) px-4 py-4 leading-6 text-(--soft)'>
            This project was created from{' '}
            {project.volume.startsWith('vercel_') ? 'uploaded files' : 'a folder'}, not from a repository.
            Push the code to GitHub and{' '}
            <TextLink onClick={() => openUrl('https://vercel.com/new', { preferApp: true })}>
              import it
            </TextLink>{' '}
            as a new project to deploy with every push.
          </p>
        )}
      </Setting>
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title='Disconnect Git Repository'
        text='New commits will no longer be deployed. The current deployments stay online.'
        action='Disconnect'
        look='danger'
        onAction={() => {
          unlinkRepo(project.id);
          setAsking(false);
        }}
      />
    </>
  );
}
