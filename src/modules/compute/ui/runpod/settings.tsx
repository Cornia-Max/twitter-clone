import { useEffect, useRef, useState } from 'react';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { useAccount } from '@/world/accounts';
import { cloud, useSshKeys } from '../../engine';
import { dateOnly } from '../shared/labels';
import {
  Button,
  Card,
  CopyButton,
  Fact,
  Field,
  IconButton,
  Input,
  Modal,
  Note,
  Page,
  Select,
  Textarea,
  Toggle
} from './kit';
import { audit, consoleState, createApiKey, maskKey, removeApiKey, updateApiKey } from './state';
import type { Access, ApiKey } from './state';

const ACCESS: Record<Access, string> = { all: 'All', restricted: 'Restricted', read: 'Read only' };

function NewApiKey({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [access, setAccess] = useState<Access>('all');
  const [made, setMade] = useState<ApiKey | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title={made ? 'Your new API key' : 'Create API Key'}
      footer={
        made ? (
          <Button tone='primary' onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              tone='primary'
              disabled={!name.trim()}
              onClick={() => setMade(createApiKey(name, access))}
            >
              Create
            </Button>
          </>
        )
      }
    >
      {made ? (
        <div className='grid grid-cols-1 gap-3 text-sm'>
          <div className='flex items-center rounded-[4px] border border-(--rp-edge) bg-(--rp-field) pl-3 font-mono text-[13px]'>
            <code className='min-w-0 flex-1 py-2 break-all'>{made.token}</code>
            <CopyButton text={made.token} label='Copy API key' />
          </div>
          <Note tone='warning'>
            Copy it now. For your security it will not be shown again. Anyone who has it can use your account.
          </Note>
        </div>
      ) : (
        <div className='grid grid-cols-1 gap-4'>
          <Field label='Name'>
            <Input
              name='key-name'
              autoFocus
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label='Permissions'>
            <Select className='w-full' value={access} onChange={(e) => setAccess(e.target.value as Access)}>
              <option value='all'>All</option>
              <option value='restricted'>Restricted</option>
              <option value='read'>Read only</option>
            </Select>
          </Field>
        </div>
      )}
    </Modal>
  );
}

function ApiKeys(): React.JSX.Element {
  const keys = consoleState.use((s) => s.keys);
  const [creating, setCreating] = useState(false);
  const [doomed, setDoomed] = useState<ApiKey | null>(null);
  return (
    <Card className='p-4'>
      <header className='mb-2 flex items-center justify-between gap-3'>
        <h2 className='text-sm font-medium text-neutral-100'>API Keys</h2>
        <Button small onClick={() => setCreating(true)}>
          <Plus size={13} /> Create API Key
        </Button>
      </header>
      {keys.length === 0 ? (
        <p className='py-4 text-sm text-neutral-500'>No API keys.</p>
      ) : (
        <ul className='divide-y divide-(--rp-line)'>
          {keys.map((k) => (
            <li key={k.id} className='flex items-center gap-3 py-2.5'>
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm text-neutral-100'>{k.name}</span>
                <span className='block truncate font-mono text-xs text-neutral-500'>{maskKey(k.token)}</span>
                <span className='block text-xs text-neutral-500'>
                  {ACCESS[k.access]}, created {dateOnly(k.createdAt)}
                </span>
              </span>
              <Toggle
                label={`${k.name} enabled`}
                on={k.enabled}
                onChange={(enabled) => updateApiKey(k.id, { enabled })}
              />
              <IconButton label={`Delete ${k.name}`} onClick={() => setDoomed(k)}>
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {creating && <NewApiKey onClose={() => setCreating(false)} />}
      <Modal
        open={!!doomed}
        onClose={() => setDoomed(null)}
        title='Delete API Key'
        footer={
          <>
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button
              tone='danger'
              onClick={() => {
                if (doomed) removeApiKey(doomed.id);
                setDoomed(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className='text-sm text-neutral-300'>
          Everything that uses <strong className='text-neutral-100'>{doomed?.name}</strong> stops working at
          once.
        </p>
      </Modal>
    </Card>
  );
}

function SshKeys(): React.JSX.Element {
  const keys = useSshKeys();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = (): void => {
    const result = cloud.addSshKey({ name, publicKey: text });
    if (!result.ok) return setError(result.message);
    audit('SSH Key', 'Add SSH Key', result.key.name);
    toast('SSH key saved');
    setText('');
    setName('');
    setError(null);
  };
  return (
    <Card id='ssh' className='grid grid-cols-1 gap-4 p-4'>
      <div>
        <h2 className='text-sm font-medium text-neutral-100'>SSH Public Keys</h2>
        <p className='mt-0.5 text-[13px] text-neutral-400'>
          Copied into a Pod when it is deployed. Pods that already run keep the keys they have.
        </p>
      </div>
      {keys.length > 0 && (
        <ul className='divide-y divide-(--rp-line)'>
          {keys.map((k) => (
            <li key={k.id} className='flex items-center gap-3 py-2'>
              <KeyRound size={15} className='shrink-0 text-neutral-500' aria-hidden />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm text-neutral-100'>{k.name}</span>
                <span className='block truncate font-mono text-xs text-neutral-500'>{k.publicKey}</span>
              </span>
              <IconButton
                label={`Remove ${k.name}`}
                onClick={() => {
                  cloud.removeSshKey(k.id);
                  audit('SSH Key', 'Remove SSH Key', k.name);
                }}
              >
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form className='grid grid-cols-1 gap-3' onSubmit={(e) => (e.preventDefault(), add())}>
        <Field label='Name'>
          <Input name='ssh-name' value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field
          label='Public key'
          error={error}
          hint={
            <>
              Make one in the terminal with <code className='font-mono'>ssh-keygen -t ed25519</code> and paste
              the .pub file.
            </>
          }
        >
          <Textarea
            name='ssh-key'
            rows={3}
            className='font-mono text-[13px]!'
            placeholder='ssh-ed25519 AAAA...'
            value={text}
            onChange={(e) => (setText(e.target.value), setError(null))}
          />
        </Field>
        <div className='flex gap-2'>
          <Button type='submit' tone='primary' disabled={!text.trim()}>
            Add SSH Key
          </Button>
          <Button onClick={() => openApp('terminal')}>Open Terminal</Button>
        </div>
      </form>
    </Card>
  );
}

export function SettingsPage({ section }: { section?: string }): React.JSX.Element {
  const account = useAccount('runpod');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (section === 'ssh') root.current?.querySelector('#ssh')?.scrollIntoView({ block: 'start' });
  }, [section]);
  return (
    <Page title='Settings'>
      <div ref={root} className='grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2'>
        <div className='grid grid-cols-1 gap-4'>
          {account && (
            <Card className='p-4'>
              <h2 className='mb-3 text-sm font-medium text-neutral-100'>Account</h2>
              <div className='mb-2 flex items-center gap-3'>
                <Avatar src={account.avatarUrl} name={account.displayName} size={44} />
                <div className='min-w-0'>
                  <p className='truncate text-sm text-neutral-100'>{account.displayName}</p>
                  <p className='truncate text-[13px] text-neutral-400'>{account.email}</p>
                </div>
              </div>
              <dl>
                <Fact label='User ID'>
                  <span className='font-mono text-[13px]'>{account.id}</span>
                </Fact>
                <Fact label='Signs in with'>
                  {
                    {
                      google: 'Google',
                      linkedin: 'LinkedIn',
                      password: 'Email and password',
                      phone: 'Phone',
                      system: 'GitHub'
                    }[account.via]
                  }
                </Fact>
                <Fact label='Member since'>{dateOnly(account.createdAt)}</Fact>
              </dl>
            </Card>
          )}
          <ApiKeys />
        </div>
        <SshKeys />
      </div>
    </Page>
  );
}
