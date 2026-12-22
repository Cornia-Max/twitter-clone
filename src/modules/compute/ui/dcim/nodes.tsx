import { useState } from 'react';
import { SECOND } from '@/kernel/clock';
import { datacenter, useNodes, useSites, useTelemetry } from '../../engine';
import { gpuLabel, isUp } from '../shared/labels';
import { Button, Cell, Empty, Input, LinkButton, Meter, NodeStatus, Panel, Select, Table } from './kit';
import { kw } from './logic';
import type { OwnedNode } from '@/contracts/compute';

function Row({
  node,
  go,
  hideSite
}: {
  node: OwnedNode;
  go: (to: string) => void;
  hideSite?: boolean;
}): React.JSX.Element {
  const t = useTelemetry(node.id, 5 * SECOND);
  const live = t?.gpus.filter((g) => !g.dead) ?? [];
  const mean = live.length ? live.reduce((sum, g) => sum + g.utilization, 0) / live.length : 0;
  const hottest = Math.max(0, ...live.map((g) => g.temperatureC));
  const up = isUp(node.status);
  const work = node.load.map((l) => l.label).join(', ');
  return (
    <tr className='hover:bg-white/3'>
      <Cell>
        <LinkButton onClick={() => go(`/machine/${node.id}`)}>{node.name}</LinkButton>
      </Cell>
      {!hideSite && <Cell>{datacenter.site(node.datacenterId)?.name}</Cell>}
      <Cell className='font-mono text-xs!'>
        R{node.rack} U{node.unit}
      </Cell>
      <Cell>
        <NodeStatus status={node.status} />
        {node.statusReason && !up && (
          <span className='ml-2 inline-block max-w-52 truncate align-bottom text-xs text-[#8e8f9a]'>
            {node.statusReason}
          </span>
        )}
      </Cell>
      <Cell>{gpuLabel(node)}</Cell>
      <Cell>
        <span className='flex min-w-28 items-center gap-2'>
          <Meter share={mean / 100} label='GPU utilization' warnAt={2} badAt={3} />
          <span className='w-9 text-right text-xs'>{up ? `${Math.round(mean)}%` : '-'}</span>
        </span>
      </Cell>
      <Cell right className={hottest >= 85 ? 'text-[#f2495c]!' : undefined}>
        {up ? `${Math.round(hottest)}°C` : '-'}
      </Cell>
      <Cell right>{kw(node.watts / 1000)}</Cell>
      <Cell className='max-w-48 truncate'>
        {node.rental?.contract ? 'Rented on Vast.ai' : work || (node.rental ? 'Listed on Vast.ai' : 'Idle')}
      </Cell>
    </tr>
  );
}

export const NodeTable = ({
  nodes,
  go,
  hideSite
}: {
  nodes: OwnedNode[];
  go: (to: string) => void;
  hideSite?: boolean;
}): React.JSX.Element => (
  <Table
    head={[
      'Name',
      ...(hideSite ? [] : ['Site']),
      'Place',
      'Status',
      'GPUs',
      'Utilization',
      'Hottest',
      'Rated',
      'Workload'
    ]}
    right={hideSite ? [5, 6] : [6, 7]}
  >
    {nodes.map((n) => (
      <Row key={n.id} node={n} go={go} hideSite={hideSite} />
    ))}
  </Table>
);

export function NodesPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const nodes = useNodes();
  const sites = useSites();
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const wanted = query.trim().toLowerCase();
  const shown = nodes
    .filter(
      (n) =>
        (!wanted || `${n.name} ${n.serial} ${gpuLabel(n)} ${n.ssh.host}`.toLowerCase().includes(wanted)) &&
        (!state || (state === 'up') === (n.status === 'running'))
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className='p-2 @3xl:p-3'>
      <Panel
        title={`Servers (${nodes.length})`}
        flush
        actions={
          <>
            <Input
              aria-label='Search servers'
              placeholder='Name, serial or IP'
              className='h-7! w-44!'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              aria-label='Status'
              className='h-7! w-32!'
              value={state}
              onChange={(e) => setState(e.target.value)}
            >
              <option value=''>Any status</option>
              <option value='up'>Online</option>
              <option value='trouble'>Not healthy</option>
            </Select>
          </>
        }
      >
        {shown.length ? (
          <NodeTable nodes={shown} go={go} />
        ) : (
          <Empty
            action={
              !nodes.length &&
              (sites.some((s) => s.status === 'active') ? (
                <Button onClick={() => go(`/site/${sites.find((s) => s.status === 'active')?.id}/hardware`)}>
                  Buy hardware
                </Button>
              ) : (
                <Button onClick={() => go('/sites/new')}>Find a location</Button>
              ))
            }
          >
            {nodes.length ? 'No server matches.' : 'No servers installed yet.'}
          </Empty>
        )}
      </Panel>
    </div>
  );
}
