import { useState } from 'react';
import cn from 'clsx';
import { Copy, MoreHorizontal, Plus } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { shortDate, timeAgo } from '@/ui/format';
import { createKey, edit, isDead, projectsOf } from '../../engine/dev/orgs';
import { FIELD, IconButton, Main, Outline, TextLink } from '../chat/kit';
import { ConsoleMenu, Empty, Modal, PageBody, Select, TH, useConsole } from './kit';
import { DOCS } from './vendor';
import type { ApiKey } from '../../engine/dev/orgs';

const LIVES: [string, string][] = [
  ['0', 'Never expires'],
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['365', '1 year']
];
const date = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

export function CreateKey({
  onClose,
  projectId
}: {
  onClose: () => void;
  projectId?: string;
}): React.JSX.Element {
  const { org, vendor } = useConsole();
  const [name, setName] = useState('');
  const [life, setLife] = useState('0');
  const [project, setProject] = useState(projectId ?? projectsOf(org)[0].id);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const make = async (): Promise<void> => {
    setBusy(true);
    const expiresAt = Number(life) ? clock.now() + Number(life) * DAY : undefined;
    setSecret(await createKey(org.id, name, expiresAt, project));
    setBusy(false);
  };
  const copy = async (): Promise<void> => {
    const ok = await copyText(secret ?? '');
    setCopied(ok);
    if (!ok) toast('Copying is not allowed here. Select the key and copy it.');
  };
  if (secret)
    return (
      <Modal title='Save your key' onClose={onClose} fixed>
        <p className='mb-4 text-(--soft)'>
          Save this key in a safe place now. You will not be able to view it again. Anyone who has it can make
          requests that you pay for. If you lose it, create a new one.
        </p>
        <div className='flex gap-2'>
          <input
            readOnly
            autoFocus
            aria-label='Your API key'
            value={secret}
            onFocus={({ target }) => {
              target.select();
              requestAnimationFrame(() => (target.scrollLeft = 0));
            }}
            className={cn(FIELD, 'min-w-0 font-mono text-[13px]!')}
          />
          <Main className='shrink-0' onClick={() => void copy()}>
            <Copy size={15} /> {copied ? 'Copied' : 'Copy'}
          </Main>
        </div>
        <div className='mt-5 flex justify-end'>
          <Outline onClick={onClose}>Done</Outline>
        </div>
      </Modal>
    );
  return (
    <Modal title={vendor === 'openai' ? 'Create new secret key' : 'Create API key'} onClose={onClose}>
      <form
        className='grid grid-cols-[minmax(0,1fr)] gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          void make();
        }}
      >
        <label className='grid gap-1.5'>
          <span className='font-medium'>Name</span>
          <input
            autoFocus
            maxLength={60}
            placeholder={vendor === 'anthropic' ? 'my-secret-key' : 'My Test Key'}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={FIELD}
          />
        </label>
        <label className='grid gap-1.5'>
          <span className='font-medium'>{vendor === 'anthropic' ? 'Workspace' : 'Project'}</span>
          <Select
            label={vendor === 'anthropic' ? 'Workspace' : 'Project'}
            value={project}
            options={projectsOf(org).map(({ id, name }) => [id, name])}
            onChange={setProject}
          />
        </label>
        <label className='grid gap-1.5'>
          <span className='font-medium'>Expiration</span>
          <Select label='Expiration' value={life} options={LIVES} onChange={setLife} />
        </label>
        <div className='flex justify-end gap-2'>
          <Outline onClick={onClose}>Cancel</Outline>
          <Main type='submit' disabled={busy || (vendor !== 'openai' && !name.trim())}>
            {vendor === 'openai' ? 'Create secret key' : 'Create key'}
          </Main>
        </div>
      </form>
    </Modal>
  );
}

function RenameKey({ apiKey, onClose }: { apiKey: ApiKey; onClose: () => void }): React.JSX.Element {
  const { org } = useConsole();
  const [name, setName] = useState(apiKey.name);
  return (
    <Modal title='Rename key' onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          edit(org.id, ({ keys }) => {
            const key = keys.find(({ id }) => id === apiKey.id);
            if (key) key.name = name.trim();
          });
          onClose();
        }}
      >
        <input
          autoFocus
          aria-label='Name'
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={FIELD}
        />
        <div className='mt-4 flex justify-end gap-2'>
          <Outline onClick={onClose}>Cancel</Outline>
          <Main type='submit' disabled={!name.trim()}>
            Save
          </Main>
        </div>
      </form>
    </Modal>
  );
}

function DeleteKey({ apiKey, onClose }: { apiKey: ApiKey; onClose: () => void }): React.JSX.Element {
  const { org, vendor } = useConsole();
  const word = vendor === 'openai' ? 'Revoke' : 'Delete';
  return (
    <Modal title={`${word} ${apiKey.name}?`} onClose={onClose}>
      <p className='text-(--soft)'>
        Requests with <code className='font-mono text-[13px]'>{apiKey.hint}</code> will be rejected at once.
        This cannot be undone.
      </p>
      <div className='mt-5 flex justify-end gap-2'>
        <Outline onClick={onClose}>Cancel</Outline>
        <Main
          className='bg-(--danger)! text-white!'
          onClick={() => {
            edit(org.id, (draft) => {
              draft.keys = draft.keys.filter(({ id }) => id !== apiKey.id);
            });
            onClose();
          }}
        >
          {word} key
        </Main>
      </div>
    </Modal>
  );
}

export function Keys(): React.JSX.Element {
  const { org, vendor, go } = useConsole();
  const [open, setOpen] = useState<{ what: 'create' } | { what: 'rename' | 'delete'; key: ApiKey } | null>(
    null
  );
  const close = (): void => setOpen(null);
  const projects = projectsOf(org);
  const make = (
    <Main onClick={() => setOpen({ what: 'create' })}>
      <Plus size={16} />{' '}
      {vendor === 'openai' ? 'Create new secret key' : vendor === 'google' ? 'Create API key' : 'Create key'}
    </Main>
  );
  return (
    <PageBody
      title={vendor === 'google' ? 'API Keys' : 'API keys'}
      actions={make}
      text={
        <>
          {vendor === 'openai'
            ? 'Do not share your API key with others or expose it in the browser or other client-side code. '
            : 'A key acts as the account it was created for. Everything made with it is billed to this organization. '}
          <TextLink onClick={() => openUrl(DOCS[vendor].keys)}>How to use a key</TextLink>
        </>
      }
    >
      {org.keys.length ? (
        <table className='w-full'>
          <thead>
            <tr className='border-b border-(--line)'>
              <th className={TH}>{vendor === 'openai' ? 'Name' : 'Key'}</th>
              <th className={cn(TH, 'hidden w-32 @3xl/app:table-cell')}>Created</th>
              <th className={cn(TH, 'hidden w-32 @2xl/app:table-cell')}>Last used</th>
              <th className={cn(TH, 'w-28')}>Expires</th>
              <th className='w-9' />
            </tr>
          </thead>
          <tbody>
            {org.keys.map((key) => (
              <tr
                key={key.id}
                className='border-b border-(--line) text-(--soft) last:border-0 hover:bg-(--hover)/60'
              >
                <td className='max-w-0 py-3 pr-4'>
                  <span
                    className={cn(
                      'block truncate text-[15px]',
                      isDead(key) ? 'text-(--faint)' : 'text-(--ink)'
                    )}
                  >
                    {key.name}
                    {key.disabled && ' (disabled)'}
                  </span>
                  <span className='block truncate font-mono text-[13px] text-(--faint)'>{key.hint}</span>
                  {projects.length > 1 && (
                    <span className='block truncate text-[13px] text-(--soft)'>
                      {(projects.find(({ id }) => id === key.projectId) ?? projects[0]).name}
                    </span>
                  )}
                </td>
                <td className='hidden @3xl/app:table-cell'>{shortDate(key.createdAt)}</td>
                <td className='hidden @2xl/app:table-cell'>
                  {key.lastUsedAt ? timeAgo(key.lastUsedAt, { style: 'long' }) : 'Never'}
                </td>
                <td>
                  {key.expiresAt ? (isDead(key) && !key.disabled ? 'Expired' : date(key.expiresAt)) : '—'}
                </td>
                <td>
                  <ConsoleMenu
                    label={`Options for ${key.name}`}
                    align='end'
                    trigger={
                      <IconButton label={`Options for ${key.name}`}>
                        <MoreHorizontal size={17} />
                      </IconButton>
                    }
                    items={[
                      { label: 'Rename', onSelect: () => setOpen({ what: 'rename', key }) },
                      {
                        label: key.disabled ? 'Enable' : 'Disable',
                        onSelect: () =>
                          edit(org.id, ({ keys }) => {
                            const mine = keys.find(({ id }) => id === key.id);
                            if (mine) mine.disabled = !mine.disabled;
                          })
                      },
                      { label: 'See usage', onSelect: () => go('usage') },
                      {
                        label: vendor === 'openai' ? 'Revoke' : 'Delete',
                        danger: true,
                        onSelect: () => setOpen({ what: 'delete', key })
                      }
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty
          title='No API keys yet'
          text='Programs identify themselves with a key. Create one to call the API from the terminal or from your code.'
        />
      )}
      {open?.what === 'create' && <CreateKey onClose={close} />}
      {open?.what === 'rename' && <RenameKey apiKey={open.key} onClose={close} />}
      {open?.what === 'delete' && <DeleteKey apiKey={open.key} onClose={close} />}
    </PageBody>
  );
}
