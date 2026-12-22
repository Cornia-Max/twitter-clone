import { useEffect, useState } from 'react';
import cn from 'clsx';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { mirror, useMirror } from '@/mirror';
import { shortDate } from '@/ui/format';
import { HtmlFrame } from '@/ui/html-frame';
import { Spinner } from '@/ui/spinner';
import { Icon } from '../icon';
import { openTab } from '../../engine/browser';

export const LANGUAGES: Record<string, string> = {
  en: 'English',
  de: 'German',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  pl: 'Polish',
  tr: 'Turkish',
  ru: 'Russian',
  uk: 'Ukrainian',
  ar: 'Arabic',
  hi: 'Hindi',
  zh: 'Chinese',
  ja: 'Japanese',
  ko: 'Korean'
};

const LOOKS = {
  light: { paper: '#ffffff', ink: '#1f1f1f', soft: '#5f6368', link: '#0b57d0' },
  sepia: { paper: '#f7eedd', ink: '#40301f', soft: '#7a6650', link: '#8a4b12' },
  dark: { paper: '#1f1f1f', ink: '#e3e3e3', soft: '#9aa0a6', link: '#a8c7fa' }
} as const;
type Look = keyof typeof LOOKS;

const TRANSLATE = `You translate an article for a reader. Translate every paragraph faithfully and completely, keep names, numbers and quotations exact, add and leave out nothing. Return the paragraphs in the same order, separated by blank lines, and nothing else.`;

const translations = new Map<string, string>();

function useTranslation(
  url: string,
  text: string | undefined,
  to: string | undefined
): { text?: string; error?: string; busy: boolean } {
  const key = `${to} ${url}`;
  const [state, setState] = useState<{ key: string; text?: string; error?: string }>({ key: '' });
  useEffect(() => {
    if (!to || !text || translations.has(key)) return;
    const stop = new AbortController();
    brain
      .text({
        task: 'chrome.translate',
        lane: 'live',
        system: TRANSLATE,
        prompt: `Into ${LANGUAGES[to] ?? to}:\n<article>\n${text
          .slice(0, 9000)
          .split(/\n+/)
          .map(oneLine)
          .filter(Boolean)
          .join('\n\n')}\n</article>`,
        maxTokens: 6000,
        signal: stop.signal
      })
      .then((done) => {
        translations.set(key, done);
        setState({ key, text: done });
      })
      .catch((error: unknown) => {
        if (stop.signal.aborted) return;
        const problem = error instanceof BrainError ? error.message : 'Translation failed.';
        setState({ key, error: problem });
      });
    return () => stop.abort();
  }, [key, text, to, url]);
  const done = translations.get(key) ?? (state.key === key ? state.text : undefined);
  const error = state.key === key ? state.error : undefined;
  return { text: done, error, busy: !!to && !!text && !done && !error };
}

/** An article without anything around it. The text is the real one, unaltered; a translation says that it is one. */
export function Reader({
  tabId,
  url,
  dark,
  translateTo,
  onTitle,
  onOriginal,
  onClose
}: {
  tabId: string;
  url: string;
  dark: boolean;
  translateTo?: string;
  onTitle: (title: string) => void;
  onOriginal: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const { data, loading, reload } = useMirror(() => mirror.article(url), [url]);
  const [choice, setChoice] = useState<Look>();
  const [size, setSize] = useState(18);
  const [serif, setSerif] = useState(true);
  const translation = useTranslation(url, data?.text, translateTo);
  const look = choice ?? (dark ? 'dark' : 'light');
  const { paper, ink, soft, link } = LOOKS[look];
  const title = data?.title;
  useEffect(() => {
    if (title) onTitle(title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);

  const font = serif
    ? "Georgia, 'Times New Roman', serif"
    : "'Google Sans Flex Variable', system-ui, sans-serif";
  const css = `:root{color-scheme:${look === 'dark' ? 'dark' : 'light'}}html,body{background:${paper};margin:0}body{color:${ink};font:${size}px/1.6 ${font};overflow-wrap:anywhere}a{color:${link}}img,video,svg{max-width:100%;height:auto;border-radius:8px}figure{margin:1.2em 0}figcaption{color:${soft};font-size:.8em}h1,h2,h3{line-height:1.25}pre{overflow:auto;font-size:.85em}blockquote{margin:1em 0;padding-left:1em;border-left:3px solid ${soft}}table{border-collapse:collapse;display:block;overflow:auto}td,th{padding:.3em .6em;border:1px solid ${soft}55}`;

  return (
    <div className='flex h-full flex-col font-google' style={{ background: paper, color: ink }}>
      <div
        className='flex h-12 shrink-0 items-center gap-1 border-b px-2'
        style={{ borderColor: `${soft}40` }}
      >
        <span className='flex-1 px-2 text-sm font-medium'>Reading mode</span>
        <button
          aria-label='Smaller text'
          className='grid size-10 place-items-center rounded-full text-sm hover:bg-black/8'
          onClick={() => setSize(Math.max(14, size - 2))}
        >
          A
        </button>
        <button
          aria-label='Larger text'
          className='grid size-10 place-items-center rounded-full text-xl hover:bg-black/8'
          onClick={() => setSize(Math.min(30, size + 2))}
        >
          A
        </button>
        <button
          aria-label={serif ? 'Sans serif' : 'Serif'}
          className='grid size-10 place-items-center rounded-full text-base hover:bg-black/8'
          style={{ fontFamily: serif ? 'system-ui' : 'Georgia' }}
          onClick={() => setSerif(!serif)}
        >
          Ag
        </button>
        {(Object.keys(LOOKS) as Look[]).map((key) => (
          <button
            key={key}
            aria-label={`${key} background`}
            aria-pressed={look === key}
            onClick={() => setChoice(key)}
            className={cn('mx-0.5 size-6 rounded-full border', look === key ? 'ring-2 ring-[#0b57d0]' : '')}
            style={{ background: LOOKS[key].paper, borderColor: `${soft}80` }}
          />
        ))}
        <button
          aria-label='Close reading mode'
          className='grid size-10 place-items-center rounded-full hover:bg-black/8'
          onClick={onClose}
        >
          <Icon name='close' size={20} />
        </button>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {data ? (
          <article className='mx-auto w-full max-w-[680px] px-5 pt-7 pb-16' style={{ fontFamily: font }}>
            <p className='text-sm' style={{ color: soft }}>
              {data.site}
            </p>
            <h1 className='mt-2 text-[28px] leading-[1.2] font-bold text-balance'>{data.title}</h1>
            <p className='mt-3 mb-6 text-sm' style={{ color: soft }}>
              {[data.byline, data.publishedAt && shortDate(data.publishedAt)].filter(Boolean).join(' · ')}
            </p>
            {!translateTo ? (
              <HtmlFrame
                html={data.html}
                title={data.title}
                autoHeight
                baseUrl={data.url}
                css={css}
                onMessage={(message) => {
                  const href = (message as { type?: string; href?: string } | null)?.href;
                  if (!href) return false;
                  openTab(href, { openerId: tabId });
                  return true;
                }}
              />
            ) : (
              <>
                <div
                  className='mb-6 flex flex-wrap items-center gap-x-3 rounded-xl px-4 py-2.5 font-google text-sm'
                  style={{ background: `${soft}22` }}
                >
                  <span className='flex-1'>
                    Translated into {LANGUAGES[translateTo] ?? translateTo} by Claude. Not the original
                    wording.
                  </span>
                  <button className='py-1 font-medium' style={{ color: link }} onClick={onOriginal}>
                    Show original
                  </button>
                </div>
                {translation.busy && <Spinner size={28} />}
                {translation.error && <p>{translation.error}</p>}
                {translation.text?.split(/\n{2,}/).map((paragraph, i) => (
                  <p key={i} className='mb-[1em]' style={{ fontSize: size, lineHeight: 1.6 }}>
                    {paragraph}
                  </p>
                ))}
              </>
            )}
            <button
              className='mt-8 font-google text-sm font-medium'
              style={{ color: link }}
              onClick={onClose}
            >
              View the page as published
            </button>
          </article>
        ) : loading ? (
          <div className='grid h-60 place-items-center'>
            <Spinner size={32} />
          </div>
        ) : (
          <div data-unreachable className='mx-auto max-w-sm px-6 pt-20 text-center'>
            <p className='text-lg'>There is no article to read on this page.</p>
            <div className='mt-4 flex justify-center gap-4 text-sm font-medium' style={{ color: link }}>
              <button onClick={reload}>Try again</button>
              <button onClick={onClose}>Back to the page</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
