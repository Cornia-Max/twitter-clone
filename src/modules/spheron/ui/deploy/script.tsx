import { useState } from 'react';
import { FileCode2, Upload, X } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { count } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { startupProblem } from '../../engine/deploy';
import { startupLimit } from '../../engine/startup';
import { inputClass, Modal, Outline, Primary, Tabs } from '../kit/controls';
import { draft, patch } from './draft';
import { EXAMPLES } from './examples';
import type { VmOffer } from '../../engine/catalog';

function Examples({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const [id, setId] = useState<(typeof EXAMPLES)[number]['id']>('basic');
  const example = EXAMPLES.find((e) => e.id === id) ?? EXAMPLES[0];
  return (
    <Modal
      wide
      open={open}
      onClose={onClose}
      title='Startup Script Examples'
      hint={example.hint}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Close
          </Outline>
          <Primary
            onClick={() => {
              patch({ script: example.code, scriptName: '' });
              onClose();
            }}
          >
            Use this script
          </Primary>
        </>
      }
    >
      <Tabs label='Examples' value={id} onChange={setId} tabs={EXAMPLES} />
      <pre className='mt-4 max-h-80 overflow-auto border border-(--hair) bg-(--inner) p-3 font-mono text-[11.5px] leading-[18px]'>
        {example.code}
      </pre>
    </Modal>
  );
}

/** Runs as root on the first boot. */
export function StartupScript({ offer }: { offer: VmOffer }): React.JSX.Element {
  const { script, scriptName } = draft.use((s) => s);
  const [examples, setExamples] = useState(false);
  if (!offer.vm.startupScripts)
    return (
      <p className='text-xs leading-5 text-(--muted)'>
        {offer.vm.operatorName} does not run startup scripts on this machine.
      </p>
    );
  const upload = async (): Promise<void> => {
    const file = await pickFile({ accept: '.sh,.yaml,.yml,.txt', title: 'Upload Script' });
    if (!file) return;
    const text = await vfs.readText(file.volume, file.path).catch(() => null);
    if (text === null) return toast(`${file.name} could not be read`);
    patch({ script: text, scriptName: file.name });
  };
  const problem = startupProblem(script, offer);
  return (
    <div className='grid gap-3'>
      <div className='flex flex-wrap gap-2'>
        <Outline icon={<Upload size={13} />} onClick={() => void upload()}>
          Upload Script
        </Outline>
        <Outline icon={<FileCode2 size={13} />} onClick={() => setExamples(true)}>
          Examples
        </Outline>
        {script && (
          <Outline icon={<X size={13} />} onClick={() => patch({ script: '', scriptName: '' })}>
            Clear
          </Outline>
        )}
      </div>
      <textarea
        aria-label='Startup script'
        aria-invalid={problem ? true : undefined}
        rows={script ? 10 : 4}
        value={script}
        spellCheck={false}
        autoCapitalize='off'
        placeholder={'#!/bin/bash\npip install -r requirements.txt'}
        className={`${inputClass} h-auto resize-y py-2.5 font-mono text-xs leading-5`}
        onChange={(event) => patch({ script: event.target.value, scriptName: '' })}
      />
      <p className='flex flex-wrap justify-between gap-x-4 text-[11px] leading-4 text-(--muted)'>
        {problem ? (
          <span role='alert' className='text-(--bad)'>
            {problem}
          </span>
        ) : (
          <span>
            {scriptName ? `${scriptName}. ` : ''}Runs once as root on the first boot. Output:
            /var/log/cloud-init-output.log
          </span>
        )}
        <span className='font-mono'>
          {count(script.length)} / {count(startupLimit(offer.vm.operator))}
        </span>
      </p>
      <Examples open={examples} onClose={() => setExamples(false)} />
    </div>
  );
}
