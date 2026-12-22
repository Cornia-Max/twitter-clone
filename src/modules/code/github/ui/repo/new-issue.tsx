import { useState } from 'react';
import { asPerson, useMe } from '../../engine/account';
import { awaitAnswer } from '../../engine/replies';
import { orgBehind } from '../../engine/people';
import { keyOf, threadsOf } from '../../engine/state';
import { openThread } from '../../engine/threads';
import { getApi } from '../../data/client';
import { usePage } from '../context';
import { Icon } from '../icon';
import { Blank, Button, Dropdown, Face, Field, Flash, LabelChip } from '../kit';
import { Composer } from './composer';
import { useRepo } from './context';
import type { ApiIssue } from '../../data/api';

/** A real project's next number, so the player's issue gets an address that is not taken. */
async function nextNumber(fullName: string): Promise<number> {
  const { data } = await getApi<ApiIssue[]>(`/repos/${fullName}/issues?state=open&per_page=100`);
  const mine = threadsOf(keyOf(fullName)).map(({ num }) => num);
  return Math.max(0, ...(data ?? []).map(({ number }) => number), ...mine) + 1;
}

export function NewIssuePage({ query }: { query: URLSearchParams }): React.JSX.Element {
  const { repo, base, mine } = useRepo();
  const { navigate } = usePage();
  const account = useMe();
  const [title, setTitle] = useState(query.get('title') ?? '');
  const [text, setText] = useState(query.get('body') ?? '');
  const [labels, setLabels] = useState<string[]>((query.get('labels') ?? '').split(',').filter(Boolean));
  const [busy, setBusy] = useState(false);
  if (!account)
    return (
      <div className='p-6'>
        <Blank
          icon='issue-opened'
          title='Sign in to open an issue'
          action={
            <Button look='primary' onClick={() => navigate('/login')}>
              Sign in
            </Button>
          }
        />
      </div>
    );
  if (repo.archived || !repo.hasIssues)
    return (
      <div className='p-6'>
        <Blank icon='issue-opened' title='Issues are turned off here' />
      </div>
    );
  const create = async (): Promise<void> => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const num = repo.own ? undefined : await nextNumber(repo.fullName);
    const thread = openThread({
      repo: repo.own?.key ?? keyOf(repo.fullName),
      num,
      title,
      text,
      author: asPerson(account),
      labels
    });
    awaitAnswer(thread.id);
    navigate(`${base}/issues/${thread.num}`, { replace: true });
  };
  const known = repo.own?.labels ?? [];
  return (
    <div className='mx-auto flex w-full max-w-[1012px] gap-4 px-4 py-6'>
      <span className='hidden @3xl:block'>
        <Face person={asPerson(account)} size={40} />
      </span>
      <div className='grid min-w-0 flex-1 gap-5'>
        <h1 className='text-xl font-semibold'>Create new issue in {repo.fullName}</h1>
        {!repo.own && (
          <Flash icon='info'>
            This issue stays in this world: nothing is sent to the real project.{' '}
            {orgBehind(repo.owner)
              ? `Whoever plays ${repo.owner} here may answer it.`
              : 'Real people never answer here, so it may stay quiet.'}
          </Flash>
        )}
        <Field
          label='Add a title'
          required
          autoFocus
          value={title}
          placeholder='Title'
          maxLength={256}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div>
          <p className='mb-1.5 text-sm font-semibold'>Add a description</p>
          <Composer
            label='Description'
            value={text}
            onChange={setText}
            rows={10}
            placeholder='Type your description here…'
            onSubmit={() => void create()}
          />
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          {mine && (
            <Dropdown
              align='start'
              label='Labels'
              trigger={
                <Button size='sm' icon='tag'>
                  Labels
                </Button>
              }
              items={known.map(({ name, color, description }) => ({
                label: (
                  <span className='flex items-center gap-2'>
                    <span className='size-3 rounded-full' style={{ background: `#${color}` }} /> {name}
                  </span>
                ),
                description,
                checked: labels.includes(name),
                onSelect: () =>
                  setLabels((old) => (old.includes(name) ? old.filter((l) => l !== name) : [...old, name]))
              }))}
            />
          )}
          {labels.map((name) => (
            <LabelChip
              key={name}
              name={name}
              color={known.find((label) => label.name === name)?.color ?? 'ededed'}
            />
          ))}
          <span className='ml-auto flex gap-2'>
            <Button onClick={() => navigate(`${base}/issues`)}>Cancel</Button>
            <Button look='primary' busy={busy} disabled={!title.trim()} onClick={() => void create()}>
              Create
            </Button>
          </span>
        </div>
        <p className='flex items-center gap-1.5 text-xs text-(--c-fg2)'>
          <Icon name='markdown' /> Markdown is supported. “#12” links to an issue, “fixes #12” in a commit
          closes it.
        </p>
      </div>
    </div>
  );
}
