import { useEffect, useImperativeHandle, useRef } from 'react';
import { mirror } from '@/mirror';
import type { Ref } from 'react';
import type { PageCommand, PageMessage } from '@/contracts/mirror';

export interface LivePageHandle {
  send: (command: PageCommand) => void;
}

/**
 * A website as it looks in this world: the mirrored real page, with whatever its owner changed here laid over it, or a
 * page that exists only here. `original` shows the real page untouched.
 */
export function LivePage({
  url,
  theme,
  onMessage,
  className,
  ref
}: {
  url: string;
  theme?: 'dark' | 'light';
  original?: boolean;
  onMessage?: (message: PageMessage) => void;
  className?: string;
  ref?: Ref<LivePageHandle>;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  useImperativeHandle(ref, () => ({
    send: (command) => frame.current?.contentWindow?.postMessage(command, '*')
  }));

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = event.data as PageMessage | undefined;
      if (typeof message?.type === 'string' && message.type.startsWith('mirror:')) onMessage?.(message);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onMessage]);

  return (
    <iframe
      ref={frame}
      title={url}
      src={mirror.pageUrl(url, { theme })}
      sandbox='allow-scripts'
      referrerPolicy='no-referrer'
      className={className}
    />
  );
}
