import { useState } from 'react';
import cn from 'clsx';
import { onDrop } from './drop';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { pickFiles } from '@/ui/file-picker';
import { toast } from '@/os/api';
import { LANGUAGES, LIBRARIES, LICENSES, TASKS } from '../../data/facets';
import { cardProblems, readCard, setMeta } from '../../engine/card';
import { filePathProblem } from '../../engine/names';
import { isText } from '../../engine/inspect';
import { isConfirmed } from '../../engine/account';
import { awaitAnswer } from '../../engine/community';
import { asPerson, LOCKED, lockOf, useMe } from '../../engine/me';
import { commit } from '../../engine/repos';
import { openPull } from '../../engine/pulls';
import { threadPath } from '../../engine/threads';
import { MAIN } from '../../engine/branches';
import {
  A,
  btn,
  btnDark,
  Btn,
  Icon,
  input,
  line,
  link,
  mono,
  Notice,
  Offline,
  Tag,
  TextInput,
  useNav,
  Waiting,
  wrap
} from '../kit';
import { fileSize } from '../format';
import { NotFound } from '../frame';
import { textDiff } from './changes';
import prose from '../prose.module.css';
import { Diffs } from './diff';
import { PathBar } from './files';
import { Readme } from './card';
import { Confirm } from './thread';
import { linkTo } from './revision';
import { useTextOf } from './text';
import type { PickedFile } from '@/ui/file-picker';
import type { RepoView } from './view';

const SignIn = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <section className={cn(wrap, 'flex-1 py-10')}>
    <Notice>
      <A to={`/login?next=${repo.path}`} className={link}>
        Log in
      </A>{' '}
      to change files.
    </Notice>
  </section>
);

/** Opens a pull request and shows it. Returns why there is none. */
async function propose(
  repo: RepoView,
  change: Pick<Parameters<typeof openPull>[0], 'title' | 'body' | 'add'>,
  navigate: (path: string, options?: { replace?: boolean }) => void
): Promise<string | null> {
  if (lockOf()) return LOCKED;
  const opened = await openPull({ ...change, repoId: repo.id, type: repo.type, author: asPerson() });
  if (!opened.ok) return opened.error;
  awaitAnswer(opened.thread.id);
  navigate(threadPath({ ...opened.thread, repoId: repo.id }), { replace: true });
  return null;
}

/** The web editor. Files of other people turn into a pull request. */
export function EditFile({
  repo,
  path,
  dir = ''
}: {
  repo: RepoView;
  path: string | null;
  dir?: string;
}): React.JSX.Element {
  const me = useMe();
  const { query } = useNav();
  const file = useTextOf(repo.type, repo.id, path, repo);
  const known = repo.record?.files.find((entry) => entry.path === path);
  if (!me) return <SignIn repo={repo} />;
  if (!isConfirmed(me))
    return (
      <section className={cn(wrap, 'flex-1 py-10')}>
        <Confirm />
      </section>
    );
  if (path !== null) {
    if (known && (known.nominal || !isText(path, known.size)))
      return (
        <section className={cn(wrap, 'flex-1 py-10')}>
          <Notice>
            This file is too big or not text, so it cannot be edited here. Upload a new version instead.
          </Notice>
        </section>
      );
    if (file.loading) return <Waiting rows={6} className={cn(wrap, 'flex-1 pt-10')} />;
    if (file.failed) return <Offline reload={file.reload} what='this file' />;
    if (file.text === null)
      return <NotFound text={`404: this file does not exist on the ${repo.rev} branch`} />;
    if (file.truncated)
      return (
        <section className={cn(wrap, 'flex-1 py-10')}>
          <Notice>This file is longer than what the mirror reads, so it cannot be edited here.</Notice>
        </section>
      );
  }
  return (
    <Editor repo={repo} path={path} before={file.text ?? ''} suggested={query.get('file') ?? ''} dir={dir} />
  );
}

function Editor({
  repo,
  path,
  before,
  suggested,
  dir
}: {
  repo: RepoView;
  path: string | null;
  before: string;
  suggested: string;
  dir: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [name, setName] = useState(suggested);
  const [text, setText] = useState(before);
  const [view, setView] = useState<'edit' | 'preview' | 'diff'>('edit');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asPull, setAsPull] = useState(!repo.writable);
  const target = path ?? `${dir ? `${dir}/` : ''}${name.trim()}`;
  const readme = target === 'README.md';
  const preset = `${path ? 'Update' : 'Create'} ${target.split('/').at(-1) || 'file'}`;
  const changed = path ? text !== before : text.length > 0;

  const send = async (): Promise<void> => {
    const problem = path ? null : filePathProblem(target);
    if (problem) return setError(problem);
    if (!path && repo.record?.files.some((entry) => entry.path === target))
      return setError('A file with the same name already exists');
    const problems = readme
      ? cardProblems(
          text,
          repo.type,
          LICENSES.map(({ id }) => id)
        )
      : [];
    if (problems.length)
      return setError(`Invalid metadata in README.md. ${problems.join('; ').slice(0, 400)}`);
    setBusy(true);
    const change = { title: title.trim() || preset, body, add: [{ path: target, content: text }] };
    if (asPull) {
      const problem = await propose(repo, change, navigate);
      setBusy(false);
      return setError(problem);
    }
    const done = await commit(repo.key, { ...change, branch: repo.rev });
    setBusy(false);
    if (!done.ok) return setError(done.error);
    navigate(readme && repo.rev === MAIN ? repo.path : linkTo(repo, 'blob', target), { replace: true });
  };
  const tab = (on: boolean): string =>
    cn(
      'cursor-pointer border-r px-4 py-1.5',
      line,
      on ? 'bg-white font-semibold dark:bg-[#0b0f19]' : 'text-gray-500'
    );
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      {path ? (
        <PathBar repo={repo} path={path} />
      ) : (
        <label className='mb-4 flex flex-wrap items-center gap-2'>
          <span className='text-gray-500'>
            {repo.name} / {dir && `${dir} / `}
          </span>
          <TextInput
            autoFocus
            value={name}
            onChange={(event) => (setName(event.target.value), setError(null))}
            placeholder='Name your file'
            className='max-w-sm'
            aria-label='File name'
          />
          <span className='text-sm text-gray-400'>{`in ${repo.rev}`}</span>
        </label>
      )}
      {!repo.mine && (
        <Notice className='mb-4'>
          {`You don't have write access to ${repo.id}. Your change becomes a pull request its maintainers can accept or refuse.`}
        </Notice>
      )}
      {readme && <Metadata repo={repo} text={text} onChange={setText} />}
      <div className={cn('overflow-hidden rounded-lg border', line)}>
        <div
          className={cn(
            'flex border-b bg-linear-to-t from-gray-100 to-white dark:from-gray-900 dark:to-[#101623]',
            line
          )}
        >
          <button type='button' className={tab(view === 'edit')} onClick={() => setView('edit')}>
            Edit
          </button>
          {/\.md$/i.test(target) && (
            <button type='button' className={tab(view === 'preview')} onClick={() => setView('preview')}>
              Preview
            </button>
          )}
          {path && (
            <button type='button' className={tab(view === 'diff')} onClick={() => setView('diff')}>
              Diff
            </button>
          )}
        </div>
        {view === 'edit' ? (
          <CodeEditor
            className={cn('font-plex-mono', prose.code)}
            value={text}
            onChange={setText}
            language={languageOf(target || 'x.txt')}
            height='auto'
            minHeight={320}
            wrap
            fontSize={14}
            label='File contents'
            placeholder={readme ? '# Title' : undefined}
          />
        ) : view === 'preview' ? (
          <div className='min-h-80 px-4 py-6 @3xl:px-8'>
            {text.trim() ? (
              <Readme repo={repo} text={text} />
            ) : (
              <p className='text-gray-400'>Nothing to preview</p>
            )}
          </div>
        ) : (
          <div className='min-h-80 p-4'>
            {changed ? (
              <Diffs repo={repo} files={[textDiff(target, before, text, 'modified')]} />
            ) : (
              <p className='text-gray-400'>No changes yet</p>
            )}
          </div>
        )}
      </div>
      <CommitBox
        repo={repo}
        title={title}
        body={body}
        preset={preset}
        onTitle={setTitle}
        onBody={setBody}
        error={error}
        disabled={busy || !changed || !target}
        onSend={() => void send()}
        asPull={asPull}
        onAsPull={setAsPull}
        action={asPull ? 'Open pull request' : `Commit ${path ? 'changes' : 'new file'} to ${repo.rev}`}
        busy={busy}
      />
    </section>
  );
}

function CommitBox({
  repo,
  title,
  body,
  preset,
  onTitle,
  onBody,
  error,
  disabled,
  onSend,
  action,
  busy,
  asPull,
  onAsPull
}: {
  repo: RepoView;
  title: string;
  body: string;
  preset: string;
  onTitle: (text: string) => void;
  onBody: (text: string) => void;
  error: string | null;
  disabled: boolean;
  onSend: () => void;
  action: string;
  busy: boolean;
  asPull: boolean;
  onAsPull: (asPull: boolean) => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <div className={cn('mt-6 rounded-lg border p-4', line)}>
      <h2 className='mb-3 font-semibold'>{repo.writable ? 'Commit changes' : 'Propose changes'}</h2>
      <input
        className={cn(input, 'mb-3')}
        value={title}
        onChange={(event) => onTitle(event.target.value)}
        placeholder={preset}
        aria-label='Commit message'
        maxLength={200}
      />
      <textarea
        className={cn(input, 'h-auto py-2')}
        rows={3}
        value={body}
        onChange={(event) => onBody(event.target.value)}
        placeholder='Add an extended description...'
        aria-label='Extended description'
      />
      {repo.writable && repo.rev === MAIN && !repo.record?.discussionsOff && (
        <fieldset className='mt-3 space-y-1.5'>
          <legend className='sr-only'>Where it goes</legend>
          {[
            { on: false, words: 'Commit directly to the' },
            { on: true, words: 'Open as a pull request to the' }
          ].map(({ on, words }) => (
            <label key={words} className='flex cursor-pointer items-center gap-2'>
              <input
                type='radio'
                name='where'
                checked={asPull === on}
                onChange={() => onAsPull(on)}
                className='accent-gray-800 dark:accent-gray-300'
              />
              <span>
                {words} <code className={cn('text-sm', mono)}>main</code> branch
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {error && (
        <p role='alert' className='mt-3 text-sm text-red-600 dark:text-red-400'>
          {error}
        </p>
      )}
      <div className='mt-4 flex flex-wrap gap-2'>
        <button type='button' className={btnDark} disabled={disabled} onClick={onSend}>
          {busy ? 'Working…' : action}
        </button>
        <button type='button' className={btn} onClick={() => navigate(linkTo(repo, 'tree'))}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- metadata ------------------------------------------------ */

const select = cn(input, 'h-9 border text-sm');

/** The form above the README: writes the YAML so nobody has to know its keys. */
function Metadata({
  repo,
  text,
  onChange
}: {
  repo: RepoView;
  text: string;
  onChange: (text: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const meta = readCard(text);
  const set = (patch: Record<string, string | string[] | null>): void => onChange(setMeta(text, patch));
  const problems = cardProblems(
    text,
    repo.type,
    LICENSES.map(({ id }) => id)
  );
  return (
    <div className={cn('mb-4 rounded-lg border', line)}>
      <button
        type='button'
        aria-expanded={open}
        className='flex w-full cursor-pointer items-center px-4 py-2 font-semibold'
        onClick={() => setOpen(!open)}
      >
        Metadata UI
        <Icon name='chevron-down' className={cn('ml-2 text-gray-400', !open && '-rotate-90')} />
        {problems.length > 0 && (
          <span className='ml-auto text-sm font-normal text-red-600'>{problems.length} to fix</span>
        )}
      </button>
      {open && (
        <div className={cn('grid gap-x-6 gap-y-4 border-t p-4 @3xl:grid-cols-2', line)}>
          <label className='text-sm'>
            license
            <select
              className={cn(select, 'mt-1')}
              value={meta.license ?? ''}
              onChange={(event) => set({ license: event.target.value || null })}
            >
              <option value=''>None</option>
              {LICENSES.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {repo.type === 'model' && (
            <label className='text-sm'>
              pipeline_tag
              <select
                className={cn(select, 'mt-1')}
                value={meta.pipeline ?? ''}
                onChange={(event) => set({ pipeline_tag: event.target.value || null })}
              >
                <option value=''>Auto-detected</option>
                {TASKS.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Many
            label={repo.type === 'space' ? 'models' : 'language'}
            values={repo.type === 'space' ? [] : meta.languages}
            hidden={repo.type === 'space'}
            options={LANGUAGES.map(({ id, name }) => [id, name])}
            onChange={(language) => set({ language })}
          />
          {repo.type === 'model' && (
            <>
              <label className='text-sm'>
                library_name
                <select
                  className={cn(select, 'mt-1')}
                  value={meta.library ?? ''}
                  onChange={(event) => set({ library_name: event.target.value || null })}
                >
                  <option value=''>Auto-detected</option>
                  {LIBRARIES.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <Many
                label='base_model'
                placeholder='Qwen/Qwen3-8B'
                values={meta.baseModels}
                onChange={(base) => set({ base_model: base })}
              />
              <Many
                label='datasets'
                placeholder='HuggingFaceFW/fineweb'
                values={meta.datasets}
                onChange={(datasets) => set({ datasets })}
              />
            </>
          )}
          {repo.type === 'dataset' && (
            <>
              <Many
                label='task_categories'
                values={meta.taskCategories}
                options={TASKS.map(({ id, name }) => [id, name])}
                onChange={(tasks) => set({ task_categories: tasks })}
              />
              <Many
                label='size_categories'
                values={meta.sizeCategories}
                options={[
                  'n<1K',
                  '1K<n<10K',
                  '10K<n<100K',
                  '100K<n<1M',
                  '1M<n<10M',
                  '10M<n<100M',
                  '100M<n<1B'
                ].map((id) => [id, id])}
                onChange={(size) => set({ size_categories: size })}
              />
            </>
          )}
          <Many label='tags' placeholder='finance' values={meta.tags} onChange={(tags) => set({ tags })} />
          {problems.map((problem) => (
            <p key={problem} className='text-sm text-red-600 @3xl:col-span-2 dark:text-red-400'>
              {problem.slice(0, 200)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Many({
  label,
  values,
  options,
  onChange,
  placeholder,
  hidden
}: {
  label: string;
  values: string[];
  options?: [string, string][];
  onChange: (values: string[]) => void;
  placeholder?: string;
  hidden?: boolean;
}): React.JSX.Element | null {
  const [draft, setDraft] = useState('');
  if (hidden) return null;
  const add = (value: string): void => {
    const next = value.trim();
    if (next && !values.includes(next)) onChange([...values, next]);
    setDraft('');
  };
  return (
    <div className='text-sm'>
      {label}
      {options ? (
        <select
          aria-label={label}
          className={cn(select, 'mt-1')}
          value=''
          onChange={(event) => add(event.target.value)}
        >
          <option value=''>+ Add {label}</option>
          {options.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      ) : (
        <span className='mt-1 flex gap-2'>
          <input
            aria-label={label}
            className={select}
            value={draft}
            placeholder={placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              add(draft);
            }}
          />
          <Btn className='text-sm' disabled={!draft.trim()} onClick={() => add(draft)}>
            Add
          </Btn>
        </span>
      )}
      {values.length > 0 && (
        <span className='mt-2 flex flex-wrap gap-1.5'>
          {values.map((value) => (
            <Tag key={value} onRemove={() => onChange(values.filter((other) => other !== value))}>
              {options?.find(([id]) => id === value)?.[1] ?? value}
            </Tag>
          ))}
        </span>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- upload ------------------------------------------------- */

export function UploadFiles({ repo, dir }: { repo: RepoView; dir: string }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [asPull, setAsPull] = useState(!repo.writable);
  if (!me) return <SignIn repo={repo} />;
  if (!repo.record || repo.past) return <NotFound />;
  if (!isConfirmed(me))
    return (
      <section className={cn(wrap, 'flex-1 py-10')}>
        <Confirm />
      </section>
    );
  const add = (picked: PickedFile[]): void => {
    const names = new Set(picked.map(({ relativePath }) => relativePath));
    setFiles([...files.filter(({ relativePath }) => !names.has(relativePath)), ...picked]);
    setError(null);
  };
  const preset = files.length === 1 ? `Upload ${files[0].name}` : `Upload ${files.length} files`;
  const send = async (): Promise<void> => {
    setBusy(true);
    const change = {
      title: title.trim() || preset,
      body,
      add: files.map(({ volume, path, relativePath, sizeBytes }) => ({
        path: `${dir ? `${dir}/` : ''}${relativePath}`,
        size: sizeBytes,
        from: { volume, path }
      }))
    };
    if (asPull) {
      const problem = await propose(repo, change, navigate);
      setBusy(false);
      return setError(problem);
    }
    const done = await commit(repo.key, { ...change, branch: repo.rev });
    setBusy(false);
    if (!done.ok) return setError(done.error);
    toast(`${files.length} file${files.length === 1 ? '' : 's'} uploaded`);
    navigate(linkTo(repo, 'tree', dir), { replace: true });
  };
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      <PathBar repo={repo} path={dir} />
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          void onDrop(event.dataTransfer).then(add);
        }}
        className={cn(
          'rounded-lg border-2 border-dashed px-4 py-12 text-center',
          over ? 'border-blue-400 bg-blue-50/50 dark:bg-blue-950/30' : 'border-gray-200 dark:border-gray-800'
        )}
      >
        <Icon name='attach' className='mx-auto mb-3 text-2xl text-gray-400' />
        <p>Drag files or folders here, or browse this phone</p>
        <div className='mt-4 flex flex-wrap justify-center gap-2'>
          <Btn onClick={() => void pickFiles({ multiple: true, title: 'Upload to Hugging Face' }).then(add)}>
            Choose files
          </Btn>
          <Btn onClick={() => void pickFiles({ directory: true, title: 'Upload a folder' }).then(add)}>
            Choose a folder or .zip
          </Btn>
        </div>
      </div>
      {files.length > 0 && (
        <ul className={cn('mt-4 rounded-lg border', line)}>
          {files.map((file) => (
            <li
              key={file.relativePath}
              className={cn('flex items-center gap-3 border-t px-3 py-2 first:border-t-0', line)}
            >
              <Icon name='file' className='text-gray-300' />
              <span className={cn('min-w-0 flex-1 truncate text-sm', mono)}>{file.relativePath}</span>
              <span className='text-sm text-gray-400'>{fileSize(file.sizeBytes)}</span>
              <button
                type='button'
                aria-label={`Remove ${file.name}`}
                className='cursor-pointer p-1 text-gray-400'
                onClick={() => setFiles(files.filter((other) => other !== file))}
              >
                <Icon name='close' />
              </button>
            </li>
          ))}
        </ul>
      )}
      <CommitBox
        repo={repo}
        title={title}
        body={body}
        preset={files.length ? preset : 'Upload files'}
        onTitle={setTitle}
        onBody={setBody}
        error={error}
        disabled={busy || !files.length}
        busy={busy}
        onSend={() => void send()}
        asPull={asPull}
        onAsPull={setAsPull}
        action={asPull ? 'Open pull request' : `Commit changes to ${repo.rev}`}
      />
      <p className='mt-4 text-sm text-gray-500'>
        Large folders are easier from a terminal:{' '}
        <code
          className={mono}
        >{`hf upload ${repo.id} .${repo.type === 'model' ? '' : ` --repo-type ${repo.type}`}`}</code>
      </p>
    </section>
  );
}
