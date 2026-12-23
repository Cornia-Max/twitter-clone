import { useState } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { useCompany } from '@/world/company';
import { SERVICE } from '../../engine/account';
import { knownWish, requestReservation } from '../../engine/reserve';
import { Field, Input, inputClass, Modal, Note, Outline, Primary, Select } from '../kit/controls';
import { rate } from '../labels';

const day = (at: number): string => {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
};
const TERMS = [1, 3, 6, 12, 24];

/** Everything the staff needs to make an offer. What is known already is filled in. */
export function OrderForm({ onClose }: { onClose: () => void }): React.JSX.Element {
  const company = useCompany();
  const prices = service('cloud').listPrices(SERVICE);
  const skus = service('compute').skus();
  const options = prices
    .map(({ skuId, hourlyCents }) => ({
      value: skuId,
      label: skus.find(({ id }) => id === skuId)?.name ?? skuId,
      detail: `${rate(hourlyCents)}/hr`,
      hourlyCents
    }))
    .sort((a, b) => b.hourlyCents - a.hourlyCents);
  const [known] = useState(knownWish);
  const [skuId, setSku] = useState(
    () =>
      (
        options.find(({ value }) => value === known.skuId) ??
        options.find(({ value }) => value === 'h100-sxm') ??
        options[0]
      )?.value ?? 'h100-sxm'
  );
  const [count, setCount] = useState(String(known.gpuCount ?? 1024));
  const [months, setMonths] = useState(known.months ?? 12);
  const [start, setStart] = useState(() => day(known.startsAt ?? clock.now() + 14 * DAY));
  const [use, setUse] = useState(known.use || company?.description || '');
  const [error, setError] = useState<string | null>(null);
  const send = (): void => {
    const gpuCount = Math.round(Number(count));
    const startsAt = Date.parse(`${start}T09:00:00`);
    if (!(gpuCount >= 64 && gpuCount <= 16_384)) return setError('Between 64 and 16,384 GPUs.');
    if (!(startsAt > clock.now())) return setError('Choose a start date in the future.');
    if (use.trim().length < 10) return setError('Tell us in a sentence what you will run.');
    requestReservation({ skuId, gpuCount, months, startsAt, use });
    toast('Request sent');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Request a cluster'
      hint={company ? `For ${company.legalName || company.name}` : 'For yourself, you have no company yet'}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary icon={null} onClick={send}>
            Send request
          </Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field label='GPU'>
          {({ id }) => <Select id={id} label='GPU' value={skuId} onChange={setSku} options={options} />}
        </Field>
        <div className='grid grid-cols-2 gap-4'>
          <Field label='How many'>
            {(props) => (
              <Input
                {...props}
                inputMode='numeric'
                value={count}
                onChange={(event) => setCount(event.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <Field label='Months'>
            {({ id }) => (
              <Select
                id={id}
                label='Months'
                value={months}
                onChange={setMonths}
                options={[...new Set([...TERMS, months])]
                  .sort((a, b) => a - b)
                  .map((value) => ({ value, label: String(value) }))}
              />
            )}
          </Field>
        </div>
        <Field label='Start date'>
          {(props) => (
            <Input
              {...props}
              type='date'
              min={day(clock.now() + DAY)}
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          )}
        </Field>
        <Field label='What will you run?'>
          {(props) => (
            <textarea
              {...props}
              rows={3}
              value={use}
              onChange={(event) => setUse(event.target.value)}
              className={`${inputClass} h-auto py-2`}
            />
          )}
        </Field>
        {error && <Note tone='red'>{error}</Note>}
      </div>
    </Modal>
  );
}
