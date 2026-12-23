import { useState } from 'react';
import { ChevronDown, GitBranchPlus, Lock, LogOut, Plus, Search, SquareTerminal, X } from 'lucide-react';
import { openApp, openUrl } from '@/os/api';
import { accountsOf, switchAccount, useAccount } from '@/world/accounts';
import { copyText } from '@/ui/code-block';
import { timeAgo } from '@/ui/format';
import { ownRepos } from '../engine/sources';
import { Button, Dropdown, IconButton, Input } from '../kit/controls';
import { GitHubMark } from '../kit/marks';
import { Card } from '../kit/surface';
import { githubAsk, useNav } from '../nav';
import type { ReactNode } from 'react';
import type { OwnRepo, PublicRepo } from '../engine/sources';

const SHOWN = 6;

const Row = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <li className='flex min-h-14 items-center gap-3 px-4 py-2 not-first:border-t not-first:border-(--edge)'>
    {children}
  </li>
);

/** An empty account is not a dead end: three ways on, one tap each. */
function Nothing({ user }: { user: string }): React.JSX.Element {
  const { inApp } = useNav();
  const push = `git init\ngit add .\ngit commit -m "First version"\ngit branch -M main\ngit remote add origin https://github.com/${user}/my-site.git\ngit push -u origin main`;
  return (
    <li className='grid gap-3 px-4 py-6'>
      <p className='text-center leading-6 text-(--muted)'>
        There is no code on this GitHub account yet. Choose how to start.
      </p>
      <Button
        look='secondary'
        icon={<Plus size={16} />}
        onClick={() => openUrl('https://github.com/new', { preferApp: inApp })}
      >
        Create a repository
      </Button>
      <Button
        look='secondary'
        icon={<SquareTerminal size={16} />}
        onClick={() => void copyText(push).then(() => openApp('terminal'))}
      >
        Copy the push commands, open Termux
      </Button>
      <Button
        look='secondary'
        icon={<GitBranchPlus size={16} />}
        onClick={() => openUrl('https://v0.app/', { preferApp: inApp, newTab: inApp })}
      >
        Let v0 write the code
      </Button>
    </li>
  );
}

/** The player's own repositories, once GitHub said they are theirs. */
export function GitHubRepos({
  onPick,
  busy
}: {
  onPick: (repo: OwnRepo) => void;
  busy: boolean;
}): React.JSX.Element {
  const { inApp } = useNav();
  const signedIn = useAccount('github');
  const account = signedIn?.data?.verified === false ? null : signedIn;
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const ask = (): void => openUrl(githubAsk('vercel', '/new', inApp), { preferApp: inApp, newTab: inApp });
  if (!account)
    return (
      <div className='grid justify-items-center gap-5 rounded-lg px-4 py-10 text-center shadow-[0_0_0_1px_var(--edge)]'>
        <p className='max-w-64 leading-6 text-(--muted)'>
          Connect GitHub to import a repository of your own. You come back here afterwards.
        </p>
        <Button icon={<GitHubMark size={18} />} onClick={ask}>
          Continue with GitHub
        </Button>
      </div>
    );
  const repos = ownRepos();
  const found = repos.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <div className='grid gap-2 @md:grid-cols-2'>
        <Dropdown
          label='GitHub account'
          align='start'
          items={[
            ...accountsOf('github').map((one) => ({
              label: one.username ?? one.displayName,
              icon: <GitHubMark />,
              checked: one.id === account.id,
              onSelect: () => switchAccount(one.id)
            })),
            'divider',
            {
              label: 'Open GitHub',
              icon: <LogOut size={16} />,
              onSelect: () => openUrl('https://github.com/', { preferApp: inApp })
            }
          ]}
          trigger={
            <button
              type='button'
              className='flex h-9 w-full items-center gap-2 rounded-md px-3 shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)'
            >
              <GitHubMark /> <span className='truncate'>{account.username}</span>
              <ChevronDown size={16} className='ml-auto shrink-0 text-(--faint)' />
            </button>
          }
        />
        <Input
          type='search'
          value={query}
          before={<Search size={15} />}
          placeholder='Search…'
          aria-label='Search repositories'
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ul className='mt-4 rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
        {found.slice(0, all ? undefined : SHOWN).map((repo) => (
          <Row key={repo.fullName}>
            <GitHubMark size={18} />
            <span className='min-w-0 truncate font-medium'>{repo.name}</span>
            {repo.private && (
              <span aria-label='Private' role='img' className='shrink-0 text-(--faint)'>
                <Lock size={13} />
              </span>
            )}
            {repo.changedAt > 0 && (
              <span className='shrink-0 text-(--muted)'>· {timeAgo(repo.changedAt)}</span>
            )}
            <Button size='small' className='ml-auto' disabled={busy} onClick={() => onPick(repo)}>
              Import
            </Button>
          </Row>
        ))}
        {!all && found.length > SHOWN && (
          <Row>
            <Button look='ghost' size='small' className='w-full' onClick={() => setAll(true)}>
              Show all {found.length}
            </Button>
          </Row>
        )}
        {!repos.length && <Nothing user={account.username ?? ''} />}
        {!!repos.length && !found.length && (
          <li className='px-4 py-8 text-center leading-6 text-(--muted)'>No repository matches “{query}”.</li>
        )}
      </ul>
    </>
  );
}

/** What somebody has in public on the real GitHub. A copy is read, nothing is ever written there. */
export function PublicRepos({
  user,
  repos,
  busy,
  onPick,
  onClose
}: {
  user: string;
  repos: PublicRepo[];
  busy: boolean;
  onPick: (repo: PublicRepo) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const found = repos.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(wanted));
  return (
    <Card className='mt-4 p-5 @3xl:p-6'>
      <div className='flex items-center gap-2'>
        <GitHubMark size={18} />
        <h2 className='min-w-0 flex-1 truncate font-medium'>Public repositories of {user}</h2>
        <IconButton label='Close' onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      <p className='mt-1 leading-6 text-(--muted)'>
        Read from the real GitHub. Vercel builds a copy, the original stays as it is.
      </p>
      {repos.length > SHOWN && (
        <Input
          type='search'
          value={query}
          before={<Search size={15} />}
          placeholder='Search…'
          aria-label='Search public repositories'
          className='mt-3'
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      <ul className='mt-3 max-h-96 overflow-y-auto rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
        {found.map((repo) => (
          <Row key={repo.fullName}>
            <div className='min-w-0 flex-1'>
              <p className='truncate'>
                <b className='font-medium'>{repo.name}</b>
                <span className='text-(--muted)'>
                  {repo.language && ` · ${repo.language}`} · {timeAgo(repo.changedAt)}
                </span>
              </p>
              {repo.description && <p className='truncate text-(--muted)'>{repo.description}</p>}
            </div>
            <Button size='small' disabled={busy} onClick={() => onPick(repo)}>
              Import
            </Button>
          </Row>
        ))}
        {!found.length && (
          <li className='px-4 py-8 text-center text-(--muted)'>
            {repos.length ? `No repository matches “${query}”.` : `${user} has nothing in public.`}
          </li>
        )}
      </ul>
    </Card>
  );
}
