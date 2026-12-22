import { useState } from 'react';
import { toast } from '@/os/api';
import { subscribe } from '../../engine/alerts';
import { me } from '../../engine/account';
import { Field, Modal, Outline, Primary, Select } from '../kit/controls';
import type { SoldOutGpu } from '@/contracts/compute';

/** Confirms what to wait for. The alert reports once, by mail and on the phone. */
export function NotifyDialog({
  gpu,
  onClose
}: {
  gpu: SoldOutGpu | null;
  onClose: () => void;
}): React.JSX.Element {
  const [gpuCount, setGpuCount] = useState(0);
  const [type, setType] = useState<'any' | 'spot' | 'dedicated'>('any');
  return (
    <Modal
      open={!!gpu}
      onClose={onClose}
      title='Notify me'
      hint={`We email ${me()?.email ?? 'you'} once when ${gpu?.gpuName ?? 'this GPU'} is back in stock.`}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary
            onClick={() => {
              if (!gpu) return;
              subscribe({
                gpuType: gpu.gpuType,
                gpuName: gpu.gpuName,
                gpuCount: gpuCount || undefined,
                spot: type === 'any' ? undefined : type === 'spot'
              });
              toast(`You will hear from us when ${gpu.gpuName} is back`);
              onClose();
            }}
          >
            Notify me
          </Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field label='GPU count'>
          {({ id }) => (
            <Select
              id={id}
              label='GPU count'
              value={gpuCount}
              onChange={setGpuCount}
              options={[
                { value: 0, label: 'Any' },
                ...(gpu?.gpuCounts ?? []).map((n) => ({ value: n, label: `${n}x` }))
              ]}
            />
          )}
        </Field>
        <Field label='Instance type'>
          {({ id }) => (
            <Select
              id={id}
              label='Instance type'
              value={type}
              onChange={setType}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'spot', label: 'Spot' },
                { value: 'dedicated', label: 'Dedicated' }
              ]}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
