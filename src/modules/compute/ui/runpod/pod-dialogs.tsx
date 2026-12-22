import { useState } from 'react';
import { toast } from '@/os/api';
import { cloud, compute, useMachine, useNetworkVolumes } from '../../engine';
import { diskRates, rate } from '../shared/labels';
import { formatEnv } from './catalogue';
import { Button, Checkbox, Field, Input, Modal, Note } from './kit';
import { podBody } from './pod-body';
import { audit } from './state';
import { TemplateFields } from './template-fields';
import type { ReactNode } from 'react';
import type { Machine } from '@/contracts/compute';
import type { PodBody } from './pod-body';
import type { PodDialog } from './pod-actions';

interface FormProps {
  pod: Machine;
  onClose: () => void;
}

function Stop({ pod, onClose }: FormProps): React.JSX.Element {
  const disk = diskRates(pod);
  const volume = !!pod.networkVolumeId || pod.diskGb > 0;
  return (
    <Modal
      open
      onClose={onClose}
      title='Stop Pod'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone='danger'
            onClick={() => {
              compute.stop(pod.id);
              audit('Pod', 'Stop Pod', pod.name);
              onClose();
            }}
          >
            Stop Pod
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-3 text-sm text-neutral-300'>
        <p>
          Are you sure you want to stop <strong className='text-neutral-100'>{pod.name}</strong>?
        </p>
        <p>
          {volume
            ? 'Data in /workspace is kept. Everything else, including installed packages, is on the container disk and will be lost.'
            : 'This Pod has no volume disk. Everything on it will be lost.'}
        </p>
        <Note tone='warning'>
          {pod.networkVolumeId
            ? 'Your network volume is still billed.'
            : `You will still be charged ${rate(disk.stopped)}/hr for the volume disk while the Pod is stopped.`}{' '}
          The GPU goes back into the pool: if it is rented by someone else, you may have to wait to start this
          Pod again.
        </Note>
      </div>
    </Modal>
  );
}

function Terminate({ pod, onClose, onDone }: FormProps & { onDone: () => void }): React.JSX.Element {
  const [sure, setSure] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title='Terminate Pod'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone='danger'
            disabled={!sure}
            onClick={() => {
              compute.terminate(pod.id);
              audit('Pod', 'Terminate Pod', pod.name);
              onClose();
              onDone();
            }}
          >
            Terminate Pod
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-3 text-sm text-neutral-300'>
        <p>
          Terminating <strong className='text-neutral-100'>{pod.name}</strong> deletes the Pod for good.
        </p>
        <Note tone='error'>
          {pod.networkVolumeId
            ? 'All data outside the network volume will be permanently deleted. The network volume is kept.'
            : `All data on this Pod, including ${pod.diskGb} GB in /workspace, will be permanently deleted. This cannot be undone.`}
        </Note>
        <Checkbox checked={sure} onChange={setSure}>
          I understand that this data cannot be recovered
        </Checkbox>
      </div>
    </Modal>
  );
}

function Rename({ pod, onClose }: FormProps): React.JSX.Element {
  const [name, setName] = useState(pod.name);
  const save = (): void => {
    if (!name.trim()) return;
    cloud.editPod(pod.id, { name: name.trim() });
    audit('Pod', 'Rename Pod', name.trim());
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Rename Pod'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' disabled={!name.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => (e.preventDefault(), save())}>
        <Field label='Pod name'>
          <Input
            name='rename'
            autoFocus
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function Edit({ pod, onClose }: FormProps): React.JSX.Element {
  const volume = useNetworkVolumes().find((v) => v.id === pod.networkVolumeId);
  const [body, setBody] = useState<PodBody>({
    image: pod.image,
    containerDiskGb: pod.containerDiskGb ?? 20,
    volumeGb: pod.diskGb,
    ports: (pod.ports ?? []).map((p) => `${p.port}/${p.protocol}`).join(','),
    env: formatEnv(pod.env),
    startCommand: pod.startCommand ?? ''
  });
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const ssh = /(^|,)\s*22\/tcp/.test(body.ports);
    const jupyter = /(^|,)\s*8888\/http/.test(body.ports);
    const parsed = podBody(body, { ssh, jupyter });
    if (!parsed.ok) return setError(parsed.message);
    const result = cloud.editPod(pod.id, {
      image: body.image,
      env: parsed.env,
      ports: parsed.ports,
      startCommand: body.startCommand || undefined,
      containerDiskGb: body.containerDiskGb,
      ...(volume ? {} : { diskGb: body.volumeGb })
    });
    if (!result.ok) return setError(result.message ?? 'The Pod could not be changed.');
    audit('Pod', 'Edit Pod', pod.name);
    toast(`${pod.name} was updated`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit Pod: ${pod.name}`}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        {pod.status !== 'stopped' && (
          <Note tone='warning'>
            Saving resets the container. Everything outside /workspace is deleted and running programs are
            ended.
          </Note>
        )}
        <TemplateFields value={body} onChange={setBody} volume={volume} volumeFloorGb={pod.diskGb} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function Failed({
  pod,
  message = '',
  onClose,
  go
}: FormProps & { message?: string; go: (to: string) => void }): React.JSX.Element {
  const money = /balance|credits/i.test(message);
  let advice: ReactNode = null;
  if (money) advice = 'Your volume is kept for now. Add credits, then start the Pod again.';
  else if (/not enough free GPUs/i.test(message))
    advice =
      'While this Pod was stopped its GPUs were rented by someone else. Try again later, or terminate it and deploy a new one. A network volume lets you start on any host in the region.';
  return (
    <Modal
      open
      onClose={onClose}
      title={`Could not start ${pod.name}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {money && (
            <Button tone='primary' onClick={() => (onClose(), go('/billing'))}>
              Add credits
            </Button>
          )}
        </>
      }
    >
      <div className='grid grid-cols-1 gap-3 text-sm text-neutral-300'>
        <Note tone='error'>{message}</Note>
        {advice && <p>{advice}</p>}
      </div>
    </Modal>
  );
}

export function PodDialogs({
  dialog,
  onClose,
  onTerminated,
  go
}: {
  dialog: PodDialog | null;
  onClose: () => void;
  onTerminated: () => void;
  go: (to: string) => void;
}): React.JSX.Element | null {
  const pod = useMachine(dialog?.podId);
  if (!dialog || !pod) return null;
  const props = { pod, onClose };
  switch (dialog.kind) {
    case 'stop':
      return <Stop {...props} />;
    case 'terminate':
      return <Terminate {...props} onDone={onTerminated} />;
    case 'rename':
      return <Rename {...props} />;
    case 'edit':
      return <Edit {...props} />;
    case 'start-failed':
      return <Failed {...props} message={dialog.message} go={go} />;
  }
}
