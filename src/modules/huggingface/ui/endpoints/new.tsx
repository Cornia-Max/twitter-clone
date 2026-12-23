import { useEffect, useState } from 'react';
import cn from 'clsx';
import { liveRepos, repos } from '../../engine/state';
import { namespaces, owns, useMe } from '../../engine/me';
import { computesNow, loadComputes, nameOf, perHour, suggest } from '../../engine/endpoints/hardware';
import { gb, lookUp } from '../../engine/endpoints/kinds';
import { create, nameFor } from '../../engine/endpoints/life';
import { endpoints } from '../../engine/endpoints/state';
import { canPay } from '../../engine/endpoints/wallet';
import { taskOf } from '../../data/facets';
import { paramCount } from '../format';
import { Busy, input, line, mono, Notice, useNav } from '../kit';
import { PayModal } from './credits';
import { blue, Go, pathOf, sheet, useGo } from './kit';
import { WhoAnswers } from './play';
import { asRecord, Hardware, Options, Section } from './setup';
import type { Lookup } from '../../engine/endpoints/kinds';
import type { Draft } from './setup';

export function New({ repository }: { repository: string }): React.JSX.Element {
  const me = useMe();
  const go = useGo();
  const { navigate, pathname } = useNav();
  repos.use((s) => s);
  endpoints.use((s) => s.wallets);
  const [text, setText] = useState(repository);
  const [found, setFound] = useState<Lookup | null>(null);
  const [computes, setComputes] = useState(computesNow);
  const [owner, setOwner] = useState(me?.username ?? '');
  const [name, setName] = useState(repository ? nameFor(repository) : '');
  const [draft, setDraft] = useState<Draft>({
    repository,
    compute: null,
    access: 'protected',
    scaleToZero: 60,
    task: 'text-generation',
    image: 'default',
    args: '',
    env: [],
    secrets: []
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const change = (patch: Partial<Draft>): void => setDraft((old) => ({ ...old, ...patch }));

  useEffect(() => {
    void loadComputes().then(setComputes);
  }, []);
  useEffect(() => {
    if (!repository) return;
    let alive = true;
    void lookUp(repository).then(async (next) => {
      if (!alive) return;
      setFound(next);
      if (!next.ok) return;
      const list = await loadComputes();
      if (alive)
        change({
          repository: next.model.id,
          task: next.model.task,
          compute: suggest(next.model.bytes, list) ?? null
        });
    });
    return () => {
      alive = false;
    };
  }, [repository, me?.id]);

  const pick = (id: string): void => navigate(`/new?repository=${encodeURIComponent(id.trim())}`);
  const mine = me ? liveRepos().filter((repo) => repo.type === 'model' && owns(repo.owner, me)) : [];
  const model = found?.ok ? found.model : null;

  const deploy = async (paid = false): Promise<void> => {
    if (!me) return go(`https://huggingface.co/login`);
    if (!draft.compute || busy) return;
    if (!paid && !canPay(me.username)) return setPaying(true);
    setBusy(true);
    setProblem(null);
    const made = await create({
      ...draft,
      compute: draft.compute,
      env: asRecord(draft.env),
      secrets: asRecord(draft.secrets),
      owner: owner || me.username,
      name: name.trim()
    });
    setBusy(false);
    if (made.ok) navigate(pathOf(made.endpoint));
    else setProblem(made.error);
  };

  return (
    <main className='mx-auto w-full max-w-3xl flex-1 px-4 py-6 pb-28'>
      <Go to='/catalog' className='text-sm text-gray-500 hover:underline'>
        Back to Catalog
      </Go>
      <h1 className='mt-1 mb-4 text-xl font-bold'>Create Endpoint</h1>
      <Section
        title='Model'
        hint={repository ? undefined : 'Any model of the Hub, or one of your own, private ones included.'}
      >
        <form
          className='flex gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) pick(text);
          }}
        >
          <input
            aria-label='Model repository'
            placeholder='owner/name'
            value={text}
            autoCapitalize='none'
            autoCorrect='off'
            spellCheck={false}
            onChange={(event) => setText(event.target.value)}
            className={cn(input, mono, 'border! text-sm!')}
          />
          {text.trim() !== repository && (
            <button type='submit' className={cn(blue, 'h-10')}>
              Choose
            </button>
          )}
        </form>
        {!repository && mine.length > 0 && (
          <ul className={cn('mt-3 divide-y rounded-lg border', line, 'divide-gray-200 dark:divide-gray-800')}>
            {mine.slice(0, 8).map((repo) => (
              <li key={repo.key}>
                <button
                  type='button'
                  onClick={() => pick(repo.id)}
                  className='flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-900'
                >
                  <span className={cn(mono, 'truncate text-sm')}>{repo.id}</span>
                  {repo.private && <span className='ml-auto text-xs text-gray-400'>private</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {repository && !found && (
          <p className='mt-3 flex items-center gap-2 text-sm text-gray-500'>
            <Busy /> Reading the repository
          </p>
        )}
        {found && !found.ok && (
          <Notice tone='red' className='mt-3'>
            {found.error}
          </Notice>
        )}
        {model && (
          <div className='mt-3 space-y-2'>
            <p className='flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-400'>
              <span>{taskOf(model.task)?.name ?? (model.handler ? 'Its own handler.py' : model.task)}</span>
              {!!model.params && <span>{`${paramCount(model.params)} params`}</span>}
              {model.bytes > 0 && <span>{`${gb(model.bytes)} of weights`}</span>}
              {model.sizeInvented && (
                <span>The size of the real model is not public: this one is made up.</span>
              )}
            </p>
            <WhoAnswers kind={model.kind} />
            {model.kind === 'empty' && (
              <Notice tone='yellow'>
                {model.why} {model.help}
              </Notice>
            )}
          </div>
        )}
      </Section>
      {model && (
        <>
          <Section
            title='Hardware Configuration'
            hint='The real machines and prices. You pay for every minute it runs.'
          >
            <Hardware
              model={model}
              computes={computes}
              value={draft.compute}
              onChange={(compute) => change({ compute })}
            />
          </Section>
          <Options draft={draft} onChange={change} />
          <Section title='Name'>
            <div className='flex items-center gap-2'>
              <select
                aria-label='Owner'
                className={cn(input, 'w-auto! max-w-[45%] border!')}
                value={owner || me?.username}
                onChange={(event) => setOwner(event.target.value)}
              >
                {(me ? namespaces(me) : ['you']).map((one) => (
                  <option key={one}>{one}</option>
                ))}
              </select>
              <span className='text-gray-400'>/</span>
              <input
                aria-label='Endpoint name'
                value={name}
                autoCapitalize='none'
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
                className={cn(input, mono, 'min-w-0 border! text-sm!')}
              />
            </div>
            {me && owner !== me.username && (
              <p className='mt-2 text-sm text-gray-500'>{`${me.username} pays for it.`}</p>
            )}
          </Section>
          {problem && (
            <Notice tone='red' className='mb-4'>
              <span role='alert'>{problem}</span>
            </Notice>
          )}
          <div className={cn(sheet, 'sticky bottom-3 flex items-center justify-between gap-3 p-3 shadow-lg')}>
            <span className='min-w-0'>
              <span className='block font-semibold'>
                {draft.compute ? `${perHour(draft.compute.usdPerHour)} / h` : 'No machine fits'}
              </span>
              <span className='block truncate text-xs text-gray-500'>
                {draft.compute ? `while it runs, ${nameOf(draft.compute)}` : 'Choose hardware above'}
              </span>
            </span>
            <button
              type='button'
              disabled={!draft.compute || busy}
              className={cn(blue, 'h-10')}
              onClick={() => void deploy()}
            >
              {busy ? <Busy /> : me ? 'Create Endpoint' : 'Log in & Deploy'}
            </button>
          </div>
        </>
      )}
      {me && (
        <PayModal
          key={pathname}
          username={me.username}
          open={paying}
          onClose={() => setPaying(false)}
          onDone={() => void deploy(true)}
        />
      )}
    </main>
  );
}
