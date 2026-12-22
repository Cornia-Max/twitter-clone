import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { useDoc, useKernel, useNotebook } from '../context';
import { inStock } from '../../engine/limits';
import { ACCELERATORS, hasHighRam, rateOf } from '../../engine/plans';
import { runtimeTypeOf, unitsLeft, withRuntimeType } from '../../engine/runtimes';
import { colab } from '../../engine/store';
import { Icon } from '../icons';
import { FIELD, Pill, Switch } from '../parts';
import { Frame } from './frame';
import type { AcceleratorId } from '../../engine/plans';

export function RuntimeTypeDialog(): React.JSX.Element {
  const { doc, view, kernel, navigate } = useNotebook();
  const saved = useDoc((s) => runtimeTypeOf(s.metadata));
  const runtime = useKernel((s) => s.runtime);
  const tier = colab.use((s) => s.ledger.tier);
  const now = useNow(60_000);
  const [chosen, setChosen] = useState<AcceleratorId>(saved.accelerator);
  const [highRam, setHighRam] = useState(saved.highRam);
  const [confirming, setConfirming] = useState(false);
  const units = unitsLeft(now);
  const paying = units > 0;
  const changed = chosen !== saved.accelerator || highRam !== saved.highRam;
  const close = (): void => view.set({ dialog: null });

  const save = (): void => {
    if (changed && runtime && !confirming) return setConfirming(true);
    const wasOn = Boolean(runtime);
    if (changed) {
      if (wasOn) kernel.disconnect();
      doc.setMetadata(
        withRuntimeType(doc.get().metadata, { accelerator: chosen, highRam: highRam && hasHighRam(chosen) })
      );
    }
    close();
    if (changed && wasOn && !runtime?.custom) void kernel.connect();
  };

  if (confirming)
    return (
      <Frame
        title='Disconnect and delete runtime'
        onClose={close}
        buttons={
          <>
            <Pill tone='text' onClick={() => setConfirming(false)}>
              Cancel
            </Pill>
            <Pill onClick={save}>OK</Pill>
          </>
        }
      >
        <p className='text-sm leading-5 text-(--c-quiet)'>
          Changing the runtime type deletes the runtime you are connected to. All variables and files on it
          are lost.
        </p>
      </Frame>
    );

  return (
    <Frame
      title='Change runtime type'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill onClick={save}>Save</Pill>
        </>
      }
    >
      <label className='block text-sm' htmlFor='colab-kernel'>
        Runtime type
      </label>
      <select id='colab-kernel' className={cn(FIELD, 'mt-2 w-60')} defaultValue='python3'>
        <option value='python3'>Python 3</option>
      </select>
      <fieldset className='mt-6'>
        <legend className='text-sm'>Hardware accelerator</legend>
        <div className='mt-2 flex flex-wrap gap-x-5 gap-y-1'>
          {ACCELERATORS.map((item) => {
            const locked = item.paid && !paying;
            const out = !locked && item.id !== 'cpu' && !inStock(item.id, now, paying);
            return (
              <label
                key={item.id}
                title={
                  locked
                    ? 'Needs compute units'
                    : out
                      ? 'None free right now'
                      : `${item.units} compute units per hour`
                }
                className={cn('flex h-10 items-center gap-2 text-sm', locked && 'opacity-40')}
              >
                <input
                  type='radio'
                  name='colab-accelerator'
                  checked={chosen === item.id}
                  disabled={locked}
                  onChange={() => setChosen(item.id)}
                  className='size-5 accent-(--c-primary)'
                />
                {item.label}
                {out && <span className='text-xs text-(--c-quiet)'>(busy)</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
      {hasHighRam(chosen) && (
        <div className='mt-3 flex items-center gap-3 text-sm'>
          <Switch
            label='High RAM'
            checked={highRam && paying}
            onChange={(on) => (paying ? setHighRam(on) : navigate('/signup'))}
          />
          High RAM
          {!paying && <span className='text-xs text-(--c-quiet)'>Needs compute units</span>}
        </div>
      )}
      {paying ? (
        <p className='mt-4 text-sm text-(--c-quiet)'>
          {rateOf(chosen, highRam && hasHighRam(chosen))} compute units per hour. You have {units.toFixed(1)}{' '}
          left.
        </p>
      ) : null}
      {tier !== 'pro+' && (
        <p className='mt-5 flex items-center gap-3 rounded-lg bg-(--c-tonal) px-4 py-3 text-sm text-(--c-on-tonal)'>
          <Icon name='info' size={20} className='shrink-0' />
          <span>
            Want access to premium GPUs?{' '}
            <button type='button' className='underline' onClick={() => navigate('/signup')}>
              {tier === 'pro' ? 'Upgrade to Colab Pro+' : 'Buy more compute units'}
            </button>
          </span>
        </p>
      )}
    </Frame>
  );
}
