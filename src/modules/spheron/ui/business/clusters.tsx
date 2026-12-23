import { useState } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { usd } from '@/world/money';
import { byStart, giveNotice, monthly, nodesOf } from '../../engine/reserve';
import { useInstances, useSshKeys } from '../hooks';
import { Badge, Modal, Note, Outline, Primary } from '../kit/controls';
import { Caps, Panel } from '../kit/panel';
import { day, rate } from '../labels';
import type { ClusterReservation } from '../../engine/reserve';

/** In the Docusign app when it is installed, otherwise on its website. */
const openPaper = (path: string): void => openUrl(`https://app.docusign.com${path}`, { preferApp: true });

const STATUS = {
  contract: { label: 'Contract to sign', tone: 'amber' },
  deposit: { label: 'Deposit due', tone: 'amber' },
  held: { label: 'Reserved', tone: 'blue' },
  running: { label: 'Running', tone: 'green' },
  suspended: { label: 'Switched off', tone: 'red' },
  ended: { label: 'Ended', tone: 'grey' }
} as const;

function Cluster({ r, go }: { r: ClusterReservation; go: (to: string) => void }): React.JSX.Element {
  const keys = useSshKeys();
  const nodes = useInstances().filter(({ clusterId }) => clusterId === r.id);
  const [leaving, setLeaving] = useState(false);
  const status = STATUS[r.status];
  const locked = nodes.length > 0 && !nodes[0].authorizedKeys?.length;
  return (
    <Panel className='p-5'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <p className='font-mono text-[19px]'>
          {r.gpuCount.toLocaleString('en-US')}x {r.gpuName}
        </p>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <dl className='mt-4 grid grid-cols-2 gap-4 @2xl:grid-cols-4'>
        {[
          ['Nodes', `${nodesOf(r.gpuCount)} with 8 GPUs each`],
          ['Price', `${rate(r.hourlyCents)}/hr per GPU`],
          ['Per 30 days', usd(monthly(r))],
          ['From', day(r.startsAt)],
          ['Until', day(r.endsAt)],
          ['Deposit', r.depositCents ? `${usd(r.depositCents)}${r.depositPaid ? ', paid' : ''}` : 'None'],
          ['Notice', r.noticeDays ? `${r.noticeDays} days` : 'Fixed term']
        ].map(([label, value]) => (
          <div key={label} className='min-w-0'>
            <Caps>{label}</Caps>
            <dd className='mt-1 font-mono text-[13px] break-words'>{value}</dd>
          </div>
        ))}
      </dl>
      {['deposit', 'held'].includes(r.status) && !keys.length && (
        <Note tone='amber' className='mt-4'>
          Save an SSH key in Settings before {day(r.startsAt)}, so you can log in.
        </Note>
      )}
      <div className='mt-5 flex flex-wrap gap-2.5'>
        {r.status === 'contract' && (
          <Primary icon={null} onClick={() => openPaper(`/sign/${r.agreementId}`)}>
            Review and sign
          </Primary>
        )}
        {nodes.length > 0 && (
          <Primary icon={null} onClick={() => go(`/instances?cluster=${encodeURIComponent(r.id)}`)}>
            Open nodes <ArrowRight aria-hidden size={13} />
          </Primary>
        )}
        {(r.status === 'deposit' || r.status === 'held' || locked) && !keys.length && (
          <Outline className='h-9' onClick={() => go('/settings/ssh-keys')}>
            Add SSH key
          </Outline>
        )}
        {nodes.length > 0 && keys.length > 0 && (
          <Outline
            className='h-9'
            onClick={() => {
              service('cloud').shareKeys(r.id);
              toast('Your SSH keys are on all nodes');
            }}
          >
            <KeyRound aria-hidden size={13} /> Copy SSH keys to all nodes
          </Outline>
        )}
        {r.status !== 'contract' && (
          <Outline className='h-9' onClick={() => openPaper(`/agreements/${r.agreementId}`)}>
            Contract
          </Outline>
        )}
        {['held', 'running'].includes(r.status) && r.noticeDays > 0 && (
          <Outline className='h-9' onClick={() => setLeaving(true)}>
            Give notice
          </Outline>
        )}
      </div>
      {leaving && (
        <Modal
          open
          onClose={() => setLeaving(false)}
          title='Give notice'
          hint={`The cluster ends ${r.noticeDays} days from today. Everything on its disks is deleted then.`}
          footer={
            <>
              <Outline className='h-9' onClick={() => setLeaving(false)}>
                Keep it
              </Outline>
              <Primary
                icon={null}
                onClick={() => {
                  giveNotice(r.id);
                  setLeaving(false);
                }}
              >
                Give notice
              </Primary>
            </>
          }
        >
          <p className='text-[13px] text-(--soft)'>
            {r.gpuCount.toLocaleString('en-US')}x {r.gpuName}, {rate(r.hourlyCents)}/hr per GPU
          </p>
        </Modal>
      )}
    </Panel>
  );
}

export const Clusters = ({
  items,
  go
}: {
  items: Record<string, ClusterReservation>;
  go: (to: string) => void;
}): React.JSX.Element => (
  <>
    {byStart(items).map((r) => (
      <Cluster key={r.id} r={r} go={go} />
    ))}
  </>
);
