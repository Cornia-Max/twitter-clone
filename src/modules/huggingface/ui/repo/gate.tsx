import { useState } from 'react';
import cn from 'clsx';
import { Markdown } from '@/ui/markdown';
import { askAccess } from '../../engine/account';
import { useMe } from '../../engine/me';
import prose from '../prose.module.css';
import { A, btn, btnDark, input, link, useFollow } from '../kit';
import type { RepoView } from './view';

/** "You need to agree to share your contact information to access this model" */
export function Gate({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const me = useMe();
  const follow = useFollow();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (repo.mine) return null;
  const box =
    'mb-8 rounded-xl border border-gray-200 bg-linear-to-b from-gray-50 to-white p-5 @3xl:p-6 dark:border-gray-800 dark:from-gray-900 dark:to-[#0b0f19]';
  if (repo.access === 'granted')
    return (
      <p className='mb-6 rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-300'>
        Gated {repo.type}: you have been granted access to this {repo.type}.
      </p>
    );
  if (repo.access !== 'required')
    return (
      <div className={box}>
        <p className='font-semibold'>
          {repo.access === 'pending'
            ? 'Your request to access this repo is awaiting a review from the repo authors.'
            : 'Your request to access this repo has been rejected by the repo’s authors.'}
        </p>
        <A to='/settings/gated-repos' className={cn(link, 'mt-1 inline-block text-sm text-gray-500')}>
          See all your requests
        </A>
      </div>
    );
  const fields = repo.meta.gatedFields;
  const boxes = fields.filter((name) => /^(i |by |agree)|accept|agree|acknowledge/i.test(name));
  const lines = fields.filter((name) => !boxes.includes(name));
  const ready = fields.every((name) => answers[name]?.trim());
  return (
    <div className={box}>
      <h2 className='text-lg font-semibold'>
        You need to agree to share your contact information to access this {repo.type}
      </h2>
      <p className='mt-1 text-gray-600 dark:text-gray-400'>
        This repository is publicly accessible, but{' '}
        <b>you have to accept the conditions to access its files and content</b>.
      </p>
      {repo.meta.gatedPrompt && (
        <>
          <div className={cn('mt-4 overflow-hidden text-sm', open ? 'max-h-96 overflow-y-auto' : 'max-h-20')}>
            <Markdown
              text={repo.meta.gatedPrompt}
              onLink={(url) => (follow(url), true)}
              className={cn(prose.prose, prose.small)}
            />
          </div>
          <button
            type='button'
            onClick={() => setOpen(!open)}
            className={cn(link, 'mt-2 cursor-pointer text-sm text-gray-500')}
          >
            {open ? 'Collapse' : 'Expand to review and access'}
          </button>
        </>
      )}
      {!me ? (
        <p className='mt-4 flex flex-wrap items-center gap-2'>
          <A to={`/login?next=${repo.path}`} className={btn}>
            Log in
          </A>
          or
          <A to={`/join?next=${repo.path}`} className={btn}>
            Sign Up
          </A>
          <span className='text-gray-500'>to review the conditions and access this {repo.type} content.</span>
        </p>
      ) : (
        <form
          className='mt-5 space-y-3'
          onSubmit={(event) => {
            event.preventDefault();
            askAccess(
              repo.key,
              repo.gated === 'auto' ? 'auto' : 'manual',
              fields.map((name) => `${name}: ${answers[name]}`).join('\n')
            );
          }}
        >
          {lines.map((name) => (
            <label key={name} className='block text-sm'>
              {name}
              <input
                className={cn(input, 'mt-1')}
                value={answers[name] ?? ''}
                onChange={(event) => setAnswers({ ...answers, [name]: event.target.value })}
              />
            </label>
          ))}
          {boxes.map((name) => (
            <label key={name} className='flex items-start gap-2 text-sm'>
              <input
                type='checkbox'
                className='mt-1'
                checked={!!answers[name]}
                onChange={(event) => setAnswers({ ...answers, [name]: event.target.checked ? 'yes' : '' })}
              />
              {name}
            </label>
          ))}
          <p className='text-sm text-gray-500'>
            By agreeing you accept to share your contact information (email and username) with the repository
            authors. {me.email}
          </p>
          <button type='submit' disabled={!ready} className={btnDark}>
            {repo.gated === 'auto' ? 'Agree and access repository' : 'Agree and send request to access repo'}
          </button>
        </form>
      )}
    </div>
  );
}
