import cn from 'clsx';
import { ExternalLink, SquareTerminal } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { openApp, openUrl } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { isUp } from '../shared/labels';
import { Button, Card, Command, CopyButton, Note, Toggle } from './kit';
import { consoleState } from './state';
import type { ReactNode } from 'react';
import type { Machine } from '@/contracts/compute';

function Block({
  title,
  about,
  children
}: {
  title: string;
  about: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card className='grid grid-cols-1 gap-3 p-4'>
      <div>
        <h3 className='text-sm font-medium text-neutral-100'>{title}</h3>
        <p className='mt-0.5 text-[13px] text-neutral-400'>{about}</p>
      </div>
      {children}
    </Card>
  );
}

const Badge = ({
  tone,
  children
}: {
  tone: 'green' | 'grey' | 'blue';
  children: ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs',
      {
        green: 'bg-green-500/12 text-green-400',
        grey: 'bg-(--rp-raised) text-neutral-400',
        blue: 'bg-sky-500/12 text-sky-300'
      }[tone]
    )}
  >
    <span className='size-1.5 rounded-full bg-current' /> {children}
  </span>
);

/** Suffix of the login name at the SSH proxy. */
const proxyLogin = (id: string): string => `${id}-${hash(`proxy:${id}`).toString(16).padStart(8, '0')}`;

export function Connect({ pod, waiting }: { pod: Machine; waiting: boolean }): React.JSX.Element {
  const up = isUp(pod.status);
  const terminal = consoleState.use((s) => !!s.terminals[pod.id]);
  const http = (pod.ports ?? []).filter((p) => p.protocol === 'http');
  const tcp = (pod.ports ?? []).filter((p) => p.protocol === 'tcp');
  const state = up ? (
    <Badge tone='green'>Ready</Badge>
  ) : waiting ? (
    <Badge tone='blue'>Initializing</Badge>
  ) : (
    <Badge tone='grey'>Not ready</Badge>
  );
  const open = (port: number, url: string): void =>
    port === 8888 ? openApp('colab', `/?machine=${pod.id}`) : openUrl(url);
  return (
    <>
      {waiting && (
        <Note>
          <span className='flex items-center gap-2'>
            <Spinner size={14} /> {pod.statusReason ?? 'Starting'}. Services become available when the
            container is up; the progress is under Logs.
          </span>
        </Note>
      )}
      <Block
        title='HTTP Services'
        about='Connect to your service using HTTP using a proxied domain and port.'
      >
        {http.length ? (
          <ul className='divide-y divide-(--rp-line) rounded-[4px] border border-(--rp-line)'>
            {http.map((p) => (
              <li key={p.port} className='flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm'>
                <span className='text-neutral-400'>Port {p.port}</span>
                <span className='text-neutral-600' aria-hidden>
                  →
                </span>
                <button
                  type='button'
                  disabled={!up}
                  onClick={() => open(p.port, p.url)}
                  className='inline-flex min-w-0 items-center gap-1.5 text-violet-300 enabled:hover:underline disabled:text-neutral-500'
                >
                  <span className='truncate'>{p.label ?? 'HTTP Service'}</span> <ExternalLink size={13} />
                </button>
                <span className='flex-1' />
                {state}
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-neutral-500'>No HTTP ports are exposed. Add one with Edit Pod.</p>
        )}
      </Block>

      <Block title='SSH' about='Connect to your pod using SSH. (No support for SCP & SFTP)'>
        <Command text={`ssh ${proxyLogin(pod.id)}@ssh.runpod.io -i ~/.ssh/id_ed25519`} />
      </Block>
      {tcp.some((p) => p.port === 22) && (
        <Block
          title='SSH over exposed TCP'
          about='Connect to your pod using SSH over a direct TCP connection. (Supports SCP & SFTP)'
        >
          <Command text={`ssh ${pod.ssh.user}@${pod.ssh.host} -p ${pod.ssh.port} -i ~/.ssh/id_ed25519`} />
          {!pod.authorizedKeys?.length && (
            <p className='text-xs text-amber-300'>
              No SSH key was saved when this Pod was deployed, so it refuses every login. Use the web
              terminal, or add your public key to /root/.ssh/authorized_keys.
            </p>
          )}
        </Block>
      )}

      <Block title='Web Terminal' about='Connect to your pod using a terminal directly in your browser.'>
        <div className='flex flex-wrap items-center gap-3 rounded-[4px] border border-(--rp-line) bg-(--rp-raised) px-3 py-2.5 text-sm'>
          <Toggle
            label='Enable Web Terminal'
            on={terminal && up}
            disabled={!up}
            onChange={(on) =>
              consoleState.set((s) => {
                if (on) s.terminals[pod.id] = clock.now();
                else delete s.terminals[pod.id];
              })
            }
          />
          <span>Enable Web Terminal</span>
          {terminal && up ? <Badge tone='green'>Running</Badge> : <Badge tone='grey'>Stopped</Badge>}
          <span className='flex-1' />
          <Button disabled={!terminal || !up} onClick={() => openApp('terminal', `/?machine=${pod.id}`)}>
            <SquareTerminal size={15} /> Open Web Terminal
          </Button>
        </div>
      </Block>

      {tcp.length > 0 && (
        <Block
          title='Direct TCP Ports'
          about='Connect to your pod using a direct TCP connection to the exposed port.'
        >
          <ul className='grid grid-cols-1 gap-1.5'>
            {tcp.map((p) => (
              <li
                key={p.port}
                className='flex items-center rounded-[4px] border border-(--rp-line) bg-(--rp-raised) pl-3 font-mono text-[13px]'
              >
                <span className='min-w-0 flex-1 truncate py-2'>
                  {p.url} <span className='text-neutral-500'>→ :{p.port}</span>
                </span>
                <CopyButton text={p.url} label='Copy address' />
              </li>
            ))}
          </ul>
        </Block>
      )}
    </>
  );
}
