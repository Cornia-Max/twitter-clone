import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Download, Ellipsis, FileText, X } from 'lucide-react';
import { useTextFile, vfs } from '@/kernel/vfs';
import { onBack, openApp, openUrl, os } from '@/os/api';
import { Overlay } from '@/os/surface';
import { bytes } from '@/ui/format';
import { HtmlFrame } from '@/ui/html-frame';
import { Media, parseVfsUrl } from '@/ui/media';
import { extensionOf } from '@/ui/mime';
import { asLetter } from '../engine/letter';
import { asPdf, printed } from '@/ui/sheet-pdf';
import { PayCards } from '@/ui/pay';
import { Pdf } from '@/ui/pdf';
import { freePath, PHONE } from '@/ui/phone-files';
import { cleanHtml, splitHtml, splitText } from '../engine/quote';
import { HOVER, IconButton, LINK, QUIET, snack } from './shared';
import type { ReactNode } from 'react';
import type { Email, EmailAttachment } from '@/contracts/comms';
import type { MediaItem } from '@/contracts/common';

const LINKS = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)'\]]|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

export function followLink(href: string, compose: (to: string) => void): void {
  if (/^mailto:/i.test(href)) compose(decodeURIComponent(href.slice(7).split('?')[0]));
  else openUrl(href, { preferApp: true });
}

function Linkified({ text, compose }: { text: string; compose: (to: string) => void }): React.JSX.Element {
  return (
    <>
      {text.split(LINKS).map((part, i): ReactNode => {
        if (i % 2 === 0) return part;
        const href = part.includes('://') ? part : `mailto:${part}`;
        return (
          <a
            key={i}
            href={href}
            className={cn('break-words underline', LINK)}
            onClick={(event) => {
              event.preventDefault();
              followLink(href, compose);
            }}
          >
            {part}
          </a>
        );
      })}
    </>
  );
}

const BASE = `body{margin:0;font-family:'Google Sans Text',Roboto,Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
img{max-width:100%;height:auto}blockquote.gmail_quote{margin:0 0 0 8px;padding-left:8px;border-left:1px solid #ccc}pre{white-space:pre-wrap}`;
const LIGHT = `${BASE}body{color:#222}a{color:#0b57d0}`;
const DARK = `${BASE}body{color:#e3e3e3}a{color:#a8c7fa}blockquote.gmail_quote{border-color:#5f6368}`;
/** Designed mails are laid out about 600 pixels wide; on a phone they shrink to the screen like in Gmail's app. */
const FIT = `@media(max-width:620px){${[4, 5, 6, 7, 8].map((n) => `table[width^="${n}"]:not([width$="%"])`).join(',')}{width:100%!important}table{max-width:100%!important}img{max-width:100%!important;height:auto}}`;
/** Designed mails bring their own light colours; turned around like Gmail does it, with pictures left alone. */
const INVERTED = `${BASE}html{background:#fff;filter:invert(.925) hue-rotate(180deg)}body{color:#222}a{color:#0b57d0}img,video,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)}`;
const isDesigned = (html: string): boolean => /<table|<[^>]*\b(background|color)\s*[:=]|bgcolor=/i.test(html);

export function Html({ html, compose }: { html: string; compose: (to: string) => void }): React.JSX.Element {
  const dark = os.use((s) => s.theme === 'dark');
  const clean = useMemo(() => cleanHtml(html), [html]);
  return (
    <HtmlFrame
      html={clean}
      title='Message'
      autoHeight
      css={(dark ? (isDesigned(clean) ? INVERTED : DARK) : LIGHT) + FIT}
      minHeight={20}
      className='w-full'
      onMessage={(data) => {
        const { type, href } = data as { type?: string; href?: string };
        if (type !== 'link' || !href) return false;
        followLink(href, compose);
        return true;
      }}
    />
  );
}

/** What the sender wrote; the conversation it quotes waits behind three dots. */
export function MailBody({
  item,
  compose,
  expanded
}: {
  item: Email;
  compose: (to: string) => void;
  expanded?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(!!expanded);
  const { body, quote } = useMemo(
    () => (item.html ? splitHtml(item.html) : splitText(asLetter(item.text, item.from.name))),
    [item.html, item.text, item.from.name]
  );
  const show = (text: string): ReactNode =>
    item.html ? (
      <Html html={text} compose={compose} />
    ) : (
      <div className='text-[14px] leading-[21px] break-words whitespace-pre-wrap'>
        <Linkified text={text} compose={compose} />
      </div>
    );
  return (
    <div className='font-roboto'>
      {show(body)}
      <PayCards
        text={item.html ? item.text : body}
        authorId={item.provenance === 'player' ? undefined : item.actorId}
        at={item.at}
        look='gmail'
        place={{ app: 'email', ref: item.threadId }}
        className='mt-4'
      />
      {quote && (
        <>
          <button
            type='button'
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label={open ? 'Hide quoted text' : 'Show quoted text'}
            className={cn(
              'mt-3 flex h-3.5 w-8 items-center justify-center rounded-full bg-[#e8eaed] hover:bg-[#dadce0] dark:bg-[#444746] dark:hover:bg-[#5f6368]'
            )}
          >
            <Ellipsis size={16} />
          </button>
          {open && <div className={cn('mt-3', !item.html && QUIET)}>{show(quote)}</div>}
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------- attachments ------------------------------------------------- */

async function save(file: EmailAttachment): Promise<void> {
  const place = parseVfsUrl(file.url);
  const pdf = await printed(file);
  // Where no PDF can be made of the sheet, it is saved under the name of what it really is.
  const drawn = file.mime === 'image/svg+xml' && !pdf;
  const name = drawn ? file.name.replace(/\.pdf$/, '.svg') : file.name;
  const target = await freePath(PHONE, `/Download/${name}`);
  try {
    if (pdf) await vfs.write(PHONE, target, pdf);
    else if (place) await vfs.copy(place.volume, place.path, PHONE, target);
    else await vfs.write(PHONE, target, new Uint8Array(await (await fetch(file.url)).arrayBuffer()));
    snack(`${name} saved to Downloads`, [
      { label: 'Open', run: () => openApp('files', `/?volume=phone&path=${encodeURIComponent('/Download')}`) }
    ]);
  } catch {
    snack(`Couldn\u2019t download ${file.name}. Try again.`);
  }
}

const mediaOf = ({ id, mime, url, name, sizeBytes }: EmailAttachment): MediaItem => ({
  id,
  kind: mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image',
  url,
  name,
  sizeBytes,
  alt: name,
  provenance: 'fictional'
});
const isText = ({ mime, name }: EmailAttachment): boolean =>
  /^text\/|json|xml|yaml|javascript|typescript|x-sh/.test(mime) ||
  /^(md|py|ts|tsx|js|css|csv|log|toml|ipynb)$/.test(extensionOf(name));
const isVisual = ({ mime }: EmailAttachment): boolean => /^(image|video)\//.test(mime);

function TextPreview({ file }: { file: EmailAttachment }): React.JSX.Element {
  const place = parseVfsUrl(file.url);
  const text = useTextFile(place?.volume ?? '', place?.path ?? '/');
  if (text === null) return <p className='p-6 text-center text-white/80'>This file could not be read.</p>;
  return (
    <pre className='mx-auto max-w-[900px] rounded-lg bg-white p-5 font-mono text-[12px] leading-5 whitespace-pre-wrap text-[#1f1f1f]'>
      {text === undefined ? 'Loading...' : text.slice(0, 200_000)}
    </pre>
  );
}

export function Viewer({ file, onClose }: { file: EmailAttachment; onClose: () => void }): React.JSX.Element {
  // A screen below that asks for Back itself, like a mail being written, would be left instead.
  const close = useRef(onClose);
  useEffect(() => void (close.current = onClose));
  useEffect(() => onBack(() => (close.current(), true)), []);
  return (
    <Overlay>
      <div
        role='dialog'
        aria-label={file.name}
        className='absolute inset-0 flex flex-col bg-[#0e0e0e]/95 font-google text-white'
        onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), onClose())}
      >
        <header className='flex h-14 shrink-0 items-center gap-2 px-2'>
          <IconButton label='Close' autoFocus className='text-white' onClick={onClose}>
            <X size={22} />
          </IconButton>
          <span className='min-w-0 flex-1 truncate text-[15px]'>{file.name}</span>
          <IconButton label='Download' className='text-white' onClick={() => void save(file)}>
            <Download size={20} />
          </IconButton>
        </header>
        <div className='grid min-h-0 flex-1 overflow-auto p-3'>
          {isVisual(file) || file.mime.startsWith('audio/') ? (
            <Media item={mediaOf(file)} controls className='m-auto max-h-full max-w-full object-contain' />
          ) : file.mime === 'application/pdf' ? (
            <Pdf url={file.url} name={file.name} />
          ) : isText(file) && parseVfsUrl(file.url) ? (
            <TextPreview file={file} />
          ) : (
            <div className='m-auto max-w-xs text-center'>
              <FileText size={56} strokeWidth={1.2} className='mx-auto opacity-70' />
              <p className='mt-4 text-[16px]'>No preview available</p>
              <p className='mt-1 text-[13px] opacity-70'>
                {extensionOf(file.name).toUpperCase() || 'File'}, {bytes(file.sizeBytes)}
              </p>
              <button
                type='button'
                onClick={() => void save(file)}
                className='mt-5 h-10 rounded-full bg-[#a8c7fa] px-5 text-[14px] font-medium text-[#062e6f]'
              >
                Download
              </button>
            </div>
          )}
        </div>
      </div>
    </Overlay>
  );
}

const TINT: Record<string, string> = {
  pdf: '#ea4335',
  zip: '#5f6368',
  csv: '#188038',
  xlsx: '#188038',
  docx: '#1a73e8',
  py: '#1a73e8',
  mp4: '#d93025'
};
export function FileBadge({ name, size = 20 }: { name: string; size?: number }): React.JSX.Element {
  const extension = extensionOf(name).slice(0, 4);
  return (
    <span
      className='grid shrink-0 place-items-center rounded-[4px] text-[8px] leading-none font-bold text-white uppercase'
      style={{ width: size * 1.2, height: size, background: TINT[extension] ?? '#0b57d0' }}
    >
      {extension || 'file'}
    </span>
  );
}

export function Attachments({ files: sent }: { files: EmailAttachment[] }): React.JSX.Element | null {
  const files = sent.map(asPdf);
  const [open, setOpen] = useState<EmailAttachment | null>(null);
  if (!files.length) return null;
  return (
    <div className='mt-5'>
      <p className={cn('mb-2.5 text-[13px]', QUIET)}>
        {files.length} {files.length === 1 ? 'Attachment' : 'Attachments'}
        {files.length > 1 && (
          <button
            type='button'
            className={cn('ml-3 font-medium', LINK)}
            onClick={() => files.reduce((before, file) => before.then(() => save(file)), Promise.resolve())}
          >
            Download all
          </button>
        )}
      </p>
      <ul className='grid grid-cols-2 gap-2.5 @2xl:flex @2xl:flex-wrap'>
        {files.map((file) => (
          <li
            key={file.id}
            className='relative overflow-hidden rounded-xl border border-[#c4c7c5] bg-white @2xl:w-[200px] dark:border-[#444746] dark:bg-[#1e1f20]'
          >
            <button
              type='button'
              onClick={() => setOpen(file)}
              className={cn('block w-full text-left', HOVER)}
              aria-label={`Preview ${file.name}`}
            >
              <span className='grid h-24 place-items-center overflow-hidden bg-[#f0f4f9] dark:bg-[#282a2c]'>
                {file.mime.startsWith('image/') ? (
                  <Media item={mediaOf(file)} className='h-24 w-full object-cover' />
                ) : (
                  <FileBadge name={file.name} size={34} />
                )}
              </span>
              <span className='flex items-center gap-2 py-2.5 pr-11 pl-3'>
                <span className='min-w-0'>
                  <span className='block truncate text-[13px] font-medium'>{file.name}</span>
                  <span className={cn('block text-[12px]', QUIET)}>{bytes(file.sizeBytes)}</span>
                </span>
              </span>
            </button>
            <IconButton
              label={`Download ${file.name}`}
              size={36}
              className={cn('absolute right-1 bottom-2', QUIET)}
              onClick={() => void save(file)}
            >
              <Download size={18} />
            </IconButton>
          </li>
        ))}
      </ul>
      {open && <Viewer file={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
