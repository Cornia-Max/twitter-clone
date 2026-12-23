import { useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { getApp, isInstalled, openApp, toast } from './api';
import type { ShareContent } from './api';

const query = (values: Record<string, string | undefined>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const text = params.toString().replace(/\+/g, '%20');
  return text && `?${text}`;
};

/** False when the browser denies clipboard access. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:absolute;opacity:0';
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }
}

interface Target {
  appId: string;
  label: string;
  path: string;
  /** This app takes no text by link, so it goes on the clipboard, as people do it by hand. */
  paste?: boolean;
}

/** X and LinkedIn show pictures and films. A log or a paper they would lose without a word. */
const SHOWN =
  /\.(?:png|jpe?g|gif|webp|svg|avif|heic|mp4|webm|mov|m4v)(?:$|[?#])|^data:(?:image|video)\/|^blob:/i;

export function shareTargets({ text, url, media, title, picture }: ShareContent): Target[] {
  const files = [media ?? []].flat();
  // Addresses without an ending are pictures of websites; only a file on this phone says what it is.
  const shown = files.filter((file) => SHOWN.test(file) || !/^vfs:|\.\w{2,5}(?:$|[?#])/i.test(file));
  const pictures = shown.length || !picture ? shown : [picture];
  const posts = !files.length || pictures.length > 0;
  const body = [text, url].filter(Boolean).join('\n');
  return [
    ...(posts
      ? [
          {
            appId: 'x',
            label: 'X',
            path: `/compose/post${query({ text, url, media: pictures.join(',') })}`
          }
        ]
      : []),
    {
      appId: 'gmail',
      label: 'Gmail',
      path: `/compose${query({ subject: title, body, attach: files.join(',') })}`
    },
    // A text message carries one picture and no other files.
    ...(posts
      ? [{ appId: 'messages', label: 'Messages', path: `/new${query({ body, media: pictures[0] })}` }]
      : []),
    ...(files.length
      ? []
      : [
          { appId: 'notes', label: 'Keep', path: `/new${query({ title, text: body })}` },
          {
            appId: 'calendar',
            label: 'Calendar',
            path: `/new${query({ title: title ?? text?.split('\n')[0].slice(0, 120), notes: body })}`
          }
        ]),
    // What somebody wrote, a page or a file can be the beginning of a story, or its proof.
    { appId: 'story', label: 'Story', path: `/${query({ text: body, files: files.join(',') })}` },
    {
      appId: 'discord',
      label: 'Discord',
      path: `/channels/@me${query({ share: files.join(',') })}`,
      paste: true
    },
    ...(posts
      ? [
          {
            appId: 'linkedin',
            label: 'LinkedIn',
            path: `/feed${query({ shareActive: 'true', text: body, media: pictures.join(',') })}`
          }
        ]
      : [])
  ];
}

export function ShareSheet({
  content,
  close
}: {
  content: ShareContent;
  close: () => void;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const { text, url, media } = content;
  const files = [media ?? []].flat();
  const body = [text, url].filter(Boolean).join('\n');
  const targets = shareTargets(content).filter(({ appId }) => getApp(appId) && isInstalled(appId));

  const pick = async (target: Target): Promise<void> => {
    if (target.paste && body && (await copyText(body))) toast('Copied. Paste it into your message');
    else if (target.paste && files.length) toast('Open a chat to send it');
    close();
    openApp(target.appId, target.path);
  };

  return (
    <div className='px-5 pt-1 pb-6'>
      <h2 className='pb-3 text-center text-[16px] font-medium'>
        {files.length
          ? `Sharing ${files.length === 1 ? 'file' : `${files.length} files`}`
          : url
            ? 'Sharing link'
            : 'Sharing text'}
      </h2>
      <div className='flex items-center gap-3 rounded-2xl bg-neutral-500/10 p-3'>
        {files.length > 0 && <FileText size={22} className='shrink-0 opacity-70' aria-hidden />}
        <p className='trim-lines min-w-0 flex-1 text-[14px] leading-5 break-words'>
          {body || files.map((f) => f.split('/').at(-1)).join(', ')}
        </p>
        {body && (
          <button
            aria-label='Copy'
            className='grid h-10 w-10 shrink-0 place-items-center rounded-full bg-neutral-500/15 hover:bg-neutral-500/25'
            onClick={async () => {
              if (!(await copyText(body))) return toast('Your browser did not allow copying');
              setCopied(true);
              setTimeout(close, 650);
            }}
          >
            {copied ? <Check size={18} /> : <Copy size={18} />}
          </button>
        )}
      </div>
      {targets.length ? (
        <ul className='grid grid-cols-4 gap-y-4 pt-5'>
          {targets.map((target) => (
            <li key={target.appId}>
              <button
                className='flex w-full flex-col items-center gap-1.5 rounded-xl py-1 text-[12px] hover:bg-neutral-500/10'
                onClick={() => void pick(target)}
              >
                <BrandLogo
                  brand={getApp(target.appId)?.brand ?? target.appId}
                  size={52}
                  variant='tile'
                  className='rounded-full! ring-1 ring-neutral-500/15'
                />
                {target.label}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className='pt-5 text-center text-[14px] opacity-60'>No apps can receive this</p>
      )}
    </div>
  );
}
