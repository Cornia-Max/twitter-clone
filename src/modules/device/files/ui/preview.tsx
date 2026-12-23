import { useEffect, useState } from 'react';
import cn from 'clsx';
import { basename, useTextFile, vfs } from '@/kernel/vfs';
import { CodeBlock } from '@/ui/code-block';
import { languageOf } from '@/ui/code-language';
import { bytes } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { AudioPlayer, Media, vfsUrl } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { Pdf } from '@/ui/pdf';
import { Empty } from '../../shared/kit';
import { isText } from '../ops';
import { cellsOf, rowsOf } from '../reading';
import type { VStat } from '@/kernel/vfs';
import type { FileRef } from '../ops';
import type { Cell } from '../reading';

const LONGEST_TEXT = 400_000;

function Text({ volume, path }: FileRef): React.JSX.Element | null {
  const text = useTextFile(volume, path);
  if (text === undefined) return null;
  if (text === null) return <Empty icon='error' title='This file no longer exists' />;
  if (!text) return <Empty icon='description' title='This file is empty' />;
  return (
    <div className='thin-scrollbar h-full overflow-auto bg-(--surface)'>
      <Shown path={path} text={text.slice(0, LONGEST_TEXT)} />
      {text.length > LONGEST_TEXT && (
        <p className='border-t border-(--hair) p-4 text-sm text-(--sub)'>
          The first {bytes(LONGEST_TEXT)} of {bytes(text.length)} are shown. Open it in an editor to see all
          of it.
        </p>
      )}
    </div>
  );
}

/** Text the way somebody wants to read it: a table, a page, a notebook, or code in its colours. */
function Shown({ path, text }: { path: string; text: string }): React.JSX.Element {
  const kind = path.split('.').pop()?.toLowerCase();
  if (kind === 'csv' || kind === 'tsv')
    return <Table rows={rowsOf(text, kind === 'tsv' ? '\t' : undefined)} />;
  if (kind === 'md' || kind === 'markdown')
    return (
      <div className='mx-auto max-w-3xl p-4 text-[15px]'>
        <Markdown text={text} />
      </div>
    );
  if (kind === 'ipynb') {
    const cells = cellsOf(text);
    if (cells) return <Notebook cells={cells} />;
  }
  const language = languageOf(path);
  if (language !== 'text')
    return (
      <CodeBlock
        code={text}
        language={language}
        lineNumbers
        copy
        className='min-h-full rounded-none! border-0! text-[13px] leading-5'
      />
    );
  return (
    <pre className='p-4 font-mono text-[13px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]'>
      {text}
    </pre>
  );
}

const MOST_ROWS = 1000;
function Table({ rows }: { rows: string[][] }): React.JSX.Element {
  const [head = [], ...body] = rows;
  return (
    <>
      <table className='min-w-full border-separate border-spacing-0 text-[13px] leading-5'>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th
                key={i}
                scope='col'
                className='sticky top-0 border-r border-b border-(--hair) bg-(--high) px-3 py-2 text-left font-medium whitespace-nowrap'
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.slice(0, MOST_ROWS).map((row, i) => (
            <tr key={i}>
              {head.map((_, j) => (
                <td
                  key={j}
                  className={cn(
                    'max-w-80 truncate border-r border-b border-(--hair) px-3 py-1.5 whitespace-nowrap',
                    /^-?[$€£]?[\d.,]+%?$/.test(row[j] ?? '') && 'text-right tabular-nums'
                  )}
                >
                  {row[j]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > MOST_ROWS && (
        <p className='p-4 text-sm text-(--sub)'>
          The first {MOST_ROWS.toLocaleString('en-US')} of {body.length.toLocaleString('en-US')} rows.
        </p>
      )}
    </>
  );
}

const Notebook = ({ cells }: { cells: Cell[] }): React.JSX.Element => (
  <div className='mx-auto max-w-4xl space-y-4 p-4'>
    {cells.map((cell, i) =>
      cell.type === 'markdown' ? (
        <div key={i} className='text-[15px]'>
          <Markdown text={cell.source} />
        </div>
      ) : (
        <div key={i}>
          <CodeBlock code={cell.source} language='python' className='text-[13px] leading-5' />
          {cell.output && (
            <pre className='max-h-80 overflow-auto px-4 pt-2 font-mono text-[13px] leading-5 whitespace-pre-wrap'>
              {cell.output}
            </pre>
          )}
          {cell.picture && (
            <img src={cell.picture} alt='Output of the cell' className='max-w-full bg-white pt-2' />
          )}
        </div>
      )
    )}
  </div>
);

/** The content of a file, filling its parent. Undefined `stat` while loading. */
export function FilePreview({ volume, path }: FileRef): React.JSX.Element | null {
  const [stat, setStat] = useState<VStat | null>();
  useEffect(() => {
    let alive = true;
    void vfs.stat(volume, path).then((found) => alive && setStat(found));
    return () => void (alive = false);
  }, [volume, path]);
  if (stat === undefined) return null;
  if (stat === null) return <Empty icon='error' title='This file no longer exists' />;
  const mime = mimeOf(path);
  const item = {
    id: path,
    url: vfsUrl(volume, path),
    name: stat.name,
    alt: stat.name,
    sizeBytes: stat.size,
    provenance: 'player' as const
  };
  if (mime.startsWith('image/'))
    return (
      <div className='grid h-full place-items-center overflow-hidden bg-black'>
        <Media item={{ ...item, kind: 'image' }} eager className='max-h-full max-w-full object-contain' />
      </div>
    );
  if (mime.startsWith('video/'))
    return (
      <div className='grid h-full place-items-center overflow-hidden bg-black'>
        <Media
          item={{ ...item, kind: 'video' }}
          eager
          controls
          className='max-h-full max-w-full object-contain'
        />
      </div>
    );
  if (mime.startsWith('audio/'))
    return (
      <div className='grid h-full place-items-center p-6'>
        <AudioPlayer item={{ ...item, kind: 'audio' }} className='w-full max-w-md' />
      </div>
    );
  if (mime === 'application/pdf') return <Pdf url={vfsUrl(volume, path)} name={basename(path)} />;
  if (isText(path)) return <Text volume={volume} path={path} />;
  return (
    <Empty icon='draft' title='No preview available'>
      {stat.name} is a {mime === 'application/octet-stream' ? 'binary file' : mime} of {bytes(stat.size)}. You
      can share it, copy it to a machine or download it to this device.
    </Empty>
  );
}
