import { memo, useState } from 'react';
import cn from 'clsx';
import { openUrl } from '@/os/api';
import { HtmlFrame } from '@/ui/html-frame';
import { Markdown } from '@/ui/markdown';
import { SafeSvg } from '@/ui/safe-svg';
import { FilePickButton } from './upload';
import { parseAnsi } from '../engine/ansi';
import { bestMime } from '../engine/outputs';
import { FIELD, FOCUS, Pill } from './parts';
import { useKernel, useNotebook } from './context';
import type { CSSProperties, MouseEvent } from 'react';
import type { CellRun } from '../engine/document';
import type { CellOutput, MimeBundle } from '../engine/nbformat';

const ANSI = {
  light: [
    '#3e424d',
    '#e75c58',
    '#00a250',
    '#ddb62b',
    '#208ffb',
    '#d160c4',
    '#60c6c8',
    '#c5c1b4',
    '#282c36',
    '#b22b31',
    '#007427',
    '#b27d12',
    '#0065ca',
    '#a03196',
    '#258f8f',
    '#a1a6b2'
  ],
  dark: [
    '#8e918f',
    '#f2867f',
    '#6dd58c',
    '#e6c65c',
    '#7cacf8',
    '#e39bdb',
    '#6fd0d2',
    '#e3e3e3',
    '#a8a8a8',
    '#ff9a94',
    '#8ce5a6',
    '#f0d87a',
    '#a8c7fa',
    '#efb4e8',
    '#8fe0e2',
    '#ffffff'
  ]
};
export const plainAnsi = (text: string): string =>
  parseAnsi(text)
    .map((span) => span.text)
    .join('');

/** Addresses in what programs print can be opened. */
const URL_PATTERN = /(https?:\/\/[^\s'"<>)\]]+[^\s'"<>)\].,;:])/;

const Ansi = memo(function Ansi({ text, theme }: { text: string; theme: 'light' | 'dark' }) {
  const colour = (value: number | string | undefined): string | undefined =>
    typeof value === 'number' ? ANSI[theme][value] : value;
  return (
    <>
      {parseAnsi(text).map((span, i) => {
        const style: CSSProperties = {
          // IPython marks the failing part in yellow; what is yellow itself would vanish on it.
          color: span.background !== undefined ? '#1f1f1f' : colour(span.color),
          background: colour(span.background),
          fontWeight: span.bold ? 700 : undefined,
          fontStyle: span.italic ? 'italic' : undefined,
          textDecoration: span.underline ? 'underline' : undefined,
          opacity: span.dim ? 0.7 : undefined
        };
        const parts = span.text.split(URL_PATTERN);
        const content =
          parts.length === 1
            ? span.text
            : parts.map((part, n) =>
                n % 2 ? (
                  <a
                    key={n}
                    href={part}
                    className='text-(--c-link) underline'
                    onClick={(event) => open(event, part)}
                  >
                    {part}
                  </a>
                ) : (
                  part
                )
              );
        return Object.values(style).some(Boolean) ? (
          <span key={i} style={style}>
            {content}
          </span>
        ) : (
          <span key={i}>{content}</span>
        );
      })}
    </>
  );
});

const open = (event: MouseEvent, url: string): void => {
  event.preventDefault();
  openUrl(url);
};

/** How Colab draws pandas tables and other HTML of a cell. */
const frameCss = (theme: 'light' | 'dark'): string => `
  :root{color-scheme:${theme}}
  body{margin:0;font:14px 'Roboto Mono','Droid Sans Mono',monospace;color:${theme === 'dark' ? '#e3e3e3' : '#1f1f1f'};background:transparent}
  a{color:${theme === 'dark' ? '#a8c7fa' : '#0b57d0'}}
  table.dataframe,.dataframe,table{border-collapse:collapse;border:0;font:13px Roboto,'Google Sans',Arial,sans-serif}
  .dataframe th,.dataframe td,table th,table td{padding:6px 10px;border:0;text-align:right;white-space:nowrap}
  .dataframe thead th,table thead th{border-bottom:1px solid ${theme === 'dark' ? '#5c5f5e' : '#c4c7c5'};font-weight:600}
  .dataframe tbody tr:nth-child(odd),table tbody tr:nth-child(odd){background:${theme === 'dark' ? 'rgb(255 255 255/.04)' : '#f7f8fa'}}
  .dataframe tbody tr:hover,table tbody tr:hover{background:${theme === 'dark' ? 'rgb(168 199 250/.14)' : '#e8f0fe'}}
  table caption{caption-side:top;padding:4px;color:inherit}
  progress{accent-color:#0b57d0}
  p{margin:6px 0;font:13px Roboto,Arial,sans-serif}
  html{overflow-x:auto}`;

function Bundle({ data, theme }: { data: MimeBundle; theme: 'light' | 'dark' }): React.JSX.Element | null {
  const mime = bestMime(data);
  if (!mime) return null;
  const value = data[mime];
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  if (mime === 'text/html')
    return (
      <HtmlFrame
        html={text}
        title='Output'
        autoHeight
        scripts={/<script|<[^>]+\son\w+\s*=/i.test(text)}
        css={frameCss(theme)}
        className='block w-full border-0'
      />
    );
  if (mime === 'image/svg+xml')
    return <SafeSvg svg={text} alt='Output of the cell' className='max-w-full bg-white' />;
  if (mime.startsWith('image/'))
    return (
      <img
        src={`data:${mime};base64,${text.replace(/\s/g, '')}`}
        alt={String(data['text/plain'] ?? 'Output image')}
        className='max-w-full bg-white'
      />
    );
  if (mime === 'text/markdown') return <Markdown text={text} codeTheme={theme} />;
  return (
    <pre className='font-mono text-sm leading-[19px] whitespace-pre-wrap [overflow-wrap:anywhere]'>
      <Ansi
        text={mime === 'text/latex' ? text.replace(/^\$+\\displaystyle\s*|\$+$/g, '') : text}
        theme={theme}
      />
    </pre>
  );
}

function ErrorOutput({ output, cellId }: { output: Extract<CellOutput, { kind: 'error' }>; cellId: string }) {
  const { theme, view } = useNotebook();
  const summary = `${output.ename}: ${output.evalue}`;
  return (
    <div className='rounded border border-(--c-error)/25 bg-(--c-error-bg) p-2'>
      <pre className='overflow-x-auto font-mono text-sm leading-[19px] whitespace-pre'>
        <Ansi text={output.traceback || summary} theme={theme} />
      </pre>
      {output.ename !== 'KeyboardInterrupt' && (
        <Pill
          tone='tonal'
          className='mt-3 mb-1 h-8 px-4'
          onClick={() =>
            view.set({ right: 'gemini', ask: { cellId, text: `Please explain this error:\n\n${summary}` } })
          }
        >
          Explain error
        </Pill>
      )}
    </div>
  );
}

function Question({ run }: { run: CellRun }): React.JSX.Element | null {
  const [text, setText] = useState('');
  const { asking } = run;
  if (!asking) return null;
  return (
    <form
      className='flex items-center gap-1 font-mono text-sm'
      onSubmit={(event) => {
        event.preventDefault();
        asking.answer(text);
        setText('');
      }}
    >
      <label className='shrink-0 whitespace-pre-wrap' htmlFor='colab-stdin'>
        {asking.prompt}
      </label>
      <input
        id='colab-stdin'
        autoFocus
        autoComplete='off'
        spellCheck={false}
        type={asking.secret ? 'password' : 'text'}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={cn(FIELD, 'h-8 max-w-md font-mono')}
      />
    </form>
  );
}

function Upload({ cellId }: { cellId: string }): React.JSX.Element | null {
  const question = useKernel((s) => s.question);
  if (question?.kind !== 'upload' || question.cellId !== cellId) return null;
  return (
    <div className='flex flex-wrap items-center gap-2 text-sm'>
      <FilePickButton
        multiple={question.detail !== 'single'}
        onFiles={(files) => question.answer(files)}
        className={cn('rounded border border-(--c-line) bg-(--c-bar) px-3 py-1', FOCUS)}
      >
        Choose files
      </FilePickButton>
      <span className='text-(--c-quiet)'>No file chosen</span>
      <Pill tone='text' className='h-8' onClick={() => question.answer(null)}>
        Cancel upload
      </Pill>
    </div>
  );
}

const TALL = 640;

/** Everything a cell has shown, oldest first. */
export const Outputs = memo(function Outputs({
  cellId,
  outputs,
  run
}: {
  cellId: string;
  outputs: CellOutput[];
  run?: CellRun;
}): React.JSX.Element {
  const { theme } = useNotebook();
  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      {outputs.map((output, i) =>
        output.kind === 'stream' ? (
          <Stream key={i} text={output.text} error={output.name === 'stderr'} />
        ) : output.kind === 'error' ? (
          <ErrorOutput key={i} output={output} cellId={cellId} />
        ) : (
          <div key={i} className='min-w-0 overflow-x-auto'>
            <Bundle data={output.data} theme={theme} />
          </div>
        )
      )}
      <Upload cellId={cellId} />
      {run && <Question run={run} />}
    </div>
  );
});

/** Long logs scroll inside the cell and follow their end until somebody scrolls up. */
function Stream({ text, error }: { text: string; error: boolean }): React.JSX.Element {
  const { theme } = useNotebook();
  const [follow, setFollow] = useState(true);
  return (
    <pre
      ref={(node) => {
        if (node && follow) node.scrollTop = node.scrollHeight;
      }}
      onScroll={({ currentTarget: node }) =>
        setFollow(node.scrollTop + node.clientHeight >= node.scrollHeight - 24)
      }
      style={{ maxHeight: TALL }}
      className={cn(
        'overflow-auto font-mono text-sm leading-[19px] whitespace-pre-wrap [overflow-wrap:anywhere]',
        error && 'bg-(--c-error-bg) px-1'
      )}
    >
      <Ansi text={text.replace(/\r$/, '')} theme={theme} />
    </pre>
  );
}
