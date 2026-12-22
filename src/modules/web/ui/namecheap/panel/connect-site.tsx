import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { connectDomain, useProjects } from '../../../engine';
import { domainConfig } from '../../../engine/resolve';
import { Button, Notice, Select } from '../kit';
import type { DomainRecord } from '@/contracts/web';

/** The player has a website on Vercel: one tap leads the domain there, instead of records typed from one page to another. */
export function ConnectSite({ domain }: { domain: DomainRecord }): React.JSX.Element | null {
  useNow(2000);
  const projects = useProjects();
  const using = projects.find((p) => p.domains.some(({ name }) => name === domain.name));
  const [chosen, setChosen] = useState(using?.id ?? projects[0]?.id);
  const project = projects.find(({ id }) => id === chosen) ?? projects[0];
  if (!project) return null;
  const status = using && domainConfig(using, domain.name).status;
  if (using && status !== 'invalid')
    return (
      <Notice kind='good'>
        <span className='flex flex-wrap items-center gap-3'>
          <span className='min-w-0 flex-1 basis-52 break-words'>
            {status === 'valid'
              ? `${domain.name} shows your website ${using.name}.`
              : `${domain.name} leads to your website ${using.name}. Its certificate is ready in a few seconds.`}
          </span>
          <Button onClick={() => openUrl(`https://${domain.name}`, { newTab: true })}>Open it</Button>
        </span>
      </Notice>
    );
  const connect = (): void => {
    const { ok, text } = connectDomain(project.id, domain.name);
    toast(ok ? `${domain.name} is connected to ${project.name}` : (text ?? 'It could not be connected.'));
  };
  return (
    <Notice>
      <span className='flex flex-wrap items-center gap-3'>
        <span className='min-w-0 flex-1 basis-52'>
          Connect this domain to your website on Vercel. We set every record for you.
        </span>
        {projects.length > 1 && (
          <Select
            aria-label='Website'
            value={project.id}
            onChange={(e) => setChosen(e.target.value)}
            className='max-w-full'
          >
            {projects.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
        <Button onClick={connect}>Connect{projects.length > 1 ? '' : ` ${project.name}`}</Button>
      </span>
    </Notice>
  );
}
