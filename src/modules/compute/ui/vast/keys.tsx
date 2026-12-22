import { useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import { openApp } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { cloud, useSshKeys } from '../../engine';
import { dateOnly } from '../shared/labels';
import { Button, Field, IconButton, Input, Note, Panel, Textarea } from './kit';

export function Keys(): React.JSX.Element {
  const account = useAccount('vast');
  const keys = useSshKeys('vast');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = (): void => {
    const result = cloud.addSshKey({ name, publicKey: text }, 'vast');
    if (!result.ok) return setError(result.message);
    setName('');
    setText('');
    setError(null);
  };
  return (
    <div className='mx-auto grid max-w-[1000px] grid-cols-1 items-start gap-4 px-4 py-5 @3xl:grid-cols-2 @3xl:px-6'>
      <Panel className='p-5'>
        <h2 className='mb-2 text-sm font-semibold'>SSH Keys</h2>
        {keys.length ? (
          <ul className='divide-y divide-neutral-200'>
            {keys.map((k) => (
              <li key={k.id} className='flex items-center gap-3 py-2.5 text-sm'>
                <KeyRound size={15} className='shrink-0 text-neutral-500' aria-hidden />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate'>{k.name}</span>
                  <span className='block truncate font-mono text-xs text-neutral-500'>{k.publicKey}</span>
                  <span className='block text-xs text-neutral-500'>Added {dateOnly(k.createdAt)}</span>
                </span>
                <IconButton label={`Delete ${k.name}`} onClick={() => cloud.removeSshKey(k.id)}>
                  <Trash2 size={15} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className='py-4 text-sm text-neutral-500'>
            No keys saved. New instances accept every key listed here.
          </p>
        )}
      </Panel>
      <Panel className='p-5'>
        <form className='grid grid-cols-1 gap-3' onSubmit={(e) => (e.preventDefault(), add())}>
          <h2 className='text-sm font-semibold'>New SSH Key</h2>
          <Field label='Name'>
            <Input name='ssh-name' value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label='Public key'
            hint='Make one in the terminal with ssh-keygen -t ed25519 and paste the .pub file.'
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
          {error && <Note tone='error'>{error}</Note>}
          <div className='flex gap-2'>
            <Button type='submit' tone='primary' disabled={!text.trim()}>
              Save Key
            </Button>
            <Button onClick={() => openApp('terminal')}>Open Terminal</Button>
          </div>
        </form>
      </Panel>
      {account && (
        <p className='text-xs text-neutral-500 @3xl:col-span-2'>
          Logged in as {account.email ?? account.displayName}
        </p>
      )}
    </div>
  );
}
