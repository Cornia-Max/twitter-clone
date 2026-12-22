import { useState } from 'react';
import { BadgeCheck, Container, LayoutGrid, Pencil, Search } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { useSshKeys } from '../../../engine';
import { Button, Checkbox, Input, Note } from '../kit';
import { TemplateFields, TemplatePicker } from '../template-fields';
import { Section } from './section';
import type { CloudTemplate } from '@/contracts/compute';
import type { Draft } from './draft';

const TemplateIcon = ({ template }: { template: CloudTemplate }): React.JSX.Element => (
  <span className='grid size-9 shrink-0 place-items-center text-neutral-400'>
    {/torch/i.test(template.name) ? <BrandLogo brand='pytorch' size={30} /> : <Container size={26} />}
  </span>
);

export function Workload({
  draft,
  set,
  choose,
  templates,
  go,
  open,
  onToggle
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  choose: (template: CloudTemplate) => void;
  templates: CloudTemplate[];
  go: (to: string) => void;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const keys = useSshKeys();
  const [query, setQuery] = useState('');
  const [exploring, setExploring] = useState(false);
  const [custom, setCustom] = useState(false);
  const { template, body } = draft;
  const wanted = query.trim().toLowerCase();
  const hits = wanted
    ? templates.filter((t) => `${t.name} ${t.image}`.toLowerCase().includes(wanted)).slice(0, 6)
    : [];
  const jupyter = /(^|,)\s*8888\/http/.test(body.ports);
  const pick = (next: CloudTemplate): void => {
    choose(next);
    setQuery('');
    setExploring(false);
  };
  return (
    <Section title='Workload' chip={template.name} open={open} onToggle={onToggle}>
      <div className='flex flex-wrap gap-[7px]'>
        <span className='relative min-w-0 flex-1 basis-60'>
          <Search
            size={14}
            className='absolute top-1/2 left-2.5 -translate-y-1/2 text-neutral-400'
            aria-hidden
          />
          <Input
            aria-label='Search templates'
            placeholder='Search templates'
            className='pl-8!'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <Button tone='outline' className='w-full @lg:w-auto' onClick={() => setExploring(true)}>
          <LayoutGrid size={14} /> Explore all
        </Button>
      </div>
      {wanted &&
        (hits.length ? (
          <ul className='divide-y divide-(--rp-line) rounded-[3.5px] border border-(--rp-line)'>
            {hits.map((t) => (
              <li key={t.id}>
                <button
                  type='button'
                  onClick={() => pick(t)}
                  className='flex w-full items-center gap-3 px-3 py-2 text-left outline-none hover:bg-(--rp-hover) focus-visible:bg-(--rp-hover)'
                >
                  <TemplateIcon template={t} />
                  <span className='min-w-0'>
                    <span className='block truncate text-sm text-neutral-50'>{t.name}</span>
                    <span className='block truncate text-xs text-neutral-400'>{t.image}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-xs text-neutral-400'>No template matches your search.</p>
        ))}
      <div className='flex flex-wrap items-center gap-3.5 rounded-[3.5px] border border-(--rp-line) p-3.5'>
        <TemplateIcon template={template} />
        <div className='min-w-0 flex-1 basis-44'>
          <p className='flex items-center gap-1.5 text-sm text-neutral-50'>
            <span className='truncate'>{template.name}</span>
            {template.official && (
              <BadgeCheck size={14} className='shrink-0 text-violet-300' aria-label='Official template' />
            )}
          </p>
          <p className='truncate text-xs text-neutral-400' title={body.image}>
            {body.image}
          </p>
        </div>
        <Button
          tone='outline'
          aria-expanded={custom}
          className='w-full @lg:w-auto'
          onClick={() => setCustom(!custom)}
        >
          <Pencil size={13} /> {custom ? 'Done' : 'Set overrides'}
        </Button>
      </div>
      {custom && (
        <div className='grid grid-cols-1 gap-4 rounded-[3.5px] border border-(--rp-line) p-3.5'>
          <TemplateFields value={body} onChange={(next) => set({ body: next })} disks={false} />
          <Checkbox checked={draft.ssh} onChange={(ssh) => set({ ssh })}>
            SSH Terminal Access
          </Checkbox>
          <Checkbox checked={draft.jupyter && jupyter} onChange={(on) => set({ jupyter: on })}>
            Start Jupyter Notebook{!jupyter && ' (this template does not expose port 8888)'}
          </Checkbox>
        </div>
      )}
      <label className='block'>
        <span className='mb-1.5 flex justify-between text-sm text-neutral-50'>
          Pod name <span className='text-xs text-neutral-400'>Required</span>
        </span>
        <Input
          name='pod-name'
          value={draft.name}
          maxLength={60}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      {draft.ssh && keys.length === 0 && (
        <Note
          action={
            <Button small onClick={() => go('/settings#ssh')}>
              Add a key
            </Button>
          }
        >
          You have no SSH public key saved. You can deploy without one and use the web terminal; a key added
          later only reaches new Pods.
        </Note>
      )}
      <TemplatePicker
        open={exploring}
        templates={templates}
        current={template.id}
        onClose={() => setExploring(false)}
        onPick={pick}
      />
    </Section>
  );
}
