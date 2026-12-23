import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { clock, DAY } from '@/kernel/clock';
import { carryOutAll } from '../../engine/inside/change';
import { giveOrder } from '../../engine/inside/orders';
import { LICENSES, plannedOpening } from '../../engine/inside/open';
import { FIELD, Main, Outline, Switch } from '../chat/kit';
import { Labelled, Modal, useLab } from './kit';
import type { LabModel, OpenLicense } from '@/contracts/race';
import type { OpenChange } from '../../engine/inside/open';

const dayOf = (at: number): string => new Date(at).toLocaleDateString('en-CA');

/** Giving the weights of a model away: on what terms, when, and what it means. */
export function OpenWeights({ model, onClose }: { model: LabModel; onClose: () => void }): React.JSX.Element {
  const { lab } = useLab();
  // What was planned already is changed here.
  const [plan] = useState(() => plannedOpening(model.id));
  const [license, setLicense] = useState<OpenLicense>(plan?.change.license ?? 'apache-2.0');
  const [gated, setGated] = useState(plan?.change.gated ?? false);
  const [text, setText] = useState(plan?.change.text ?? '');
  const [day, setDay] = useState(plan ? dayOf(plan.at) : '');
  const change = (): OpenChange => ({
    kind: 'open_weights',
    modelId: model.id,
    license,
    gated,
    text: text.trim(),
    // Out in the morning, like every release.
    ...(day && { at: Date.parse(`${day}T09:00:00`) })
  });
  const later = day && day > dayOf(clock.now());
  return (
    <Modal title={`Open the weights of ${model.name}`} onClose={onClose}>
      <p className='leading-6 text-(--soft)'>
        Anybody can then download it from Hugging Face, change it and run it. Once they are out this cannot be
        undone: you can delete your page, but nobody can call the copies back. A later day can be called off
        until it comes.
      </p>
      <div role='radiogroup' aria-label='Licence' className='mt-4 grid gap-1.5'>
        {(Object.keys(LICENSES) as OpenLicense[]).map((id) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={license === id}
            onClick={() => setLicense(id)}
            className={cn(
              'min-h-11 cursor-pointer rounded-lg border px-3 py-2 text-left',
              license === id ? 'border-(--ink) bg-(--select)' : 'border-(--line) hover:bg-(--hover)'
            )}
          >
            <span className='block font-medium'>{LICENSES[id].name}</span>
            <span className='block text-[13px] leading-5 text-(--soft)'>{LICENSES[id].means}</span>
          </button>
        ))}
      </div>
      <Labelled className='mt-4' label={license === 'own' ? 'Your conditions' : 'What to say with it'}>
        <textarea
          rows={3}
          maxLength={600}
          value={text}
          placeholder={
            license === 'own'
              ? 'Free for companies with fewer than a million users, no military use'
              : 'Why you do it, in a sentence or two. Can stay empty.'
          }
          onChange={(event) => setText(event.target.value)}
          className={cn(FIELD, 'text-[16px]!')}
        />
      </Labelled>
      <div className='mt-4 flex items-center justify-between gap-4'>
        <span>
          <span className='font-medium'>Ask for name and address first</span>
          <span className='block text-[13px] text-(--soft)'>Hugging Face calls it gated.</span>
        </span>
        <Switch on={gated} onChange={setGated} label='Ask for name and address first' />
      </div>
      <Labelled className='mt-4' label='When' hint={later ? undefined : 'Empty: right now.'}>
        <input
          type='date'
          value={day}
          min={dayOf(clock.now() + DAY)}
          onChange={(event) => setDay(event.target.value)}
          className={cn(FIELD, 'h-11')}
        />
      </Labelled>
      <div className='mt-5 flex flex-wrap justify-end gap-2'>
        <Outline
          disabled={license === 'own' && !text.trim()}
          onClick={() => {
            void giveOrder(lab.id, '', [change()]);
            toast('The people responsible are thinking about it');
            onClose();
          }}
        >
          Hear them first
        </Outline>
        <Main
          disabled={license === 'own' && !text.trim()}
          onClick={() => {
            carryOutAll(lab.id, [change()]);
            toast(later ? 'It is planned' : 'The weights are on their way to Hugging Face');
            onClose();
          }}
        >
          {later ? 'Plan it' : 'Open the weights'}
        </Main>
      </div>
    </Modal>
  );
}
