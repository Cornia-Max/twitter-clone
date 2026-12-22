import { useState } from 'react';
import { CornerDownRight, Globe } from 'lucide-react';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { cleanDomain, pointHere, useDomainConfigs, useDomains } from '../../../engine';
import { ownedDomain } from '../../../engine/domains';
import { registrableDomain } from '../../../engine/tlds';
import { Button, Dropdown, Field, Input, Select, TextLink } from '../kit/controls';
import { Card, Modal, Note, PageTitle, Pill } from '../kit/surface';
import { useNav } from '../nav';
import { DnsHelp, DomainState } from './dns-help';
import type { HostingProject } from '@/contracts/web';

const isHost = (name: string): boolean => /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(name);

type Way = 'both' | 'www' | 'only';

function AddDomain({
  project,
  open,
  first,
  onClose
}: {
  project: HostingProject;
  open: boolean;
  first: string;
  onClose: () => void;
}): React.JSX.Element {
  const mine = useDomains();
  const [text, setText] = useState(first);
  const [way, setWay] = useState<Way>('both');
  const [error, setError] = useState<string | null>(null);
  const name = cleanDomain(text);
  const apex = isHost(name) && registrableDomain(name) === name;
  const free = mine.filter(({ name: d }) => !project.domains.some((p) => p.name === d));
  const add = (): void => {
    if (!isHost(name)) return setError('Enter a valid domain, like example.com or app.example.com.');
    const web = service('web');
    const other = web.projects().find((p) => p.domains.some((d) => d.name === name));
    if (other)
      return setError(
        other.id === project.id
          ? `${name} is already on this project.`
          : `${name} is already in use by your project ${other.name}. Remove it there first.`
      );
    if (name.endsWith('.vercel.app'))
      return setError('Addresses on vercel.app are given to projects automatically.');
    try {
      const www = `www.${name}`;
      const hosts = !apex || way === 'only' ? [name] : [name, www];
      if (hosts.length === 1) web.addDomain(project.id, name);
      else if (way === 'both') {
        web.addDomain(project.id, name);
        web.addDomain(project.id, www, name);
      } else {
        web.addDomain(project.id, www);
        web.addDomain(project.id, name, www);
      }
      // A domain of one's own gets its records right away. Nobody copies them from one page to another.
      const set = ownedDomain(name) && hosts.map(pointHere);
      const trouble = set?.find(({ ok }) => !ok);
      toast(trouble?.text ?? (set ? `${name} is connected` : `${name} was added`));
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The domain could not be added.');
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Add Domain'
      text={`Connect a domain to ${project.name}. If it is yours, its DNS records are set automatically.`}
      action='Add'
      disabled={!text.trim()}
      onAction={add}
    >
      <div className='grid gap-4'>
        <Field label='Domain' error={error}>
          {(props) => (
            <Input
              {...props}
              value={text}
              autoFocus
              autoCapitalize='off'
              spellCheck={false}
              placeholder='mywebsite.com'
              onChange={(event) => {
                setError(null);
                setText(event.target.value);
              }}
            />
          )}
        </Field>
        {free.length > 0 && !text && (
          <div className='flex flex-wrap gap-2'>
            {free.slice(0, 6).map((d) => (
              <Button key={d.id} size='small' look='secondary' onClick={() => setText(d.name)}>
                {d.name}
              </Button>
            ))}
          </div>
        )}
        {apex && (
          <fieldset className='grid gap-2'>
            {(
              [
                ['both', `Add ${name} and redirect www.${name} to it`],
                ['www', `Add www.${name} and redirect ${name} to it`],
                ['only', `Add only ${name}`]
              ] as const
            ).map(([value, label]) => (
              <label key={value} className='flex cursor-pointer items-start gap-2.5 leading-5 break-all'>
                <input
                  type='radio'
                  name='way'
                  checked={way === value}
                  onChange={() => setWay(value)}
                  className='mt-0.5 size-4 shrink-0 accent-(--ink)'
                />
                {label}
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </Modal>
  );
}

function EditDomain({
  project,
  name,
  onClose
}: {
  project: HostingProject;
  name: string | null;
  onClose: () => void;
}): React.JSX.Element {
  const current = project.domains.find((d) => d.name === name);
  const [target, setTarget] = useState(current?.redirect ?? '');
  const others = project.domains.filter((d) => d.name !== name && !d.redirect);
  return (
    <Modal
      open={!!current}
      onClose={onClose}
      title='Edit Domain'
      text={name}
      action='Save'
      onAction={() => {
        if (current && target !== (current.redirect ?? '')) {
          const web = service('web');
          web.removeDomain(project.id, current.name);
          web.addDomain(project.id, current.name, target || undefined);
          toast('Domain updated');
        }
        onClose();
      }}
    >
      <Field label='Redirect to' hint={target && 'Visitors are sent on with status 307.'}>
        {() => (
          <Select
            label='Redirect to'
            value={target}
            onChange={setTarget}
            options={[
              { value: '', label: 'No Redirect' },
              ...others.map((d) => ({ value: d.name, label: d.name }))
            ]}
          />
        )}
      </Field>
    </Modal>
  );
}

export function ProjectDomains({
  project,
  titled
}: {
  project: HostingProject;
  /** With the page's own title; inside the settings there is one already. */
  titled?: boolean;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const configs = useDomainConfigs(project.id);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const buttons = (
    <>
      <Button look='secondary' onClick={() => go(`/domains?project=${project.id}`)}>
        Buy
      </Button>
      <Button onClick={() => setAdding(true)}>Add Domain</Button>
    </>
  );
  return (
    <div>
      {titled ? (
        <PageTitle title='Domains' text='Domains can be assigned to git branches and production.'>
          {buttons}
        </PageTitle>
      ) : (
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='min-w-0 flex-1 basis-60'>
            <h2 className='text-xl font-semibold tracking-[-0.02em]'>Domains</h2>
            <p className='mt-1 leading-6 text-(--muted)'>
              These domains are assigned to your Production Deployments.
            </p>
          </div>
          <div className='flex gap-2'>{buttons}</div>
        </div>
      )}
      <Card className='mt-6'>
        {configs.map((config) => (
          <section key={config.name} className='border-b border-(--edge) p-4 @3xl:p-5'>
            <div className='flex flex-wrap items-center gap-x-3 gap-y-3'>
              <div className='min-w-0 flex-1 basis-56'>
                <div className='flex flex-wrap items-center gap-x-3 gap-y-1.5'>
                  <button
                    type='button'
                    onClick={() => openUrl(`https://${config.name}`, { newTab: true })}
                    className='text-left font-medium break-all hover:underline'
                  >
                    {config.name}
                  </button>
                  <DomainState config={config} />
                </div>
                <p className='mt-1.5 flex items-center gap-1.5 text-[13px] text-(--muted)'>
                  {config.redirect ? (
                    <>
                      <CornerDownRight size={13} /> 307 {config.redirect}
                    </>
                  ) : (
                    'Production'
                  )}
                </p>
              </div>
              <Button size='small' look='secondary' onClick={() => setEditing(config.name)}>
                Edit
              </Button>
              <Dropdown
                label={`More for ${config.name}`}
                trigger={
                  <Button size='small' look='secondary' aria-label={`More for ${config.name}`}>
                    …
                  </Button>
                }
                items={[
                  { label: 'Visit', onSelect: () => openUrl(`https://${config.name}`, { newTab: true }) },
                  { label: 'Remove', danger: true, onSelect: () => setRemoving(config.name) }
                ]}
              />
            </div>
            <DnsHelp config={config} />
          </section>
        ))}
        <section className='p-4 @3xl:p-5'>
          <div className='flex flex-wrap items-center gap-3'>
            <button
              type='button'
              onClick={() => openUrl(`https://${project.defaultHost}`, { newTab: true })}
              className='text-left font-medium break-all hover:underline'
            >
              {project.defaultHost}
            </button>
            <Pill tone='blue'>Valid Configuration</Pill>
          </div>
          <p className='mt-1.5 text-[13px] text-(--muted)'>Production</p>
        </section>
      </Card>
      {!project.domains.length && (
        <Note className='mt-4' action={<Globe size={16} className='mt-1' />}>
          Your project already has a free address.{' '}
          <TextLink onClick={() => go(`/domains?project=${project.id}`)}>Buy a domain</TextLink> or add one
          you own.
        </Note>
      )}
      {adding && <AddDomain project={project} open first='' onClose={() => setAdding(false)} />}
      {editing && (
        <EditDomain key={editing} project={project} name={editing} onClose={() => setEditing(null)} />
      )}
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Remove Domain'
        text={`${removing} will no longer show ${project.name}. The domain itself stays yours.`}
        action='Remove'
        look='danger'
        onAction={() => {
          if (removing) service('web').removeDomain(project.id, removing);
          setRemoving(null);
          go(page(project, titled ? 'domains' : 'settings/domains'));
        }}
      />
    </div>
  );
}
