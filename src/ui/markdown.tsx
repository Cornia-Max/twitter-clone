import { createElement, Fragment, memo, startTransition, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Info, Lightbulb, MessageSquareWarning, OctagonAlert, TriangleAlert } from 'lucide-react';
import { openUrl, os } from '@/os/api';
import { CodeBlock } from './code-block';
import styles from './markdown.module.css';
import { readLatex } from './latex';
import { parseMarkdown, safeStyle } from './markdown-parse';
import type { MathNode } from './latex';
import type { ComponentType, JSX, MouseEvent, ReactNode } from 'react';

export { slug, splitFrontmatter } from './markdown-parse';

type Tags = keyof JSX.IntrinsicElements;
/** Replacements by tag, as in react-markdown: `{ a: ({ href, children }) => … }`. Keep the object stable. */
export type MarkdownComponents = { [K in Tags]?: ComponentType<JSX.IntrinsicElements[K]> };

export interface MarkdownProps {
  text: string;
  /** Turns relative (and any other) addresses into absolute ones. Keep it stable, or wrap it in useCallback. */
  resolveUrl?: (url: string, kind: 'image' | 'link') => string;
  /** Called instead of opening Chrome; return false to let the link open there after all. */
  onLink?: (url: string) => boolean | void;
  className?: string;
  components?: MarkdownComponents;
  /** Colours of code blocks; follows the device theme by default. */
  codeTheme?: 'dark' | 'light';
}

interface Context {
  resolve: (url: string, kind: 'image' | 'link') => string;
  components: MarkdownComponents;
  dark: boolean;
  codeTheme?: 'dark' | 'light';
}

const ALERTS = {
  note: { title: 'Note', icon: Info, colour: '#0969da', dark: '#4493f8' },
  tip: { title: 'Tip', icon: Lightbulb, colour: '#1a7f37', dark: '#3fb950' },
  important: { title: 'Important', icon: MessageSquareWarning, colour: '#8250df', dark: '#ab7df8' },
  warning: { title: 'Warning', icon: TriangleAlert, colour: '#9a6700', dark: '#d29922' },
  caution: { title: 'Caution', icon: OctagonAlert, colour: '#cf222e', dark: '#f85149' }
};
const RENAMED: Record<string, string> = {
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  datetime: 'dateTime',
  valign: 'vAlign',
  playsinline: 'playsInline',
  autoplay: 'autoPlay'
};
const PLAIN =
  /^(align|width|height|title|alt|start|reversed|colspan|rowspan|valign|datetime|open|controls|loop|muted|autoplay|playsinline|lang|dir|cite|value|scope|aria-label)$/;
const BOOLEAN = /^(reversed|open|controls|loop|muted|autoplay|playsinline)$/;
const VOID = /^(img|br|hr|input|wbr|col|source)$/;
/** Elements that may not contain whitespace text nodes in React's eyes. */
const STRICT = /^(table|thead|tbody|tfoot|tr|colgroup)$/;

const isExternal = (url: string): boolean => /^(https?:|\/\/)/i.test(url);
const anchorId = (id: string): string => `md-${id}`;

function attributes(element: Element, context: Context): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const { name, value } of element.attributes) {
    if (PLAIN.test(name)) props[RENAMED[name] ?? name] = BOOLEAN.test(name) ? true : value;
    else if (name === 'style') props.style = safeStyle(value);
    else if (name === 'id' || (name === 'name' && element.localName === 'a')) props.id = anchorId(value);
    else if (name === 'src' || name === 'poster') props[name] = context.resolve(value, 'image');
    else if (name === 'href') props.href = value.startsWith('#') ? value : context.resolve(value, 'link');
  }
  return props;
}

function children(element: Element, context: Context, from = 0, to = Infinity): ReactNode[] {
  const out: ReactNode[] = [];
  element.childNodes.forEach((node, i) => {
    if (i < from || i >= to) return;
    if (node.nodeType === Node.TEXT_NODE) {
      if (!STRICT.test(element.localName) || node.textContent?.trim()) out.push(node.textContent);
    } else if (node.nodeType === Node.ELEMENT_NODE) out.push(render(node as Element, i, context));
  });
  return out;
}

/** GitHub-style `<picture>`: the source for the current theme, as one <img>. */
function pictureSource(element: Element, dark: boolean): string | null {
  for (const source of element.querySelectorAll('source')) {
    const media = source.getAttribute('media') ?? '';
    const scheme = /prefers-color-scheme:\s*(dark|light)/.exec(media)?.[1];
    const first = source.getAttribute('srcset')?.trim().split(/\s+/)[0].replace(/,$/, '');
    if (first && scheme && (scheme === 'dark') === dark) return first;
  }
  return null;
}

const setMath = (
  { tag, attributes: { class: name, ...rest } = {}, children: inside }: MathNode,
  key?: number
): ReactNode =>
  createElement(
    tag,
    { key, ...rest, ...(name && { className: styles[`math-${name}`] }) },
    ...(typeof inside === 'string' ? [inside] : inside.map(setMath))
  );

const Formula = memo(({ source }: { source: string }): React.JSX.Element => {
  const tree = useMemo(() => readLatex(source), [source]);
  return (
    <span className={tree.attributes?.display ? styles.formula : styles.math} title={source}>
      {setMath(tree)}
    </span>
  );
});
Formula.displayName = 'Formula';

function render(element: Element, key: number, context: Context): ReactNode {
  const tag = element.localName;
  const { components } = context;

  if (tag === 'pre') {
    const code = element.firstElementChild?.localName === 'code' ? element.firstElementChild : null;
    if (!components.pre && !components.code) {
      const language = /language-(\S+)/.exec(code?.getAttribute('class') ?? '')?.[1];
      return (
        <CodeBlock
          key={key}
          code={element.textContent ?? ''}
          language={language}
          theme={context.codeTheme}
          className={
            context.codeTheme ? undefined : '[--code-bg:color-mix(in_srgb,currentColor_7%,transparent)]'
          }
          copy
        />
      );
    }
  }
  if (tag === 'picture') {
    const image = element.querySelector('img');
    if (!image) return null;
    const themed = pictureSource(element, context.dark);
    if (themed) image.setAttribute('src', themed);
    return render(image, key, context);
  }
  if (
    tag === 'source' &&
    element.parentElement?.localName !== 'video' &&
    element.parentElement?.localName !== 'audio'
  )
    return null;
  if (tag === 'input') {
    const checked = element.hasAttribute('checked');
    return element.getAttribute('type') === 'checkbox' ? (
      <input
        key={key}
        type='checkbox'
        checked={checked}
        readOnly
        disabled
        aria-label={checked ? 'Done' : 'To do'}
      />
    ) : null;
  }

  const props = attributes(element, context);
  const kids = VOID.test(tag) ? undefined : children(element, context);
  if (element.hasAttribute('data-math')) return <Formula key={key} source={element.textContent ?? ''} />;
  if (element.hasAttribute('data-footnotes'))
    return (
      <section key={key} className={styles.footnotes}>
        {kids}
      </section>
    );
  const alert = ALERTS[element.getAttribute('data-alert') as keyof typeof ALERTS];
  if (alert)
    return (
      <div
        key={key}
        className={styles.alert}
        style={{ '--alert': context.dark ? alert.dark : alert.colour } as React.CSSProperties}
      >
        <p className={styles.alertTitle}>
          <alert.icon size={16} aria-hidden /> {alert.title}
        </p>
        {kids}
      </div>
    );

  const Custom = components[tag as Tags] as ComponentType<Record<string, unknown>> | undefined;
  if (tag === 'code') {
    const language = /language-\S+/.exec(element.getAttribute('class') ?? '')?.[0];
    if (language) props.className = language;
  }
  if (tag === 'img') {
    if (!Custom && !/^(https?:|\/\/|data:image\/|blob:|vfs:)/i.test(String(props.src ?? '')))
      return <Fragment key={key}>{props.alt as string}</Fragment>;
    Object.assign(props, {
      loading: 'lazy',
      decoding: 'async',
      referrerPolicy: 'no-referrer',
      draggable: false
    });
  }
  if (tag === 'a') Object.assign(props, { rel: 'noopener noreferrer nofollow' });
  if ((tag === 'video' || tag === 'audio') && !props.controls && !props.autoPlay) props.controls = true;
  if (props.autoPlay) props.muted = true;

  const node = createElement(Custom ?? tag, { key, ...props }, ...(kids ?? []));
  return tag === 'table' && !Custom ? (
    <div key={key} className={styles.scroll}>
      {node}
    </div>
  ) : (
    node
  );
}

/** Nodes shown at once; the rest of a long document follows without blocking the first screen. */
const FIRST = 120;

const hasShortcode = (text: string): boolean => /:[a-z][a-z0-9_+-]+:/.test(text);

/** `:rocket:` → 🚀, fetched only when a text uses them. */
function useShortcodes(text: string): string {
  const [table, setTable] = useState<Map<string, string>>();
  const wanted = hasShortcode(text);
  useEffect(() => {
    if (!wanted || table) return;
    let alive = true;
    void import('./emoji-data')
      .then((m) => m.loadShortcodes())
      .then(
        (map) => alive && setTable(map),
        () => undefined
      );
    return () => {
      alive = false;
    };
  }, [wanted, table]);
  return useMemo(
    () =>
      table && wanted
        ? // Leaves code alone: only text outside of fences and backticks is touched.
          text
            .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
            .map((part, i) =>
              i % 2
                ? part
                : part.replace(/:([a-z][a-z0-9_+-]+):/g, (all, name: string) => table.get(name) ?? all)
            )
            .join('')
        : text,
    [text, table, wanted]
  );
}

function MarkdownView({
  text,
  resolveUrl,
  onLink,
  className,
  components,
  codeTheme
}: MarkdownProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const dark = os.use((s) => s.theme) === 'dark';
  const source = useShortcodes(text);
  const [complete, setComplete] = useState(false);
  const tree = useMemo(() => (typeof window === 'undefined' ? null : parseMarkdown(source)), [source]);
  const [head, tail] = useMemo(() => {
    if (!tree) return [null, null];
    const context: Context = {
      resolve: resolveUrl ?? ((url) => url),
      components: components ?? {},
      dark,
      codeTheme
    };
    return [children(tree, context, 0, FIRST), complete && children(tree, context, FIRST)];
  }, [tree, resolveUrl, components, dark, codeTheme, complete]);
  useEffect(() => startTransition(() => setComplete(true)), []);

  const follow = (event: MouseEvent): void => {
    const link = (event.target as Element).closest('a');
    const href = link?.getAttribute('href');
    if (!href || !root.current?.contains(link) || event.defaultPrevented) return;
    event.preventDefault();
    if (href.startsWith('#')) {
      const id = anchorId(decodeURIComponent(href.slice(1)));
      root.current
        .querySelector(`[id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (onLink && onLink(href) !== false) return;
    else if (isExternal(href)) openUrl(href.startsWith('//') ? `https:${href}` : href);
  };

  return (
    <div ref={root} className={cn(styles.markdown, className)} onClick={follow}>
      {head}
      {tail}
    </div>
  );
}

/** GitHub-flavoured markdown with sanitised HTML, highlighted code, alerts, footnotes and emoji shortcodes. */
export const Markdown = memo(MarkdownView);
