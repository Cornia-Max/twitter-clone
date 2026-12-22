import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { openApp, toast } from '@/os/api';
import { frameName } from '@/contracts/mirror';
import { changesOn, editsOf, inventedOwner, noteForward, pageAt, placeOf, useSite } from '@/world/sites';
import { Changed } from './live-page/changed';
import { PlainPage } from './live-page/plain-page';
import { Unreachable, Waiting } from './live-page/waiting';
import type { Ref } from 'react';
import type { InventedPage, PageEdit } from '@/contracts/sites';
import type { PageCommand, PageMessage } from '@/contracts/mirror';

export interface LivePageHandle {
  send: (command: PageCommand) => void;
}

interface LivePageProps {
  url: string;
  theme?: 'dark' | 'light';
  /** Starts with the real page untouched. */
  original?: boolean;
  onMessage?: (message: PageMessage) => void;
  className?: string;
  ref?: Ref<LivePageHandle>;
}

/**
 * A website as it looks in this world: the mirrored real page with whatever its owner changed here laid over it, a page
 * that exists only here, or a site of somebody who exists only here. A mark in the corner says so and leads back to the
 * real page.
 */
export function LivePage({ className, ...props }: LivePageProps): React.JSX.Element {
  const { host } = placeOf(props.url);
  const [choice, setChoice] = useState<{ host: string; untouched: boolean }>();
  const untouched = choice?.host === host ? choice.untouched : (props.original ?? false);
  return (
    <div className={className}>
      <div className='relative size-full overflow-hidden @container'>
        <View
          key={`${props.url} ${untouched && inventedOwner(host) ? 'real' : ''}`}
          {...props}
          untouched={untouched}
          onToggle={(next) => setChoice({ host, untouched: next })}
        />
      </div>
    </div>
  );
}

/** Of the edits that make a page out of a real article, how many may fail before it is no longer that page. */
const TOLERANCE = 0.25;

const openContact = (url: string): void => {
  const [address, query] = url.replace(/^\w+:/, '').split('?');
  const to = decodeURIComponent(address);
  if (url.startsWith('tel:')) return openApp('phone', `/dial?number=${encodeURIComponent(to)}`);
  if (url.startsWith('sms:')) return openApp('messages', `/new?to=${encodeURIComponent(to)}`);
  const fields = new URLSearchParams(query);
  fields.set('to', to);
  openApp('gmail', `/compose?${fields}`);
};

function View({
  url,
  theme,
  onMessage,
  untouched,
  onToggle,
  ref
}: Omit<LivePageProps, 'className' | 'original'> & {
  untouched: boolean;
  onToggle: (untouched: boolean) => void;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  const [landed, setLanded] = useState(url);
  const [failed, setFailed] = useState(false);
  const { host } = placeOf(url);
  const invented = !untouched && !!inventedOwner(host);
  const { page: own, changes: asked } = useSite(url);
  const { changes: there } = useSite(landed);
  const changes = useMemo(
    () =>
      [...asked, ...there.filter(({ id }) => !asked.some((one) => one.id === id))].sort(
        (a, b) => a.at - b.at
      ),
    [asked, there]
  );
  const added = invented ? undefined : own;
  // The real page cannot be shown: what its owner says here stands in for it.
  const instead =
    failed && !untouched ? pageAt(changes.findLast(({ pageUrl }) => pageUrl)?.pageUrl ?? '') : undefined;
  const shown = added ?? instead;
  const [plain, setPlain] = useState(false);
  const site = useInvented(invented ? url : undefined);

  const edits = useMemo(
    (): PageEdit[] =>
      added
        ? (added.edits ?? []).map((edit) => ({ ...edit, group: 'page' }))
        : untouched
          ? []
          : editsOf(changes),
    [added, untouched, changes]
  );
  const template = added && !plain ? added.templateUrl : undefined;
  const source = invented
    ? undefined
    : added
      ? template && mirror.pageUrl(template, { theme })
      : mirror.pageUrl(url, { theme });
  // The first edits travel with the frame; the page carries out later ones when they are sent.
  const [name] = useState(() => frameName(edits));
  const [ready, setReady] = useState(false);
  const laid = useRef(edits);

  const send = useCallback(
    (command: PageCommand) => frame.current?.contentWindow?.postMessage(command, '*'),
    []
  );
  useImperativeHandle(ref, () => ({ send }));

  useEffect(() => {
    if (!ready || laid.current === edits) return;
    laid.current = edits;
    send({ type: 'mirror:edit', edits });
  }, [edits, ready, send]);

  const listener = useRef(onMessage);
  useEffect(() => void (listener.current = onMessage));
  const navigate = useCallback((to: string) => {
    if (/^(mailto|tel|sms):/i.test(to)) openContact(to);
    else listener.current?.({ type: 'mirror:navigate', url: to, newTab: false });
  }, []);

  const isPlain = shown && (instead ? true : !source);
  const plainTitle = isPlain ? shown.title : undefined;
  useEffect(() => {
    if (plainTitle !== undefined) listener.current?.({ type: 'mirror:loaded', url, title: plainTitle });
  }, [plainTitle, url]);
  const problem = site?.error;
  useEffect(() => {
    if (problem) listener.current?.({ type: 'mirror:loaded', url, title: host, error: 'empty' });
  }, [problem, url, host]);

  useEffect(() => {
    const receive = (event: MessageEvent): void => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = event.data as PageMessage | undefined;
      if (typeof message?.type !== 'string' || !message.type.startsWith('mirror:')) return;
      switch (message.type) {
        case 'mirror:loaded':
          if (added) {
            if (message.error) return setPlain(true);
            setReady(true);
            return listener.current?.({ ...message, url: added.url, title: added.title });
          }
          if (message.error) {
            // Decided before anybody hears of the error: a stand-in is no error.
            const standIn = !untouched && changesOn(url).some(({ pageUrl }) => pageUrl && pageAt(pageUrl));
            setFailed(true);
            if (standIn) return;
          } else if (!invented) {
            noteForward(url, message.url);
            setLanded(message.url);
          }
          setReady(true);
          break;
        case 'mirror:edited': {
          const { results } = message;
          if (added) {
            const lost = results.filter(({ ok }) => !ok).length;
            if (results.length && lost > results.length * TOLERANCE) setPlain(true);
            return;
          }
          for (const id of new Set(results.map(({ group }) => group)))
            if (id && results.every(({ group, ok }) => group !== id || !ok))
              bus.emit('site.outdated', { changeId: id });
          return;
        }
        case 'mirror:inspected':
          return;
        case 'mirror:form':
          if (tryService('sites')?.submitForm(message.url, message.fields))
            send({ type: 'mirror:formDone', text: 'Thank you. Your message has been sent.' });
          else toast('Sign in to Gmail first, so that they can answer you');
          return;
        case 'mirror:navigate':
          if (/^(mailto|tel|sms):/i.test(message.url)) return openContact(message.url);
      }
      listener.current?.(message);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [added, invented, untouched, url, send]);

  const real = !!inventedOwner(host) || (!own && changes.length > 0);
  const kind = inventedOwner(host) ? 'invented' : own ? 'added' : 'changed';
  const marked = kind !== 'changed' || changes.length > 0;
  const document = site?.page?.html;
  const waiting = invented && !document;

  return (
    <>
      {invented && site?.error ? (
        <Unreachable host={host} error={site.error} onRetry={site.retry} />
      ) : waiting ? (
        <Waiting host={host} />
      ) : isPlain ? (
        <PlainPage page={shown} onNavigate={navigate} />
      ) : (
        <iframe
          ref={frame}
          title={url}
          name={name}
          {...(document ? { srcDoc: document } : { src: source })}
          sandbox='allow-scripts'
          referrerPolicy='no-referrer'
          className='block size-full border-0'
        />
      )}
      {marked && !waiting && (
        <Changed
          kind={kind}
          url={url}
          changes={changes}
          page={own}
          untouched={untouched}
          onToggle={real ? onToggle : undefined}
          onNavigate={navigate}
        />
      )}
    </>
  );
}

interface Visit {
  page?: InventedPage;
  error?: unknown;
  retry: () => void;
}

/** A page of an invented site; the first visitor waits until it has been written. */
function useInvented(url: string | undefined): Visit | undefined {
  const [state, setState] = useState<{ page?: InventedPage; error?: unknown }>({});
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!url) return;
    let current = true;
    const visiting =
      tryService('sites')?.visit(url) ?? Promise.reject(new Error('nobody serves invented sites'));
    visiting.then(
      (page) => current && setState(page ? { page } : { error: new Error('not found') }),
      (error: unknown) => current && setState({ error })
    );
    return () => void (current = false);
  }, [url, turn]);
  if (!url) return undefined;
  return {
    ...state,
    retry: () => {
      setState({});
      setTurn((n) => n + 1);
    }
  };
}
