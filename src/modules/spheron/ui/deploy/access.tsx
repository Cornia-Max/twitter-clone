import { useState } from 'react';
import { KeyRound, Plus } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { perGpu } from '../../engine/filters';
import { useSshKeys } from '../hooks';
import { Field, Input, LinkButton, Note, Outline, Select } from '../kit/controls';
import { Box } from '../kit/panel';
import { rate } from '../labels';
import { SshKeyForm } from '../ssh-key-form';
import { Part, Pick } from './configure';
import { draft, inHours, looksPerGpu, maxCents, patch } from './draft';
import { StartupScript } from './script';
import type { VmOffer } from '../../engine/catalog';
import type { MaxPrice } from './draft';

export interface FieldError {
  field: string;
  text: string;
}
const errorAt = (error: FieldError | null, ...fields: string[]): string | null =>
  error && fields.includes(error.field) ? error.text : null;

function Key({ error }: { error: FieldError | null }): React.JSX.Element {
  const keys = useSshKeys();
  const keyId = draft.use((s) => s.keyId);
  const [adding, setAdding] = useState(false);
  const problem = errorAt(error, 'sshKeyId');
  return (
    <Part title='SSH Key' hint='How you sign in. The private half never leaves your device.'>
      {keys.length > 0 && !adding && (
        <div className='flex flex-col gap-2.5 @xl:flex-row'>
          <Select
            label='SSH key'
            placeholder='Select an SSH key'
            value={keys.some((k) => k.id === keyId) ? keyId : null}
            onChange={(id) => patch({ keyId: id })}
            options={keys.map((k) => ({ value: k.id, label: k.name, detail: k.publicKey.split(' ')[0] }))}
          />
          <Outline className='h-10' icon={<Plus size={14} />} onClick={() => setAdding(true)}>
            Add SSH Key
          </Outline>
        </div>
      )}
      {(adding || !keys.length) && (
        <Box className='p-4' mark='blue'>
          <p className='mb-4 flex items-center gap-2 text-[13px]'>
            <KeyRound aria-hidden size={14} className='text-(--accent-ink)' />
            {keys.length ? 'Add another key' : 'You have no SSH key yet. Add one to deploy.'}
          </p>
          <SshKeyForm
            onCancel={keys.length ? () => setAdding(false) : undefined}
            onSaved={(id) => {
              patch({ keyId: id });
              setAdding(false);
              toast('SSH key added');
            }}
          />
        </Box>
      )}
      {problem && (
        <p role='alert' className='text-xs text-(--bad)'>
          {problem}
        </p>
      )}
    </Part>
  );
}

function Timers({ offer, error }: { offer: VmOffer; error: FieldError | null }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { stopAfter, endAt, endInstead } = draft.use((s) => s);
  const { canStop } = offer.vm;
  return (
    <Part title='Timers' hint='Optional. You get an email 10 minutes before a timer acts.'>
      <div className='grid gap-4 @2xl:grid-cols-2'>
        <Field
          label={canStop ? 'Stop after a run time' : 'Terminate after a run time'}
          error={errorAt(error, 'stopAfterHours', 'terminateIfCannotStop')}
          hint='In hours, 0.5 to 720. They count from when the instance runs.'
        >
          {(props) => (
            <Input
              {...props}
              type='number'
              min={0.5}
              max={720}
              step={0.5}
              value={stopAfter}
              placeholder='Off'
              onChange={(event) => patch({ stopAfter: event.target.value })}
            />
          )}
        </Field>
        <Field
          label='Terminate at a time'
          error={errorAt(error, 'terminateAt')}
          hint={
            <>
              Your time.{' '}
              {[
                [6, '6 hours'],
                [24, '1 day'],
                [168, '1 week']
              ].map(([hours, label]) => (
                <LinkButton
                  key={label}
                  className='mr-2'
                  onClick={() => patch({ endAt: inHours(now, Number(hours)) })}
                >
                  In {label}
                </LinkButton>
              ))}
              {endAt && <LinkButton onClick={() => patch({ endAt: '' })}>Off</LinkButton>}
            </>
          }
        >
          {(props) => (
            <Input
              {...props}
              type='datetime-local'
              value={endAt}
              min={inHours(now, 0.25)}
              className='dark:[color-scheme:dark]'
              onChange={(event) => patch({ endAt: event.target.value })}
            />
          )}
        </Field>
      </div>
      {stopAfter && !canStop && (
        <label className='flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-(--soft)'>
          <input
            type='checkbox'
            checked={endInstead}
            className='mt-1 accent-(--accent)'
            onChange={(event) => patch({ endInstead: event.target.checked })}
          />
          This machine cannot be stopped. Terminate it instead: the instance and its disk are deleted,
          attached volumes are kept.
        </label>
      )}
    </Part>
  );
}

const LIMITS: { id: MaxPrice; label: string; factor?: number }[] = [
  { id: 'none', label: 'No limit' },
  { id: 'plus10', label: '+10%', factor: 1.1 },
  { id: 'plus25', label: '+25%', factor: 1.25 },
  { id: 'plus50', label: '+50%', factor: 1.5 },
  { id: 'custom', label: 'Custom' }
];
function MaxPriceChoice({ offer, error }: { offer: VmOffer; error: FieldError | null }): React.JSX.Element {
  const d = draft.use((s) => s);
  const cents = maxCents(d, offer);
  const perCard = d.max === 'custom' && typeof cents === 'number' && looksPerGpu(cents, offer);
  return (
    <Part
      title='Max price for this instance'
      hint={`Now ${rate(offer.hourlyCents)}/hr${offer.gpuCount > 1 ? `, ${rate(perGpu(offer))} per GPU` : ''}`}
    >
      <div
        role='radiogroup'
        aria-label='Max price'
        className='grid grid-cols-2 gap-2.5 @xl:grid-cols-3 @4xl:grid-cols-5'
      >
        {LIMITS.map(({ id, label, factor }) => (
          <Pick key={id} className='p-2.5' chosen={d.max === id} onPick={() => patch({ max: id })}>
            <span className='block text-[13px]'>{label}</span>
            <span className='block min-h-4 font-mono text-[11px] text-(--muted)'>
              {factor ? `${rate(Math.ceil(offer.hourlyCents * factor))}/hr` : ''}
            </span>
          </Pick>
        ))}
      </div>
      {d.max === 'custom' && (
        <Field label='Max price per hour, whole instance ($)' error={errorAt(error, 'maxHourlyRate')}>
          {(props) => (
            <Input
              {...props}
              value={d.maxCustom}
              inputMode='decimal'
              className='max-w-56 font-mono'
              placeholder={(offer.hourlyCents / 100).toFixed(2)}
              onChange={(event) => patch({ maxCustom: event.target.value })}
            />
          )}
        </Field>
      )}
      {perCard && (
        <Note tone='amber'>
          That looks like the price of one GPU. For the whole instance it is{' '}
          <LinkButton onClick={() => patch({ maxCustom: ((cents * offer.gpuCount) / 100).toFixed(2) })}>
            {rate(cents * offer.gpuCount)}/hr
          </LinkButton>
          .
        </Note>
      )}
      <p className='text-xs leading-5 text-(--muted)'>
        This spot price is live and has no ceiling. When it rises above your max, the instance is stopped and
        you get an email. A max price does not stop the provider from reclaiming the machine.
      </p>
    </Part>
  );
}

export function Access({ offer, error }: { offer: VmOffer; error: FieldError | null }): React.JSX.Element {
  const name = draft.use((s) => s.name);
  const spot = offer.tier === 'spot';
  return (
    <div className='grid gap-8'>
      <Key error={error} />
      <Part title='Instance name' hint='Optional'>
        <Input
          aria-label='Instance name'
          value={name}
          maxLength={60}
          placeholder={`${offer.vm.gpuType}-${offer.gpuCount}x`}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </Part>
      <Part title='Startup Script' hint='Supports bash scripts and cloud-init configuration in YAML format'>
        <StartupScript offer={offer} />
      </Part>
      <Timers offer={offer} error={error} />
      {offer.vm.liveSpotPrice && <MaxPriceChoice offer={offer} error={error} />}
      {spot && (
        <Note tone='amber'>
          <strong className='font-semibold text-(--ink)'>Spot terms.</strong> The provider can take this
          machine back at any time, with no warning. Billing stops then and the disk is gone. Save checkpoints
          somewhere else, for example on a volume or on Hugging Face.
        </Note>
      )}
    </div>
  );
}
