import { useState } from 'react';
import { LayoutTemplate, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/os/api';
import { cloud, useTemplates } from '../../engine';
import { formatEnv } from './catalogue';
import {
  Button,
  Card,
  Empty,
  Field,
  IconButton,
  Input,
  Modal,
  Note,
  Page,
  Select,
  Tabs,
  Textarea
} from './kit';
import { podBody } from './pod-body';
import { audit } from './state';
import { TemplateFields } from './template-fields';
import type { CloudTemplate } from '@/contracts/compute';
import type { PodBody } from './pod-body';

function Editor({ template, onClose }: { template?: CloudTemplate; onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState(template?.name ?? '');
  const [category, setCategory] = useState<CloudTemplate['category']>(template?.category ?? 'NVIDIA');
  const [readme, setReadme] = useState(template?.readme ?? '');
  const [body, setBody] = useState<PodBody>({
    image: template?.image ?? '',
    containerDiskGb: template?.containerDiskGb ?? 20,
    volumeGb: template?.volumeGb ?? 20,
    ports: template?.ports ?? '8888/http,22/tcp',
    env: formatEnv(template?.env),
    startCommand: template?.startCommand ?? ''
  });
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    if (!name.trim()) return setError('Template name is required.');
    // The form only checks: SSH and the Jupyter password are applied when a Pod is deployed.
    const parsed = podBody(body, {
      ssh: /22\/tcp/.test(body.ports),
      jupyter: false
    });
    if (!parsed.ok) return setError(parsed.message);
    cloud.saveTemplate({
      id: template?.id,
      name: name.trim(),
      category,
      readme: readme.trim(),
      image: body.image.trim(),
      containerDiskGb: body.containerDiskGb,
      volumeGb: body.volumeGb,
      ports: body.ports,
      env: parsed.env,
      startCommand: body.startCommand.trim() || undefined
    });
    audit('Template', template ? 'Update Template' : 'Create Template', name.trim());
    toast('Template saved');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={template ? 'Edit Template' : 'New Template'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={save}>
            Save Template
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <div className='grid grid-cols-1 gap-4 @lg:grid-cols-[1fr_160px]'>
          <Field label='Template Name'>
            <Input
              name='template-name'
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label='Compute type'>
            <Select
              className='w-full'
              value={category}
              onChange={(e) => setCategory(e.target.value as CloudTemplate['category'])}
            >
              <option value='NVIDIA'>NVIDIA GPU</option>
              <option value='AMD'>AMD GPU</option>
              <option value='CPU'>CPU</option>
            </Select>
          </Field>
        </div>
        <TemplateFields value={body} onChange={setBody} />
        <Field label='Readme' hint='Shown in the Template Readme tab of a Pod.'>
          <Textarea name='readme' rows={4} value={readme} onChange={(e) => setReadme(e.target.value)} />
        </Field>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

type Shelf = 'mine' | 'official';

export function Templates({ go }: { go: (to: string) => void }): React.JSX.Element {
  const templates = useTemplates();
  const [shelf, setShelf] = useState<Shelf>('mine');
  const [editing, setEditing] = useState<CloudTemplate | 'new' | null>(null);
  const [doomed, setDoomed] = useState<CloudTemplate | null>(null);
  const shown = templates.filter((t) => t.official === (shelf === 'official'));
  const add = (
    <Button tone='primary' onClick={() => setEditing('new')}>
      <Plus size={16} /> New Template
    </Button>
  );
  return (
    <Page
      title='Templates'
      about='An image with its disks, ports and environment, ready to deploy.'
      action={add}
    >
      <Tabs<Shelf>
        className='mb-5'
        value={shelf}
        onChange={setShelf}
        items={[
          { id: 'mine', label: 'My Templates' },
          { id: 'official', label: 'Runpod Official' }
        ]}
      />
      {shown.length === 0 ? (
        <Empty icon={<LayoutTemplate size={30} />} title='You have not saved a template yet'>
          Save one to deploy the same image, disks and variables again without typing them.
        </Empty>
      ) : (
        <ul className='grid grid-cols-1 gap-3 @3xl:grid-cols-2 @7xl:grid-cols-3'>
          {shown.map((t) => (
            <li key={t.id}>
              <Card className='flex h-full flex-col gap-2 p-4'>
                <div className='flex items-start justify-between gap-2'>
                  <div className='min-w-0'>
                    <h2 className='truncate text-sm font-medium text-neutral-100'>{t.name}</h2>
                    <p className='truncate font-mono text-xs text-neutral-500' title={t.image}>
                      {t.image}
                    </p>
                  </div>
                  <span className='shrink-0 rounded-[3px] bg-(--rp-raised) px-1.5 py-0.5 text-[11px] text-neutral-300'>
                    {t.category}
                  </span>
                </div>
                <p className='line-clamp-2 flex-1 text-[13px] text-neutral-400'>{t.readme}</p>
                <p className='text-xs text-neutral-500'>
                  {t.containerDiskGb} GB container, {t.volumeGb} GB volume, {t.ports || 'no ports'}
                </p>
                <div className='flex gap-2'>
                  <Button className='flex-1' onClick={() => go(`/deploy?template=${t.id}`)}>
                    Deploy
                  </Button>
                  {!t.official && (
                    <>
                      <IconButton label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                        <Pencil size={15} />
                      </IconButton>
                      <IconButton label={`Delete ${t.name}`} onClick={() => setDoomed(t)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Editor template={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
      <Modal
        open={!!doomed}
        onClose={() => setDoomed(null)}
        title='Delete Template'
        footer={
          <>
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button
              tone='danger'
              onClick={() => {
                if (!doomed) return;
                cloud.removeTemplate(doomed.id);
                audit('Template', 'Delete Template', doomed.name);
                setDoomed(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className='text-sm text-neutral-300'>
          Delete <strong className='text-neutral-100'>{doomed?.name}</strong>? Pods already running from it
          are not affected.
        </p>
      </Modal>
    </Page>
  );
}
