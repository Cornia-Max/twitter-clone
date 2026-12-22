import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { Check, Copy } from 'lucide-react';
import { os } from '@/os/api';
import { toLanguage } from './code-language';
import { codeColour, codePalette } from './code-theme';
import type { CSSProperties } from 'react';
import type { CodeTheme } from './code-theme';
import type { Token } from './highlight';

interface CodeBlockProps {
  code: string;
  /** A fence name ('py', 'bash') or language; see `languageOf(path)` for files. */
  language?: string;
  /** Follows the device theme by default. */
  theme?: CodeTheme;
  className?: string;
  style?: CSSProperties;
  lineNumbers?: boolean;
  wrap?: boolean;
  /** A copy button in the corner. */
  copy?: boolean;
}

const TOO_LONG = 400_000;
type Styles = Record<string, string>[];

/** Copies and shows a tick for a moment. */
export function CopyButton({
  text,
  className,
  label = 'Copy',
  size = 16
}: {
  text: string | (() => string);
  className?: string;
  label?: string;
  size?: number;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type='button'
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        void copyText(typeof text === 'function' ? text() : text).then(setCopied);
      }}
    >
      {copied ? <Check size={size} /> : <Copy size={size} />}
    </button>
  );
}

/** True when the clipboard took it. Falls back for browsers that refuse the async API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text });
    area.style.cssText = 'position:absolute;opacity:0;top:0';
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }
}

/** A static, highlighted snippet. Shows plain text at once and colours it as soon as the grammar is there. */
export function CodeBlock({
  code,
  language,
  theme,
  className,
  style,
  lineNumbers,
  wrap,
  copy
}: CodeBlockProps): React.JSX.Element {
  const device = os.use((s) => s.theme);
  const [result, setResult] = useState<{ code: string; lines: Token[][]; styles: Styles }>();
  const text = code.endsWith('\n') ? code.slice(0, -1) : code;
  const grammar = toLanguage(language);

  useEffect(() => {
    if (grammar === 'text' || text.length > TOO_LONG) return;
    let alive = true;
    void Promise.all([import('./highlight'), import('./code-tags')])
      .then(async ([{ highlight }, { TOKENS }]) => {
        const lines = await highlight(text, grammar);
        if (alive && lines) setResult({ code: text, lines, styles: TOKENS.map((token) => token.style) });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [text, grammar]);

  const content = useMemo(() => {
    const lines = result?.code === text ? result.lines : null;
    if (!lines && !lineNumbers) return text;
    const plain = lines ?? text.split('\n').map((line): Token[] => [[line, -1]]);
    return plain.map((tokens, i) => (
      <span key={i} className={cn(lineNumbers && 'grid grid-cols-[auto_1fr]')}>
        {lineNumbers && (
          <span
            aria-hidden
            className='mr-4 inline-block text-right select-none'
            style={{ color: codeColour('gutter'), minWidth: `${String(plain.length).length}ch` }}
          >
            {i + 1}
          </span>
        )}
        <span>
          {tokens.map(([part, token], j) =>
            token < 0 || !result ? (
              part
            ) : (
              <span key={j} style={result.styles[token]}>
                {part}
              </span>
            )
          )}
          {i < plain.length - 1 && '\n'}
        </span>
      </span>
    ));
  }, [result, text, lineNumbers]);

  const block = (
    <pre
      className={cn(
        'thin-scrollbar min-w-0 max-w-full overflow-x-auto p-4 font-mono text-[13px] leading-[1.55]',
        wrap ? 'break-words whitespace-pre-wrap' : 'whitespace-pre',
        className
      )}
      style={{
        ...codePalette(theme ?? device),
        background: codeColour('bg'),
        color: codeColour('fg'),
        tabSize: 4,
        fontVariantLigatures: 'none',
        ...style
      }}
    >
      <code>{content}</code>
    </pre>
  );
  if (!copy) return block;
  return (
    <div className='group/code relative min-w-0'>
      {block}
      <CopyButton
        text={code}
        label='Copy code'
        className='absolute top-2 right-2 grid size-8 place-items-center rounded-md border border-neutral-500/30 bg-white/80 text-neutral-700 opacity-0 backdrop-blur-sm group-focus-within/code:opacity-100 group-hover/code:opacity-100 focus-visible:opacity-100 dark:bg-neutral-800/80 dark:text-neutral-200 pointer-coarse:opacity-100'
      />
    </div>
  );
}
