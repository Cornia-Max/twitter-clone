import { useState } from 'react';
import { Box } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { useProjects } from '../../../engine';
import { Button, Dropdown, Select } from '../kit/controls';
import { DeploymentRow } from '../kit/deployment-row';
import { Dot, statusOf } from '../kit/status';
import { Card, Empty } from '../kit/surface';
import { useNav } from '../nav';
import type { StatusName } from '../kit/status';
import type { HostingProject } from '@/contracts/web';

const STATUSES: StatusName[] = ['Ready', 'Error', 'Building', 'Queued', 'Canceled'];

/** Every deployment of one project or of all, with the filters of the dashboard. */
export function DeploymentList({ project }: { project?: HostingProject }): React.JSX.Element {
  const { go } = useNav();
  const all = useProjects();
  const now = useNow(60_000);
  const [environment, setEnvironment] = useState<'all' | 'production' | 'preview'>('all');
  const [days, setDays] = useState<'0' | '1' | '7' | '30'>('0');
  const [statuses, setStatuses] = useState<StatusName[]>(STATUSES);
  const rows = (project ? [project] : all)
    .flatMap((p) => p.deployments.map((deployment) => ({ project: p, deployment })))
    .sort((a, b) => b.deployment.createdAt - a.deployment.createdAt);
  const found = rows.filter(
    ({ deployment }) =>
      (environment === 'all' || (deployment.target ?? 'production') === environment) &&
      (days === '0' || now - deployment.createdAt < Number(days) * DAY) &&
      statuses.includes(statusOf(deployment))
  );
  if (!rows.length)
    return (
      <Empty
        icon={<Box size={24} />}
        title='No deployments yet'
        action={!project && <Button onClick={() => go('/new')}>Create a Project</Button>}
      >
        A deployment appears here as soon as you push, upload or run “vercel” in a terminal.
      </Empty>
    );
  return (
    <>
      <div className='mb-4 flex flex-wrap gap-2'>
        <Select
          label='Date range'
          value={days}
          onChange={setDays}
          options={[
            { value: '0', label: 'All Time' },
            { value: '1', label: 'Last 24 Hours' },
            { value: '7', label: 'Last 7 Days' },
            { value: '30', label: 'Last 30 Days' }
          ]}
          className='flex-1 @2xl:flex-none @2xl:min-w-44'
        />
        <Select
          label='Environment'
          value={environment}
          onChange={setEnvironment}
          options={[
            { value: 'all', label: 'All Environments' },
            { value: 'production', label: 'Production' },
            { value: 'preview', label: 'Preview' }
          ]}
          className='flex-1 @2xl:flex-none @2xl:min-w-44'
        />
        <Dropdown
          label='Status'
          items={STATUSES.map((status) => ({
            label: (
              <span className='flex items-center gap-2'>
                <Dot status={status} /> {status}
              </span>
            ),
            checked: statuses.includes(status),
            onSelect: () =>
              setStatuses((now) =>
                now.includes(status) ? now.filter((s) => s !== status) : [...now, status]
              )
          }))}
          trigger={
            <Button look='secondary' className='font-normal!'>
              <span className='flex -space-x-1'>
                {statuses.map((status) => (
                  <Dot key={status} status={status} />
                ))}
              </span>
              Status <span className='text-(--muted)'>{statuses.length}/5</span>
            </Button>
          }
        />
      </div>
      {found.length ? (
        <Card className='overflow-hidden'>
          <ul>
            {found.slice(0, 60).map((row) => (
              <DeploymentRow key={row.deployment.id} {...row} named={!project} />
            ))}
          </ul>
        </Card>
      ) : (
        <Empty icon={<Box size={24} />} title='No Results'>
          No deployment matches these filters.
        </Empty>
      )}
    </>
  );
}
