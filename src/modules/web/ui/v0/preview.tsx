import { useState } from 'react';
import cn from 'clsx';
import { ChevronUp, ExternalLink, Monitor, RotateCw, Smartphone, TriangleAlert } from 'lucide-react';
import { openUrl } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { DeploymentView, runtimeLogs } from '../../engine';
import { Button, IconButton, Input } from '../vercel/kit/controls';
import type { Chat } from '../../engine/v0/state';

/** The site as it is now, usable: links, forms, sign-up and payment work in here. */
export function Preview({
  chat,
  working,
  onFix
}: {
  chat: Chat;
  working: boolean;
  onFix: (errors: string) => void;
}): React.JSX.Element {
  const { preview, projectId, broken } = chat;
  const origin = preview && `https://${preview.host}`;
  const [url, setUrl] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [phone, setPhone] = useState(false);
  const [open, setOpen] = useState(false);
  const logs = runtimeLogs.use((s) =>
    projectId ? (s.byProject[projectId] ?? []).filter(({ deploymentId }) => deploymentId === preview?.id) : []
  );
  if (!preview || !projectId || !origin)
    return (
      <div className='grid flex-1 place-items-center p-8 text-center text-sm text-(--muted)'>
        {broken ? (
          <Broken lines={broken} working={working} onFix={onFix} />
        ) : working ? (
          <span className='flex items-center gap-2'>
            <Spinner size={16} /> The preview appears as soon as the first page is written.
          </span>
        ) : (
          'Tell v0 what to build, and it appears here.'
        )}
      </div>
    );
  const shown = url.startsWith(origin) ? url : `${origin}/`;
  /** Other sites, the payment page for one, open in Chrome and lead back to the site there. */
  const go = (to: string): void => {
    setTyped(null);
    if (to.startsWith(origin)) setUrl(to);
    else openUrl(to);
  };
  const errors = logs.filter(({ level }) => level === 'error');
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <form
        className='flex shrink-0 items-center gap-1 border-b border-(--line) px-2 py-1.5'
        onSubmit={(event) => {
          event.preventDefault();
          go(new URL(typed || '/', `${origin}/`).href);
        }}
      >
        <IconButton label='Reload' className='size-10!' onClick={() => setTurn(turn + 1)}>
          <RotateCw size={16} />
        </IconButton>
        <Input
          className='flex-1'
          value={typed ?? (shown.slice(origin.length) || '/')}
          aria-label='Address'
          autoCapitalize='off'
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => setTyped(null)}
        />
        <span className='hidden @4xl:block'>
          <IconButton
            label={phone ? 'Show as on a computer' : 'Show as on a phone'}
            className='size-10!'
            onClick={() => setPhone(!phone)}
          >
            {phone ? <Monitor size={16} /> : <Smartphone size={16} />}
          </IconButton>
        </span>
        <IconButton label='Open in a new tab' className='size-10!' onClick={() => openUrl(shown)}>
          <ExternalLink size={16} />
        </IconButton>
      </form>
      <div className={cn('relative min-h-0 flex-1', phone && 'grid justify-center bg-(--fill) p-4')}>
        <div className={cn('h-full', phone && 'w-[390px] overflow-hidden rounded-3xl shadow-2xl')}>
          <DeploymentView key={`${preview.id}:${turn}`} projectId={projectId} url={shown} onNavigate={go} />
        </div>
        {broken && (
          <div className='absolute inset-0 grid place-items-center overflow-y-auto bg-(--page) p-6'>
            <Broken lines={broken} working={working} onFix={onFix} />
          </div>
        )}
      </div>
      <div className='shrink-0 border-t border-(--line) text-sm'>
        <div className='flex items-center'>
          <button
            type='button'
            aria-expanded={open}
            className='flex min-h-11 flex-1 items-center gap-2 px-3.5'
            onClick={() => setOpen(!open)}
          >
            <ChevronUp size={16} className={cn('text-(--faint) transition', open && 'rotate-180')} />
            Console
            {!!errors.length && (
              <span className='flex items-center gap-1 text-(--red-ink)'>
                <TriangleAlert size={14} /> {errors.length} {errors.length === 1 ? 'error' : 'errors'}
              </span>
            )}
          </button>
          {!!errors.length && !working && (
            <Button
              size='small'
              className='mr-2'
              onClick={() =>
                onFix(
                  [...new Set(errors.map(({ path, message }) => `${path}: ${message}`))]
                    .slice(0, 6)
                    .join('\n')
                )
              }
            >
              Fix with v0
            </Button>
          )}
        </div>
        {open && (
          <ul className='max-h-48 overflow-y-auto border-t border-(--line) px-3.5 py-2 font-[family-name:var(--mono)] text-xs leading-5'>
            {logs.map(({ id, level, path, message, status, method }) => (
              <li
                key={id}
                className={cn(
                  'py-0.5 wrap-break-word',
                  level === 'error'
                    ? 'text-(--red-ink)'
                    : level === 'warning'
                      ? 'text-(--amber-ink)'
                      : 'text-(--soft)'
                )}
              >
                {[method, path, status].filter(Boolean).join(' ')} {message}
              </li>
            ))}
            {!logs.length && (
              <li className='py-2 text-(--muted)'>Nothing yet. What the site logs appears here.</li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

const Broken = ({
  lines,
  working,
  onFix
}: {
  lines: string[];
  working: boolean;
  onFix: (errors: string) => void;
}): React.JSX.Element => (
  <div className='w-full max-w-lg text-left text-sm text-(--ink)'>
    <h2 className='flex items-center gap-2 text-base font-medium'>
      <TriangleAlert size={18} className='text-(--red-ink)' /> The code does not build
    </h2>
    <pre className='my-4 max-h-64 overflow-auto rounded-lg bg-(--hover) p-3 font-[family-name:var(--mono)] text-xs leading-5 whitespace-pre-wrap'>
      {lines.join('\n')}
    </pre>
    <Button busy={working} onClick={() => onFix(lines.join('\n'))}>
      Fix with v0
    </Button>
  </div>
);
