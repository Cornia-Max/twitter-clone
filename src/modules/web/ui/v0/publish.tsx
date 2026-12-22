import { useState } from 'react';
import { ArrowUpRight, Check, Globe, TriangleAlert } from 'lucide-react';
import { openUrl } from '@/os/api';
import { needsOf } from '@/world/connect';
import { Spinner } from '@/ui/spinner';
import { timeAgo } from '@/ui/format';
import { publish } from '../../engine/v0/work';
import { Button, TextLink } from '../vercel/kit/controls';
import { Modal } from '../vercel/kit/surface';
import { publicHost } from '../vercel/nav';
import type { Chat } from '../../engine/v0/state';
import type { Site } from '@/contracts/connect';
import type { HostingProject } from '@/contracts/web';

/** From the preview to an address for everybody. */
export function Publish({
  chat,
  project,
  site,
  disabled
}: {
  chat: Chat;
  project: HostingProject | undefined;
  site: Site | null;
  disabled: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const newest = project?.deployments.find(({ target }) => target !== 'preview');
  const running = newest?.status === 'queued' || newest?.status === 'building';
  const online = !!project?.productionId;
  const host = project && publicHost(project);
  const missing = site ? needsOf(site).filter(({ met }) => !met) : [];
  return (
    <>
      <Button
        size='small'
        className='h-9!'
        disabled={!project || !!chat.broken || (disabled && !running)}
        onClick={() => setOpen(true)}
      >
        Publish
      </Button>
      {project && (
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title={online ? 'Publish changes' : 'Publish your site'}
          action={online ? 'Publish changes' : 'Publish to production'}
          busy={running || busy}
          onAction={() => {
            setBusy(true);
            setProblem(null);
            void publish(chat.id)
              .then((wrong) => setProblem(wrong?.split('\n')[0] ?? null))
              .finally(() => setBusy(false));
          }}
        >
          <div className='grid gap-4 text-sm'>
            <div className='flex items-start gap-3 rounded-lg bg-(--hover) p-3.5'>
              <Globe size={18} className='mt-0.5 shrink-0 text-(--muted)' />
              <div className='min-w-0 flex-1'>
                <p className='font-medium break-all'>{host}</p>
                <p className='mt-0.5 leading-5 text-(--muted)'>
                  {running ? (
                    <span className='flex items-center gap-2'>
                      <Spinner size={14} /> {newest?.log.at(-1)?.line || 'Waiting for a build machine'}
                    </span>
                  ) : newest?.status === 'error' ? (
                    <span className='text-(--red-ink)'>{newest.error ?? 'The build failed.'}</span>
                  ) : online ? (
                    <span className='flex items-center gap-1.5'>
                      <Check size={14} className='text-(--good)' /> Online, published{' '}
                      {timeAgo(newest?.readyAt ?? newest?.createdAt ?? project.createdAt)}
                    </span>
                  ) : (
                    'Free address. Anybody can open it.'
                  )}
                </p>
              </div>
            </div>
            {problem && !running && <p className='leading-5 wrap-break-word text-(--red-ink)'>{problem}</p>}
            {!!missing.length && (
              <p className='flex gap-2 leading-5 text-(--amber-ink)'>
                <TriangleAlert size={16} className='mt-0.5 shrink-0' />
                {missing.map(({ name }) => name).join(' and ')} {missing.length === 1 ? 'is' : 'are'} not
                connected. These parts will not work for visitors yet.
              </p>
            )}
            <div className='flex flex-wrap items-center gap-x-5 gap-y-2'>
              {online && host && (
                <Button
                  look='secondary'
                  icon={<ArrowUpRight size={15} />}
                  onClick={() => openUrl(`https://${host}`)}
                >
                  Open site
                </Button>
              )}
              <TextLink
                onClick={() =>
                  openUrl(`https://vercel.com/project/${project.id}/settings/domains`, { preferApp: true })
                }
              >
                Use your own domain
              </TextLink>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
