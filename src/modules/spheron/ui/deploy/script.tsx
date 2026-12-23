import { useState } from 'react';
import { FileCode2, Upload, X } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { openUrl, toast } from '@/os/api';
import { count } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { startupProblem } from '../../engine/deploy';
import { keepToken, tokenIn, withToken } from '../../engine/hf-token';
import { STARTUP_LIMIT } from '../../engine/startup';
import { Field, Input, inputClass, Modal, Outline, Primary, Tabs } from '../kit/controls';
import { useMarket } from '../hooks';
import { rate } from '../labels';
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
              // The token stays when another script takes its place.
              patch({ script: keepToken(example.code, draft.get().script), scriptName: '' });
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

/** Typing a token into a script on a phone is no fun, so this line writes it in. */
function TokenLine({ script }: { script: string }): React.JSX.Element {
  const token = tokenIn(script);
  const odd = token && !/^hf_[A-Za-z0-9]{20,}$/.test(token);
  return (
    <Field
      label='Hugging Face token (optional)'
      error={odd ? 'A Hugging Face token starts with hf_ and has no spaces.' : null}
      hint={
        <>
          Goes into the script and is then set as HF_TOKEN for every login, so training runs can push their
          weights.{' '}
          <button
            type='button'
            className='cursor-pointer text-(--ink) underline underline-offset-2'
            onClick={() => openUrl('https://huggingface.co/settings/tokens/new?tokenType=write')}
          >
            Create a token
          </button>
        </>
      }
    >
      {(props) => (
        <Input
          {...props}
          type='password'
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
          placeholder='hf_...'
          value={token}
          className='font-mono'
          onChange={(event) =>
            patch({ script: withToken(script, event.target.value.replace(/\s+/g, '')), scriptName: '' })
          }
        />
      )}
    </Field>
  );
}

/** Not every provider hands a script to its machines. Those that do are named with what they cost. */
function NoScripts({ offer }: { offer: VmOffer }): React.JSX.Element {
  const cheapest = new Map<string, number>();
  for (const { available, vm, gpuCount, hourlyCents } of useMarket().offers)
    if (available > 0 && vm.startupScripts && vm.gpuType === offer.vm.gpuType && gpuCount === offer.gpuCount)
      cheapest.set(vm.operatorName, Math.min(hourlyCents, cheapest.get(vm.operatorName) ?? Infinity));
  const others = [...cheapest].sort(([, a], [, b]) => a - b).slice(0, 3);
  return (
    <p className='text-xs leading-5 text-(--muted)'>
      {offer.vm.operatorName} does not run startup scripts on this machine.{' '}
      {others.length > 0 &&
        `You can run yours over SSH, or go back to Configure and choose ${others
          .map(([name, cents]) => `${name} (from ${rate(cents)}/hr)`)
          .join(' or ')}.`}
    </p>
  );
}

/** Longer texts make a text field crawl on a phone. They are shown, not edited. */
const EDITABLE = 60_000;

function LongScript({ script }: { script: string }): React.JSX.Element {
  let lines = 1;
  for (let at = script.indexOf('\n'); at >= 0; at = script.indexOf('\n', at + 1)) lines++;
  return (
    <div className='min-w-0 border border-(--hair) bg-(--inner)'>
      <pre className='max-h-56 overflow-auto p-3 font-mono text-[11px] leading-4'>
        {script.slice(0, 3000).replace(/\n[^\n]*$/, '')}
      </pre>
      <p className='border-t border-(--hair) px-3 py-2 text-[11px] leading-4 text-(--muted)'>
        {count(lines)} lines, {count(Math.round(script.length / 1000))} kB. Runs unchanged.
      </p>
    </div>
  );
}

/** Runs as root on the first boot. */
export function StartupScript({ offer }: { offer: VmOffer }): React.JSX.Element {
  const { script, scriptName } = draft.use((s) => s);
  const [examples, setExamples] = useState(false);
  if (!offer.vm.startupScripts) return <NoScripts offer={offer} />;
  const upload = async (): Promise<void> => {
    const file = await pickFile({ accept: '.sh,.yaml,.yml,.txt', title: 'Upload Script' });
    if (!file) return;
    const text = await vfs.readText(file.volume, file.path).catch(() => null);
    if (text === null) return toast(`${file.name} could not be read`);
    patch({ script: keepToken(text, draft.get().script), scriptName: file.name });
  };
  const problem = startupProblem(script, offer);
  return (
    <div className='grid min-w-0 grid-cols-1 gap-3'>
      <div className='flex flex-wrap gap-2'>
        <Outline icon={<Upload size={13} />} onClick={() => void upload()}>
          Upload Script
        </Outline>
        <Outline icon={<FileCode2 size={13} />} onClick={() => setExamples(true)}>
          Examples
        </Outline>
        {script && script !== keepToken('', script) && (
          <Outline
            icon={<X size={13} />}
            onClick={() => patch({ script: keepToken('', script), scriptName: '' })}
          >
            Clear
          </Outline>
        )}
      </div>
      {script.length > EDITABLE ? (
        <LongScript script={script} />
      ) : (
        <textarea
          aria-label='Startup script'
          aria-invalid={problem ? true : undefined}
          rows={script ? 10 : 4}
          value={script}
          spellCheck={false}
          autoCapitalize='off'
          placeholder={'#!/bin/bash\npip install -r requirements.txt'}
          className={`${inputClass} h-auto resize-y py-2.5 font-mono text-xs leading-5`}
          onChange={(event) => {
            const next = event.target.value;
            // Only a pasted script leaves the token out by accident. Who edits the line itself means it.
            const pasted = (event.nativeEvent as InputEvent).inputType === 'insertFromPaste';
            patch({ script: pasted ? keepToken(next, script) : next, scriptName: '' });
          }}
        />
      )}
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
          {count(script.length)} / {count(STARTUP_LIMIT)}
        </span>
      </p>
      <TokenLine script={script} />
      <Examples open={examples} onClose={() => setExamples(false)} />
    </div>
  );
}
