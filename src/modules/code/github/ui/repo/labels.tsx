import { useState } from 'react';
import { patchRepo, patchThread, threadsOf } from '../../engine/state';
import { usePage } from '../context';
import { Blank, Button, Field, IconButton, LabelChip, Modal } from '../kit';
import { useRepo } from './context';
import type { Label } from '../../engine/types';

const COLORS = [
  'b60205',
  'd93f0b',
  'fbca04',
  '0e8a16',
  '006b75',
  '1d76db',
  '0052cc',
  '5319e7',
  'e99695',
  'f9d0c4',
  'fef2c0',
  'c2e0c6',
  'bfdadc',
  'c5def5',
  'bfd4f2',
  'd4c5f9'
];

function LabelForm({
  old,
  taken,
  onClose
}: {
  old?: Label;
  taken: string[];
  onClose: () => void;
}): React.JSX.Element {
  const { repo } = useRepo();
  const [name, setName] = useState(old?.name ?? '');
  const [description, setDescription] = useState(old?.description ?? '');
  const [color, setColor] = useState(old?.color ?? COLORS[5]);
  const clean = name.trim();
  const double = clean.toLowerCase() !== old?.name.toLowerCase() && taken.includes(clean.toLowerCase());
  const valid = /^[0-9a-f]{6}$/i.test(color);
  const save = (): void => {
    if (!repo.own) return;
    const label = { name: clean, description: description.trim(), color: color.toLowerCase() };
    patchRepo(repo.own.key, (r) => {
      r.labels = old ? r.labels.map((l) => (l.name === old.name ? label : l)) : [...r.labels, label];
    });
    if (old && old.name !== clean)
      for (const thread of threadsOf(repo.own.key))
        if (thread.labels.includes(old.name))
          patchThread(thread.id, (t) => void (t.labels = t.labels.map((l) => (l === old.name ? clean : l))));
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={old ? 'Edit label' : 'New label'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look='primary' disabled={!clean || double || !valid} onClick={save}>
            {old ? 'Save changes' : 'Create label'}
          </Button>
        </>
      }
    >
      <div className='grid gap-4'>
        <div className='grid min-h-20 place-items-center rounded-md border border-(--c-line)'>
          <LabelChip name={clean || 'Label preview'} color={valid ? color : 'ededed'} />
        </div>
        <Field
          label='Name'
          required
          autoFocus
          value={name}
          maxLength={50}
          error={double && 'Name has already been taken'}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label='Description'
          value={description}
          maxLength={100}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Field
          label='Color'
          value={`#${color}`}
          error={!valid && 'Six digits from 0 to f'}
          onChange={(e) => setColor(e.target.value.replace(/^#+/, '').slice(0, 6))}
        />
        <div className='flex flex-wrap gap-1.5'>
          {COLORS.map((value) => (
            <button
              key={value}
              type='button'
              aria-label={`#${value}`}
              onClick={() => setColor(value)}
              className='size-6 cursor-pointer rounded-md'
              style={{ background: `#${value}` }}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function LabelsPage(): React.JSX.Element {
  const { repo, base, writable } = useRepo();
  const { navigate } = usePage();
  const [editing, setEditing] = useState<Label | 'new' | null>(null);
  const [removing, setRemoving] = useState<Label | null>(null);
  if (!repo.own)
    return (
      <div className='p-6'>
        <Blank
          icon='tag'
          title='Labels of real projects are on their issues'
          action={<Button onClick={() => navigate(`${base}/issues`)}>Issues</Button>}
        />
      </div>
    );
  const { labels, key } = repo.own;
  const open = threadsOf(key).filter(({ state }) => state === 'open');
  const remove = (name: string): void => {
    patchRepo(key, (r) => void (r.labels = r.labels.filter((label) => label.name !== name)));
    for (const thread of threadsOf(key))
      if (thread.labels.includes(name))
        patchThread(thread.id, (t) => void (t.labels = t.labels.filter((l) => l !== name)));
    setRemoving(null);
  };
  return (
    <div className='mx-auto w-full max-w-[1012px] px-4 py-6'>
      <div className='mb-4 flex items-center justify-between'>
        <h1 className='text-xl font-semibold'>Labels</h1>
        {writable && (
          <Button look='primary' onClick={() => setEditing('new')}>
            New label
          </Button>
        )}
      </div>
      <section className='rounded-md border border-(--c-line) text-sm'>
        <header className='rounded-t-md bg-(--c-muted) px-4 py-3 font-semibold'>
          {labels.length} {labels.length === 1 ? 'label' : 'labels'}
        </header>
        {labels.map((label) => {
          const count = open.filter((thread) => thread.labels.includes(label.name)).length;
          return (
            <div
              key={label.name}
              className='flex min-h-14 flex-wrap items-center gap-x-4 border-t border-(--c-line-soft) px-4 py-2'
            >
              <button
                type='button'
                className='w-40 cursor-pointer text-left'
                onClick={() =>
                  navigate(
                    `${base}/issues?q=${encodeURIComponent(`is:issue state:open label:"${label.name}"`)}`
                  )
                }
              >
                <LabelChip {...label} />
              </button>
              <span className='min-w-0 flex-1 basis-40 text-xs text-(--c-fg2)'>{label.description}</span>
              {count > 0 && <span className='text-xs text-(--c-fg2)'>{count} open</span>}
              {writable && (
                <span className='flex'>
                  <IconButton icon='pencil' label={`Edit ${label.name}`} onClick={() => setEditing(label)} />
                  <IconButton
                    icon='trash'
                    label={`Delete ${label.name}`}
                    onClick={() => setRemoving(label)}
                  />
                </span>
              )}
            </div>
          );
        })}
      </section>
      {editing && (
        <LabelForm
          old={editing === 'new' ? undefined : editing}
          taken={labels.map(({ name }) => name.toLowerCase())}
          onClose={() => setEditing(null)}
        />
      )}
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Delete this label?'
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button look='danger' onClick={() => removing && remove(removing.name)}>
              Delete
            </Button>
          </>
        }
      >
        “{removing?.name}” is taken off every issue and pull request.
      </Modal>
    </div>
  );
}
