import { useState } from 'react';
import { service } from '@/kernel/services';
import { openApp } from '@/os/api';
import { CopyButton } from '@/ui/code-block';
import { SERVICE } from '../engine/account';
import { Field, Input, inputClass, LinkButton, Outline, Primary } from './kit/controls';
import type { Id } from '@/contracts/common';

const MAKE = 'ssh-keygen -t ed25519';
const SHOW = 'cat ~/.ssh/id_ed25519.pub';

const Command = ({ children }: { children: string }): React.JSX.Element => (
  <span className='flex h-8 items-center gap-2 border border-(--hair) bg-(--inner) pr-1 pl-2.5'>
    <code className='no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-[11.5px] whitespace-nowrap'>
      {children}
    </code>
    <CopyButton text={children} label={`Copy ${children}`} />
  </span>
);

/** Name and public key, with the messages of the real check. */
export function SshKeyForm({
  onSaved,
  onCancel
}: {
  onSaved: (id: Id) => void;
  onCancel?: () => void;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [error, setError] = useState<{ field: 'name' | 'key'; text: string } | null>(null);
  const save = (): void => {
    if (!name.trim()) return setError({ field: 'name', text: 'Give the key a name.' });
    if (!publicKey.trim()) return setError({ field: 'key', text: 'Paste your public key.' });
    const result = service('cloud').addSshKey({ name: name.trim(), publicKey: publicKey.trim() }, SERVICE);
    if (!result.ok) return setError({ field: 'key', text: result.message });
    onSaved(result.key.id);
  };
  return (
    <form
      noValidate
      className='grid gap-4'
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field label='Key name' error={error?.field === 'name' ? error.text : null}>
        {(props) => (
          <Input
            {...props}
            value={name}
            maxLength={60}
            placeholder='my-phone'
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
      <Field
        label='SSH public key'
        error={error?.field === 'key' ? error.text : null}
        hint='The line from your .pub file. It starts with ssh-ed25519, ssh-rsa or ecdsa-sha2.'
      >
        {(props) => (
          <textarea
            {...props}
            rows={4}
            value={publicKey}
            spellCheck={false}
            autoCapitalize='off'
            autoComplete='off'
            placeholder='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... you@phone'
            className={`${inputClass} h-auto resize-y py-2.5 font-mono text-xs leading-5 break-all`}
            onChange={(event) => {
              setPublicKey(event.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
      <details className='border border-(--hair) text-xs'>
        <summary className='cursor-pointer px-3 py-2.5 text-(--soft) outline-none focus-visible:bg-(--raised)'>
          No key yet?
        </summary>
        <div className='grid gap-2 px-3 pb-3 text-(--muted)'>
          <p>Create a pair on the device you connect from:</p>
          <Command>{MAKE}</Command>
          <p>Then print the public half and paste it above:</p>
          <Command>{SHOW}</Command>
          <LinkButton
            className='w-fit'
            onClick={() => openApp('terminal', `/?cmd=${encodeURIComponent(MAKE)}`)}
          >
            Open in Termux
          </LinkButton>
        </div>
      </details>
      <div className='flex justify-end gap-2.5'>
        {onCancel && (
          <Outline className='h-9' onClick={onCancel}>
            Cancel
          </Outline>
        )}
        <Primary type='submit'>Add SSH Key</Primary>
      </div>
    </form>
  );
}
