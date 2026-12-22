import { useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { tryService } from '@/kernel/services';
import { useNow } from '@/kernel/clock';
import { run } from '../../engine/commands';
import { EXTENSIONS, enabled, setEnabled } from '../../engine/extensions';
import { forgetFolder, machineFolder, openFolder, relative, shellPath } from '../../engine/folders';
import { code } from '../../engine/state';
import { activePath, openTab } from '../../engine/tabs';
import { canRun, deploy, runFile, runInTerminal } from '../../engine/terminal';
import { ExtensionMark } from '../editor/extension-page';
import { Icon } from '../icon';
import { Button, Empty, Field, Tool } from '../kit';
import { Section, SideTitle } from './section';
import type { Folder } from '../../engine/types';

export function RunView({ folder }: { folder: Folder | null }): React.JSX.Element {
  const { disabled } = code.use((s) => ({ disabled: s.disabled, layouts: s.layouts }));
  const [command, setCommand] = useState('');
  const path = activePath();
  const ready = folder && path && canRun(path) && enabled('code-runner', disabled);
  return (
    <>
      <SideTitle>Run and Debug</SideTitle>
      <Section title='Run' grow={false}>
        <Empty>
          {!folder ? (
            <>
              Open a folder with a Python, JavaScript or shell file to run it.
              <Button className='mt-3 w-full' onClick={() => run('file.openFolder')}>
                Open Folder
              </Button>
            </>
          ) : (
            <>
              {ready
                ? `Starts ${relative(folder, path)} in the integrated terminal.`
                : 'Open a Python, JavaScript or shell file which can be run.'}
              <Button
                className='mt-3 w-full'
                disabled={!ready}
                onClick={() => ready && void runFile(folder, path)}
              >
                Run Python, JavaScript or Shell File
              </Button>
              <p className='mt-4'>Or start a command of your own:</p>
              <div className='mt-2 flex gap-1.5'>
                <Field
                  value={command}
                  onChange={setCommand}
                  placeholder='python train.py'
                  aria-label='Command'
                  boxClassName='flex-1'
                  className='font-mono'
                  onEnter={() => command.trim() && runInTerminal(command.trim())}
                />
                <Tool
                  icon='play'
                  label='Run command'
                  disabled={!command.trim()}
                  onClick={() => runInTerminal(command.trim())}
                />
              </div>
              <p className='mt-4 text-xs text-(--v-dim)'>
                No debugger is installed: programs run, but they cannot be stopped at breakpoints.
              </p>
            </>
          )}
        </Empty>
      </Section>
      {folder && enabled('vercel', disabled) && (
        <Section title='Vercel' grow={false}>
          <Empty
            action={
              <Button className='w-full' onClick={() => deploy(folder)}>
                Deploy with Vercel CLI
              </Button>
            }
          >
            Types <code className='font-mono'>vercel</code> in the terminal for {folder.name}. The CLI asks
            you to log in the first time.
          </Empty>
        </Section>
      )}
    </>
  );
}

export function RemoteView({ folder }: { folder: Folder | null }): React.JSX.Element {
  useNow(5000);
  const { recent } = code.use((s) => ({ recent: s.recent }));
  const machines =
    tryService('compute')
      ?.machines()
      .filter(({ status }) => status !== 'terminated') ?? [];
  const gone = recent.filter((one) => one.machineId && !machines.some(({ id }) => id === one.machineId));
  return (
    <>
      <SideTitle tools={<Tool icon='add' label='Connect to Host…' onClick={() => run('remote.connect')} />}>
        Remote Explorer
      </SideTitle>
      <Section title='SSH' className='pb-3'>
        {!machines.length && (
          <Empty
            action={
              <Button className='w-full' onClick={() => openApp('playstore', '/')}>
                Find a GPU Cloud
              </Button>
            }
          >
            No machines found. Everything you rent, own or start as a notebook shows up here by itself, with
            its files and a terminal.
          </Empty>
        )}
        {machines.map((machine) => {
          const up = machine.status === 'running' || machine.status === 'degraded';
          const here = folder?.machineId === machine.id;
          return (
            <button
              key={machine.id}
              type='button'
              onClick={() => (up ? openFolder(machineFolder(machine)) : run('remote.connect'))}
              className={cn(
                'flex min-h-[44px] w-full items-center gap-2 px-4 py-1 text-left text-[13px] hover:bg-(--v-hover)',
                here && 'bg-(--v-select)'
              )}
            >
              <Icon
                name={up ? 'vm-active' : 'vm-outline'}
                className={up ? 'text-(--v-untracked)' : 'text-(--v-dim)'}
              />
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{machine.name}</span>
                <span className='block truncate text-xs text-(--v-dim)'>
                  {machine.ssh.user}@{machine.ssh.host}:{machine.ssh.port}
                </span>
              </span>
              <span className='text-xs text-(--v-dim)'>{here ? 'connected' : machine.status}</span>
            </button>
          );
        })}
        {gone.map((one) => (
          <div key={one.id} className='flex min-h-[32px] items-center gap-2 px-4 text-[13px] text-(--v-dim)'>
            <Icon name='vm-outline' />
            <span className='min-w-0 flex-1 truncate'>
              {one.remote} · {shellPath(one)} · gone
            </span>
            <Tool icon='close' label={`Forget ${one.remote}`} onClick={() => forgetFolder(one.id)} />
          </div>
        ))}
      </Section>
    </>
  );
}

export function ExtensionsView(): React.JSX.Element {
  const [text, setText] = useState('');
  const { disabled } = code.use((s) => ({ disabled: s.disabled }));
  const found = EXTENSIONS.filter(({ name, about, publisher }) =>
    `${name} ${about} ${publisher}`.toLowerCase().includes(text.trim().toLowerCase())
  );
  return (
    <>
      <SideTitle>Extensions</SideTitle>
      <div className='shrink-0 px-3 pb-2'>
        <Field
          value={text}
          onChange={setText}
          placeholder='Search Installed Extensions'
          aria-label='Search Installed Extensions'
        />
      </div>
      <Section title='Installed' count={found.length}>
        {found.map((extension) => {
          const on = enabled(extension.id, disabled);
          return (
            <div
              key={extension.id}
              className='flex min-h-[72px] items-center gap-3 px-3 py-2 hover:bg-(--v-hover)'
            >
              <button
                type='button'
                onClick={() => openTab({ kind: 'extension', extension: extension.id, preview: true })}
                className={cn('flex min-w-0 flex-1 gap-3 text-left', !on && 'opacity-50')}
              >
                <ExtensionMark extension={extension} size={42} />
                <span className='min-w-0'>
                  <span className='block truncate text-[13px] font-semibold'>{extension.name}</span>
                  <span className='line-clamp-1 text-[13px]'>{extension.about}</span>
                  <span className='block truncate text-xs text-(--v-dim)'>{extension.publisher}</span>
                </span>
              </button>
              <Button quiet={on} className='px-2!' onClick={() => setEnabled(extension.id, !on)}>
                {on ? 'Disable' : 'Enable'}
              </Button>
            </div>
          );
        })}
        {!found.length && <p className='px-5 py-3 text-[13px]'>No extensions found.</p>}
        <p className='px-5 py-3 text-xs text-(--v-dim)'>
          These come with the editor. There is no Marketplace here, so nothing else can be installed.
        </p>
      </Section>
    </>
  );
}
