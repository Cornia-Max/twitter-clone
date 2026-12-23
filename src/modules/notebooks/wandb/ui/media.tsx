import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { diskOf } from '../engine/cloud';
import type { Media } from '../engine/cloud';
import type { Run } from '../engine/runs';

const TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  webm: 'video/webm'
};
const typeOf = (path: string): string => {
  const end = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return TYPES[end] ?? `image/${end}`;
};

function useAddress(data: Uint8Array | null | undefined, path: string): string | undefined {
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    if (!data) return;
    const made = URL.createObjectURL(new Blob([data as BlobPart], { type: typeOf(path) }));
    setAddress(made);
    return () => URL.revokeObjectURL(made);
  }, [data, path]);
  return address;
}

export function Picture({
  data,
  path,
  alt = '',
  className
}: {
  data: Uint8Array | null | undefined;
  path: string;
  alt?: string;
  className?: string;
}): React.JSX.Element {
  const address = useAddress(data, path);
  return <img src={address} alt={alt} className={cn('mx-auto block max-w-full object-contain', className)} />;
}

/** `wandb.Table`: at most as many rows as somebody reads on a page. */
function Table({ data }: { data: Uint8Array }): React.JSX.Element {
  const table = useMemo(() => {
    try {
      return JSON.parse(new TextDecoder().decode(data)) as { columns: string[]; data: unknown[][] };
    } catch {
      return null;
    }
  }, [data]);
  if (!table) return <p className='text-(--w-faint)'>This table cannot be read.</p>;
  return (
    <div className='max-h-72 overflow-auto rounded border border-(--w-line)'>
      <table className='w-full text-left text-[13px]'>
        <thead className='sticky top-0 bg-(--w-page)'>
          <tr>
            {table.columns.map((name, i) => (
              <th key={i} className='px-2.5 py-1.5 font-semibold whitespace-nowrap'>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.data.slice(0, 200).map((row, i) => (
            <tr key={i} className='border-t border-(--w-line) align-top'>
              {row.map((value, k) => (
                <td key={k} className='max-w-72 px-2.5 py-1.5 [overflow-wrap:anywhere]'>
                  {typeof value === 'object' && value ? JSON.stringify(value) : String(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Shown({ run, item }: { run: Run; item: Media }): React.JSX.Element {
  const [data, setData] = useState<Uint8Array | null>();
  useEffect(() => {
    let alive = true;
    setData(undefined);
    void vfs.read(diskOf(run.id), `/${item.path}`).then(
      (found) => alive && setData(found),
      () => alive && setData(null)
    );
    return () => void (alive = false);
  }, [run.id, item.path]);
  const address = useAddress(data, item.path);
  const caption = item.caption ?? `${run.name}, step ${item.step}`;
  return (
    <figure className='min-w-0'>
      {data === null ? (
        <p className='rounded bg-(--w-page) p-4 text-sm text-(--w-faint)'>
          This file was too large to be sent. It is on the machine, in the folder of the run.
        </p>
      ) : !data ? (
        <div className='h-24 rounded bg-(--w-page)' />
      ) : item.kind === 'images' ? (
        <Picture data={data} path={item.path} alt={caption} className='max-h-64 rounded' />
      ) : item.kind === 'table' ? (
        <Table data={data} />
      ) : item.kind === 'audio' ? (
        <audio controls src={address} className='w-full' />
      ) : item.kind === 'videos' ? (
        <video controls src={address} className='max-h-64 w-full' />
      ) : (
        <p className='rounded bg-(--w-page) p-4 text-sm text-(--w-faint)'>
          {item.path.slice(item.path.lastIndexOf('/') + 1)} is under Files.
        </p>
      )}
      <figcaption className='mt-1.5 flex items-center gap-1.5 text-xs text-(--w-quiet)'>
        <span className='size-2 shrink-0 rounded-full' style={{ background: run.color }} />
        <span className='truncate'>{caption}</span>
      </figcaption>
    </figure>
  );
}

export const mediaKeys = (runs: readonly Run[]): string[] => [
  ...new Set(runs.flatMap(({ media = [] }) => media.map(({ key }) => key)))
];

/** What runs logged under one name, at the step the slider stands on. */
export function MediaPanel({ title, runs }: { title: string; runs: Run[] }): React.JSX.Element {
  const steps = useMemo(
    () =>
      [
        ...new Set(
          runs.flatMap(({ media = [] }) => media.filter(({ key }) => key === title).map(({ step }) => step))
        )
      ].sort((a, b) => a - b),
    [runs, title]
  );
  /** Null follows the newest. */
  const [chosen, setChosen] = useState<number | null>(null);
  const at = Math.min(chosen ?? steps.length - 1, steps.length - 1);
  const step = steps[at];
  const shown = runs
    .filter(({ media = [] }) => media.some(({ key }) => key === title))
    .slice(0, 6)
    .flatMap((run) => {
      const mine = (run.media ?? []).filter((item) => item.key === title && item.step <= step);
      const last = mine.at(-1)?.step;
      return mine.filter((item) => item.step === last).map((item) => ({ run, item }));
    });
  return (
    <section
      aria-label={title}
      className='col-span-full min-w-0 rounded-md border border-(--w-line) bg-(--w-card) p-3 @3xl:col-span-2'
    >
      <h3 className='truncate text-center text-sm font-semibold text-(--w-strong)' title={title}>
        {title}
      </h3>
      <div
        className={cn(
          'mt-2 grid gap-3',
          shown.length > 1 && 'grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))]'
        )}
      >
        {shown.map(({ run, item }) => (
          <Shown key={run.id + item.path} run={run} item={item} />
        ))}
      </div>
      {steps.length > 1 && (
        <label className='mt-3 flex items-center gap-3 text-xs text-(--w-quiet)'>
          Step
          <input
            type='range'
            aria-label={`Step of ${title}`}
            min={0}
            max={steps.length - 1}
            value={at}
            onChange={(event) => {
              const next = Number(event.target.value);
              setChosen(next === steps.length - 1 ? null : next);
            }}
            className='min-w-0 flex-1 accent-(--w-primary)'
          />
          <span className='w-12 text-right tabular-nums'>{step}</span>
        </label>
      )}
    </section>
  );
}
