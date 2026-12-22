import cn from 'clsx';
import { FILE_ICONS } from './file-icon-paths';
import { Icon } from './icon';
import type { CodiconName } from './icon';

type Mark = { path: keyof typeof FILE_ICONS } | { text: string } | { icon: CodiconName };
const BLUE = '#519aba';
const YELLOW = '#cbcb41';
const ORANGE = '#e37933';
const GREEN = '#8dc149';
const GREY = '#6d8086';
const PURPLE = '#a074c4';
const RED = '#cc3e44';

const text = (value: string): Mark => ({ text: value });
const BY_NAME: [RegExp, Mark, string][] = [
  [/^readme(\..+)?$/i, { icon: 'info' }, BLUE],
  [/^licen[cs]e(\..+)?$/i, { icon: 'law' }, YELLOW],
  [/^(dockerfile.*|\.dockerignore|docker-compose.*)$/i, { path: 'docker' }, BLUE],
  [/^\.git.*$/, { path: 'git' }, '#e24329'],
  [/^package(-lock)?\.json$/, { path: 'npm' }, RED],
  [/^next\.config\./, { path: 'next' }, GREY],
  [/^(vercel\.json|\.vercelignore)$/, { path: 'vercel' }, GREY],
  [/^(makefile|cmakelists\.txt)$/i, { icon: 'tools' }, ORANGE],
  [/^\.env/, { icon: 'gear' }, GREY],
  [/^requirements.*\.txt$/, { path: 'python' }, BLUE]
];
const BY_EXTENSION: Record<string, [Mark, string]> = {
  py: [{ path: 'python' }, BLUE],
  pyi: [{ path: 'python' }, BLUE],
  ipynb: [{ path: 'jupyter' }, ORANGE],
  js: [text('JS'), YELLOW],
  mjs: [text('JS'), YELLOW],
  cjs: [text('JS'), YELLOW],
  ts: [text('TS'), BLUE],
  mts: [text('TS'), BLUE],
  jsx: [{ path: 'react' }, BLUE],
  tsx: [{ path: 'react' }, BLUE],
  json: [text('{ }'), YELLOW],
  jsonl: [text('{ }'), YELLOW],
  webmanifest: [text('{ }'), YELLOW],
  html: [text('<>'), ORANGE],
  htm: [text('<>'), ORANGE],
  xml: [text('<>'), ORANGE],
  css: [text('#'), BLUE],
  scss: [text('#'), '#f55385'],
  md: [{ icon: 'arrow-down' }, BLUE],
  mdx: [{ icon: 'arrow-down' }, BLUE],
  sh: [{ icon: 'terminal-bash' }, GREEN],
  bash: [{ icon: 'terminal-bash' }, GREEN],
  yml: [text('!'), PURPLE],
  yaml: [text('!'), PURPLE],
  toml: [{ icon: 'gear' }, GREY],
  ini: [{ icon: 'gear' }, GREY],
  cfg: [{ icon: 'gear' }, GREY],
  rs: [{ path: 'rust' }, GREY],
  go: [{ path: 'go' }, BLUE],
  rb: [{ path: 'ruby' }, RED],
  php: [{ path: 'php' }, PURPLE],
  vue: [{ path: 'vue' }, GREEN],
  svelte: [{ path: 'svelte' }, RED],
  c: [text('C'), BLUE],
  h: [text('C'), PURPLE],
  cpp: [text('C+'), BLUE],
  cu: [text('C+'), GREEN],
  sql: [{ icon: 'database' }, '#f55385'],
  csv: [{ icon: 'table' }, GREEN],
  tsv: [{ icon: 'table' }, GREEN],
  parquet: [{ icon: 'database' }, GREY],
  lock: [{ icon: 'lock' }, GREY],
  log: [{ icon: 'output' }, GREY],
  zip: [{ icon: 'file-zip' }, GREY],
  gz: [{ icon: 'file-zip' }, GREY],
  pdf: [{ icon: 'file-pdf' }, RED],
  ...Object.fromEntries(
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'avif'].map((extension) => [
      extension,
      [{ icon: 'file-media' } as Mark, PURPLE]
    ])
  ),
  ...Object.fromEntries(
    ['mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg'].map((extension) => [
      extension,
      [{ icon: 'play-circle' } as Mark, PURPLE]
    ])
  )
};

/** The coloured mark in front of a file name, after the Seti icons. */
export function FileIcon({
  name,
  size = 16,
  className
}: {
  name: string;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const special = BY_NAME.find(([pattern]) => pattern.test(name));
  const [mark, color]: [Mark, string] = special
    ? [special[1], special[2]]
    : (BY_EXTENSION[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? [
        { icon: 'list-selection' },
        GREY
      ]);
  const box = { width: size, height: size, color };
  if ('icon' in mark)
    return (
      <span style={box} className={cn('grid shrink-0 place-items-center', className)}>
        <Icon name={mark.icon} size={size * 0.94} />
      </span>
    );
  if ('path' in mark)
    return (
      <svg
        viewBox='-3 -3 30 30'
        style={box}
        fill='currentColor'
        aria-hidden
        className={cn('shrink-0', className)}
      >
        <path d={FILE_ICONS[mark.path]} />
      </svg>
    );
  return (
    <span
      aria-hidden
      style={{ ...box, fontSize: size * (mark.text.length > 1 ? 0.62 : 0.9) }}
      className={cn(
        'grid shrink-0 place-items-center leading-none font-bold tracking-[-0.04em] whitespace-nowrap',
        className
      )}
    >
      {mark.text}
    </span>
  );
}
