import { useState } from 'react';
import { useMe } from '../../engine/account';
import { A } from '../context';
import { Copy, Segments } from '../kit';
import { at, useRepo } from './context';

const Commands = ({ title, lines }: { title: string; lines: string[] }): React.JSX.Element => (
  <section className='border-t border-(--c-line-soft) p-5'>
    <h3 className='text-xl'>{title}</h3>
    <div className='mt-3 flex items-start rounded-md bg-(--c-muted)'>
      <pre className='min-w-0 flex-1 overflow-x-auto p-4 font-mono text-[13px] leading-5'>
        {lines.join('\n')}
      </pre>
      <div className='p-2'>
        <Copy text={lines.join('\n')} label='Copy commands' />
      </div>
    </div>
  </section>
);

/** What an empty repository shows to its owner. */
export function QuickSetup(): React.JSX.Element {
  const { repo, base, writable } = useRepo();
  const account = useMe();
  const [way, setWay] = useState<'https' | 'token'>('https');
  if (!writable) return <p className='py-16 text-center text-xl text-(--c-fg2)'>This repository is empty.</p>;
  const { defaultBranch: branch } = repo;
  const url = `https://${way === 'token' ? `${account?.username ?? 'user'}:TOKEN@` : ''}github.com/${repo.fullName}.git`;
  const link = 'text-(--c-link) hover:underline';
  return (
    <div className='mt-6 rounded-md border border-(--c-line)'>
      <section className='rounded-t-md bg-(--c-chip) p-5'>
        <h2 className='text-xl'>Quick setup — if you’ve done this kind of thing before</h2>
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          <Segments
            label='Address'
            value={way}
            onChange={setWay}
            options={[
              { id: 'https', label: 'HTTPS' },
              { id: 'token', label: 'With a token' }
            ]}
          />
          <div className='flex min-w-0 flex-1 basis-64 items-center rounded-md border border-(--c-line) bg-(--c-bg) pl-3'>
            <input
              readOnly
              aria-label='Repository address'
              value={url}
              onFocus={(e) => e.target.select()}
              className='h-8 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none'
            />
            <Copy text={url} label='Copy address' />
          </div>
        </div>
        <p className='mt-3 text-sm'>
          Get started by{' '}
          <A to={at(base, 'new', branch)} className={link}>
            creating a new file
          </A>{' '}
          or{' '}
          <A to={at(base, 'upload', branch)} className={link}>
            uploading an existing file
          </A>
          . We recommend every repository include a{' '}
          <A to={`${at(base, 'new', branch)}?filename=README.md`} className={link}>
            README
          </A>
          ,{' '}
          <A to={`${at(base, 'new', branch)}?filename=LICENSE`} className={link}>
            LICENSE
          </A>
          , and{' '}
          <A to={`${at(base, 'new', branch)}?filename=.gitignore`} className={link}>
            .gitignore
          </A>
          . Pushing asks for a{' '}
          <A to='/settings/tokens' className={link}>
            personal access token
          </A>{' '}
          instead of your password.
        </p>
      </section>
      <Commands
        title='…or create a new repository on the command line'
        lines={[
          `echo "# ${repo.name}" >> README.md`,
          'git init',
          'git add README.md',
          'git commit -m "first commit"',
          `git branch -M ${branch}`,
          `git remote add origin ${url}`,
          `git push -u origin ${branch}`
        ]}
      />
      <Commands
        title='…or push an existing repository from the command line'
        lines={[`git remote add origin ${url}`, `git branch -M ${branch}`, `git push -u origin ${branch}`]}
      />
    </div>
  );
}
