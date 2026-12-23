import { useState } from 'react';
import { openUrl, toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { linkRepo, saveToGitHub, unlinkRepo } from '../engine/git';
import { ownRepos } from '../engine/sources';
import { vercel } from '../engine/state';
import { Button } from '../kit/controls';
import { GitHubMark } from '../kit/marks';
import { Modal, Setting } from '../kit/surface';
import { githubAsk, useNav } from '../nav';
import type { HostingProject } from '@/contracts/web';

export function GitSettings({ project }: { project: HostingProject }): React.JSX.Element {
  const account = useAccount('github');
  const { inApp, project: page } = useNav();
  const { repo } = vercel.use((s) => ({ repo: s.repos[project.id] }));
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = async (): Promise<void> => {
    setSaving(true);
    const made = await saveToGitHub(project.id, { open });
    setSaving(false);
    toast('error' in made ? made.error : `The code is in ${made.fullName} now`);
  };
  // A deployment builds what lies in the project's own volume, so only the repository it came from can feed it.
  const fitting = ownRepos().filter(({ volume }) => volume === project.volume);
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
            onClick={() =>
              openUrl(githubAsk('vercel', page(project, 'settings/git'), inApp), {
                preferApp: inApp,
                newTab: inApp
              })
            }
          >
            Continue with GitHub
          </Button>
        ) : fitting.length ? (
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
          <div className='grid justify-items-start gap-4 rounded-lg px-4 py-4 shadow-[0_0_0_1px_var(--edge)]'>
            <p className='leading-6 text-(--soft)'>
              The code of this project is only here. Put it into a new repository of {account.username}, and
              every push is built and published. Your domain and settings stay.
            </p>
            <label className='flex min-h-11 items-center gap-3'>
              <input
                type='checkbox'
                className='size-4.5 accent-(--blue)'
                checked={!open}
                onChange={(event) => setOpen(!event.target.checked)}
              />
              Private: only you see the code
            </label>
            <Button icon={<GitHubMark />} busy={saving} onClick={() => void save()}>
              Create Git Repository
            </Button>
          </div>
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
