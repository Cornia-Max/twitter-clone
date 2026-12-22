import { useState } from 'react';
import { ArrowLeft, ArrowRight, SquareTerminal } from 'lucide-react';
import { openApp } from '@/os/api';
import { CopyButton } from '@/ui/code-block';
import { operatorOf, regionName } from '../../engine/catalog';
import { sshCommand } from '../../engine/instances';
import { IconButton, LinkButton, Outline } from '../kit/controls';
import { VendorMark } from '../kit/icons';
import { Panel } from '../kit/panel';
import { BootProgress, lookOf, StatusBadge } from './state';
import type { Machine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

const up = (machine: Machine): boolean => ['running', 'terminating'].includes(lookOf(machine));
const gpus = (nodes: Machine[]): number => nodes.reduce((sum, { gpuCount }) => sum + gpuCount, 0);
const nameOf = ([first]: Machine[]): string => first.name.replace(/-\d+$/, '');

/** Machines that were reserved together, as one. */
export function ClusterCard({
  nodes,
  go
}: {
  nodes: Machine[];
  go: (to: string) => void;
}): React.JSX.Element {
  const [first] = nodes;
  return (
    <Panel tone='blue' className='flex flex-col p-5'>
      <div className='flex items-start gap-3 pr-2'>
        <VendorMark gpu={first.vm?.gpuType ?? ''} className='mt-1 shrink-0' />
        <div className='min-w-0 flex-1'>
          <h3 className='truncate font-mono text-[15px] font-semibold'>{nameOf(nodes)}</h3>
          <p className='mt-0.5 text-xs text-(--muted)'>
            {gpus(nodes).toLocaleString('en-US')}x {first.vm?.gpuName} · {operatorOf(first)}
          </p>
        </div>
        <StatusBadge machine={nodes.find((node) => !up(node)) ?? first} />
      </div>
      <p className='mt-4 border-y border-(--hair) py-3 text-[13px]'>
        {nodes.filter(up).length} of {nodes.length} nodes running
        <span className='text-(--muted)'>, {regionName(first.vm?.cluster ?? '')}, paid by contract</span>
      </p>
      <Outline
        className='mt-3 h-9'
        onClick={() => go(`/instances?cluster=${encodeURIComponent(first.clusterId ?? '')}`)}
      >
        Nodes <ArrowRight aria-hidden size={13} />
      </Outline>
    </Panel>
  );
}

const PAGE = 16;

export function Nodes({
  nodes,
  now,
  go,
  onOpen
}: {
  nodes: Machine[];
  now: Ms;
  go: (to: string) => void;
  onOpen: (id: Id) => void;
}): React.JSX.Element {
  const [shown, setShown] = useState(PAGE);
  const sorted = [...nodes].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return (
    <div className='mt-5'>
      <LinkButton onClick={() => go('/instances')}>
        <ArrowLeft aria-hidden size={13} className='mr-1.5 inline' />
        All instances
      </LinkButton>
      <h2 className='mt-4 font-mono text-[18px]'>
        {nameOf(sorted)}{' '}
        <span className='text-(--muted)'>
          {nodes.length} nodes, {gpus(nodes).toLocaleString('en-US')} GPUs
        </span>
      </h2>
      <ul className='mt-4 divide-y divide-(--hair) border border-(--hair) bg-(--card)'>
        {sorted.slice(0, shown).map((node) => (
          <li key={node.id} className='flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3'>
            <button
              type='button'
              className='min-w-0 flex-1 basis-40 cursor-pointer text-left outline-none focus-visible:underline'
              onClick={() => onOpen(node.id)}
            >
              <span className='block truncate font-mono text-[13px]'>{node.name}</span>
              <span className='mt-0.5 block text-xs text-(--muted)'>
                {node.gpuCount}x {node.vm?.gpuName}
              </span>
            </button>
            {up(node) ? (
              <span className='flex min-w-0 items-center gap-1.5'>
                <code className='truncate font-mono text-xs'>{sshCommand(node)}</code>
                <CopyButton text={sshCommand(node)} label='Copy SSH command' size={14} />
                <IconButton
                  label='Open in Termux'
                  className='size-9'
                  onClick={() => openApp('terminal', `/?cmd=${encodeURIComponent(sshCommand(node))}`)}
                >
                  <SquareTerminal size={15} />
                </IconButton>
              </span>
            ) : lookOf(node) === 'stopped' ? (
              <span className='text-xs text-(--muted)'>{node.statusReason ?? 'Switched off'}</span>
            ) : (
              <BootProgress machine={node} now={now} />
            )}
          </li>
        ))}
      </ul>
      {shown < sorted.length && (
        <Outline className='mt-3 h-9 w-full' onClick={() => setShown((n) => n + 4 * PAGE)}>
          Show more nodes
        </Outline>
      )}
    </div>
  );
}
