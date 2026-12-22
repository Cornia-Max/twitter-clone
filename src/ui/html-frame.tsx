import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { openUrl } from '@/os/api';
import { frameDocument } from './frame-document';
import type { CSSProperties } from 'react';

interface HtmlFrameProps {
  /** A whole document or a fragment. */
  html: string;
  title: string;
  /** Grows with its content instead of scrolling inside (mails, notebook outputs, README embeds). */
  autoHeight?: boolean;
  /** Runs the document's own scripts. Off by default: then only our measuring snippet runs. */
  scripts?: boolean;
  /**
   * Gets `{ type: 'link', href }` for clicked links and whatever the document itself sends with
   * `parent.postMessage(data, '*')`. Return true for a link to say it was handled; otherwise it opens in Chrome.
   */
  onMessage?: (data: unknown) => unknown;
  /** Resolves relative links and assets. */
  baseUrl?: string;
  /** Hosts the document's scripts may fetch from (CSP connect-src). Nothing by default. */
  connect?: string;
  /** CSS added after the document's own, e.g. the host product's mail typography. */
  css?: string;
  minHeight?: number;
  className?: string;
  style?: CSSProperties;
}

/** Untrusted HTML in an opaque-origin sandbox: it cannot see this page, its storage, or navigate the window. */
export function HtmlFrame({
  html,
  title,
  autoHeight,
  scripts,
  onMessage,
  baseUrl,
  connect,
  css,
  minHeight = 0,
  className,
  style
}: HtmlFrameProps): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);
  const handler = useRef(onMessage);
  useEffect(() => {
    handler.current = onMessage;
  });
  const { srcDoc, token } = useMemo(
    () => frameDocument({ html, scripts, baseUrl, connect, css, autoHeight }),
    [html, scripts, baseUrl, connect, css, autoHeight]
  );

  useEffect(() => {
    const listen = (event: MessageEvent): void => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as {
        mirrorworld?: string;
        type?: string;
        height?: number;
        href?: string;
      } | null;
      if (data?.mirrorworld !== token) return void handler.current?.(event.data);
      if (data.type === 'height') setHeight(Math.min(200_000, Math.max(minHeight, Number(data.height) || 0)));
      else if (data.type === 'link' && typeof data.href === 'string') {
        if (handler.current?.({ type: 'link', href: data.href }) === true) return;
        if (/^https?:/i.test(data.href)) openUrl(data.href);
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [token, minHeight]);

  return (
    <iframe
      ref={frame}
      title={title}
      srcDoc={srcDoc}
      sandbox={scripts ? 'allow-scripts allow-forms allow-modals allow-pointer-lock' : 'allow-scripts'}
      referrerPolicy='no-referrer'
      allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      scrolling={autoHeight ? 'no' : undefined}
      className={cn('block w-full border-0', !autoHeight && 'h-full', className)}
      style={autoHeight ? { ...style, height } : style}
    />
  );
}
