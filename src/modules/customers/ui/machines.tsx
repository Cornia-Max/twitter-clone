import { useState } from 'react';
import cn from 'clsx';
import { KeyRound, SquareTerminal } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openApp } from '@/os/api';
import { CopyButton } from '@/ui/code-block';
import { loginOf, nodesIn } from '@/world/account-desk/handover';
import { inWords, machinesOf, nodesOf } from '@/world/account-desk/machines';
import { Button, line, Section, soft } from './kit';
import type { CustomerFile, CustomerMachines } from '@/contracts/account-desk';
import type { Machine } from '@/contracts/compute';

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
const PAGE = 8;

const STATE: Partial<Record<Machine['status'], string>> = {
  provisioning: 'Starting',
  starting: 'Starting',
  stopped: 'Switched off',
  offline: 'Not reachable',
  maintenance: 'Maintenance'
};
const icon = 'grid size-10 shrink-0 cursor-pointer place-items-center';

function Node({ machine }: { machine: Machine }): React.JSX.Element {
  const login = loginOf(machine);
  const busy = STATE[machine.status];
  return (
    <li className={cn('flex items-center gap-1 border-b py-1 last:border-0', line)}>
      <div className='min-w-0 flex-1 py-1.5'>
        <p className='truncate text-[14px] font-medium'>{machine.name}</p>
        <p className={cn('truncate font-mono text-[12px]', soft)}>{busy ?? login}</p>
      </div>
      {!busy && (
        <>
          <CopyButton text={login} label={`Copy the login for ${machine.name}`} className={icon} />
          <button
            type='button'
            aria-label={`Open ${machine.name} in Termux`}
            className={icon}
            onClick={() => openApp('terminal', `/?cmd=${encodeURIComponent(login)}`)}
          >
            <SquareTerminal size={18} />
          </button>
        </>
      )}
    </li>
  );
}

function AddKey({ one, first }: { one: CustomerMachines; first: boolean }): React.JSX.Element {
  const [key, setKey] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  if (key === null)
    return (
      <div className='mt-3 grid justify-items-start gap-2'>
        {first && (
          <p className='text-[14px]'>
            Add your SSH public key before you log in. In Termux, ssh-keygen makes one and cat
            ~/.ssh/id_ed25519.pub shows it.
          </p>
        )}
        <Button quiet onClick={() => setKey('')}>
          <KeyRound size={16} /> Add SSH key
        </Button>
        {said && <p className={cn('text-[13px]', soft)}>{said}</p>}
      </div>
    );
  return (
    <form
      className='mt-3 grid gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = service('cloud').letIn(one.id, key);
        setSaid(wrong ?? 'The key is on every node.');
        if (!wrong) setKey(null);
      }}
    >
      <textarea
        autoFocus
        aria-label='SSH public key'
        placeholder='ssh-ed25519 …'
        rows={3}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        className={cn('w-full rounded-(--round) border bg-transparent px-3 py-2 font-mono text-[16px]', line)}
      />
      {said && <p className='text-[13px] font-medium'>{said}</p>}
      <div className='flex gap-2'>
        <Button disabled={!key.trim()}>Save key</Button>
        <Button quiet onClick={() => setKey(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Cluster({ one }: { one: CustomerMachines }): React.JSX.Element {
  useNow(2 * SECOND);
  const [shown, setShown] = useState(PAGE);
  const nodes = nodesIn(one.id).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const up = nodes.filter(({ status }) => !STATE[status]).length;
  return (
    <div className='not-first:mt-6'>
      <p className='text-[15px] font-medium'>{inWords(one)}</p>
      <p className={cn('text-[13px]', soft)}>
        {one.status === 'held'
          ? `${nodesOf(one.gpuCount)} nodes, handed over on ${day(one.from)}, yours until ${day(one.until)}`
          : one.status === 'off'
            ? `Switched off. Your disks are kept.`
            : `${up} of ${nodes.length} nodes running, until ${day(one.until)}`}
      </p>
      {nodes.length > 0 && (
        <>
          <ul className={cn('mt-2 border-t', line)}>
            {nodes.slice(0, shown).map((machine) => (
              <Node key={machine.id} machine={machine} />
            ))}
          </ul>
          {shown < nodes.length && (
            <div className='mt-2'>
              <Button quiet onClick={() => setShown((n) => n + 4 * PAGE)}>
                Show more nodes
              </Button>
            </div>
          )}
          <AddKey one={one} first={!nodes.some(({ authorizedKeys }) => authorizedKeys?.length)} />
        </>
      )}
    </div>
  );
}

/** Machines rented from a company without an app here: every node with its login. */
export function Machines({ file }: { file: CustomerFile }): React.JSX.Element | null {
  const all = machinesOf(file);
  if (!all.length) return null;
  return (
    <Section title='Your machines'>
      {all.map((one) => (
        <Cluster key={one.id} one={one} />
      ))}
    </Section>
  );
}
