import { useState } from 'react';
import cn from 'clsx';
import { Pencil, Play, Plus, Search, Trash2 } from 'lucide-react';
import { newId } from '@/kernel/ids';
import { formatEnv, parseEnv, portsProblem } from '../runpod/catalogue';
import { VastMark } from './brand';
import { Button, Field, IconButton, Input, Modal, Note, Textarea } from './kit';
import { RECOMMENDED, vastState } from './state';
import type { VastTemplate } from './state';

function Editor({ template, onClose }: { template?: VastTemplate; onClose: () => void }): React.JSX.Element {
  // A recommended template is copied, never changed.
  const own = !!template && !RECOMMENDED.some((t) => t.id === template.id);
  const [name, setName] = useState(template ? (own ? template.name : `${template.name} copy`) : '');
  const [image, setImage] = useState(template?.image ?? '');
  const [ports, setPorts] = useState(template?.ports ?? '8888/http,22/tcp');
  const [env, setEnv] = useState(formatEnv(template?.env));
  const [onStart, setOnStart] = useState(template?.onStart ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    if (!name.trim() || !image.trim()) return setError('A template needs a name and an image.');
    const problem = portsProblem(ports);
    if (problem) return setError(problem);
    const parsed = parseEnv(env);
    if (parsed.bad) return setError(`"${parsed.bad}" is not an environment variable. Write NAME=value.`);
    const saved: VastTemplate = {
      id: own ? template.id : newId('vtpl'),
      name: name.trim(),
      image: image.trim(),
      about: '',
      tags: [/22\/tcp/.test(ports) && 'SSH', /8888\/http/.test(ports) && 'Jupyter'].filter(
        (t) => t !== false
      ),
      ports,
      env: parsed.env,
      onStart: onStart.trim() || undefined
    };
    vastState.set((s) => {
      s.mine = [saved, ...s.mine.filter((t) => t.id !== saved.id)];
      s.templateId = saved.id;
    });
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={own ? 'Edit Template' : 'Create Template'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={save}>
            Save and select
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <Field label='Template Name'>
          <Input name='name' value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label='Image Path:Tag' hint='Any public image, for example from Docker Hub.'>
          <Input
            name='image'
            className='font-mono text-[13px]!'
            value={image}
            onChange={(e) => setImage(e.target.value)}
          />
        </Field>
        <Field label='Ports' hint='For example 8888/http,22/tcp'>
          <Input
            name='ports'
            className='font-mono text-[13px]!'
            value={ports}
            onChange={(e) => setPorts(e.target.value)}
          />
        </Field>
        <Field label='Environment Variables' hint='One NAME=value per line.'>
          <Textarea
            name='env'
            rows={3}
            className='font-mono text-[13px]!'
            value={env}
            onChange={(e) => setEnv(e.target.value)}
          />
        </Field>
        <Field label='On-start Script'>
          <Textarea
            name='on-start'
            rows={3}
            className='font-mono text-[13px]!'
            value={onStart}
            onChange={(e) => setOnStart(e.target.value)}
          />
        </Field>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

export function TemplatesPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const { mine, templateId } = vastState.use((s) => s);
  const [shelf, setShelf] = useState<'recommended' | 'mine'>('recommended');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<VastTemplate | 'new' | null>(null);
  const wanted = query.trim().toLowerCase();
  const shown = (shelf === 'mine' ? mine : RECOMMENDED).filter(
    (t) => !wanted || `${t.name} ${t.image}`.toLowerCase().includes(wanted)
  );
  return (
    <div className='mx-auto max-w-[1240px] px-4 py-4 @3xl:px-6'>
      <div className='mb-4 flex flex-wrap items-center gap-3'>
        <span className='relative w-full max-w-[328px]'>
          <Search
            size={16}
            className='absolute top-1/2 left-3 -translate-y-1/2 text-neutral-600'
            aria-hidden
          />
          <Input
            aria-label='Search templates'
            placeholder='Search'
            className='pl-9!'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <span className='flex-1' />
        <Button tone='primary' onClick={() => setEditing('new')}>
          <Plus size={15} /> New
        </Button>
      </div>
      <div role='radiogroup' aria-label='Shelf' className='mb-4 flex gap-5 text-sm text-neutral-600'>
        {(
          [
            ['recommended', 'Recommended'],
            ['mine', 'My Templates']
          ] as const
        ).map(([id, label]) => (
          <label key={id} className='flex cursor-pointer items-center gap-2'>
            <input
              type='radio'
              name='shelf'
              checked={shelf === id}
              onChange={() => setShelf(id)}
              className='size-4 accent-[#2f5bff]'
            />
            {label}
          </label>
        ))}
      </div>
      <p className='mb-4 text-sm'>
        <b className='font-semibold'>{shown.length}</b> {shown.length === 1 ? 'template' : 'templates'} shown
      </p>
      <ul className='grid grid-cols-1 gap-5 @2xl:grid-cols-2 @5xl:grid-cols-3'>
        {shown.map((t) => (
          <li
            key={t.id}
            className={cn(
              'grid grid-cols-1 gap-3 rounded-lg border bg-white p-5',
              t.id === templateId ? 'border-[#2f5bff] ring-1 ring-[#2f5bff]' : 'border-neutral-200'
            )}
          >
            <div className='flex min-h-6 flex-wrap gap-1.5'>
              {t.tags.map((tag) => (
                <span
                  key={tag}
                  className='h-5 rounded-[5px] border border-neutral-400 px-1.5 text-xs leading-[18px]'
                >
                  {tag}
                </span>
              ))}
            </div>
            <span className='justify-self-center py-1 text-black'>
              <VastMark size={50} />
            </span>
            <h2 className='font-semibold'>{t.name}</h2>
            <p className='truncate text-xs text-neutral-700' title={t.image}>
              <span className='text-neutral-500'>Image:</span> {t.image}
            </p>
            <div className='flex gap-1.5'>
              <IconButton
                label={`Use ${t.name}`}
                onClick={() => {
                  vastState.set((s) => void (s.templateId = t.id));
                  go('/create/');
                }}
              >
                <Play size={16} fill='currentColor' />
              </IconButton>
              <IconButton label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                <Pencil size={15} />
              </IconButton>
              {shelf === 'mine' && (
                <IconButton
                  label={`Delete ${t.name}`}
                  onClick={() =>
                    vastState.set((s) => {
                      s.mine = s.mine.filter((other) => other.id !== t.id);
                      if (s.templateId === t.id) s.templateId = null;
                    })
                  }
                >
                  <Trash2 size={15} />
                </IconButton>
              )}
            </div>
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <p className='py-16 text-center text-sm text-neutral-500'>
          {shelf === 'mine' && !wanted ? 'You have not made a template yet.' : 'Nothing matches your search.'}
        </p>
      )}
      {editing && (
        <Editor template={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
