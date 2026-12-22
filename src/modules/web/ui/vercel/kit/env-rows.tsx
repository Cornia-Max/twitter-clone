import { CircleMinus, CirclePlus } from 'lucide-react';
import { pickFile } from '@/ui/file-picker';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { TARGETS } from '../../../engine/env';
import { keyProblem, looksLikeEnv, parseEnv } from '../engine/env';
import { Button, IconButton, Input } from './controls';
import type { ClipboardEvent, ReactNode } from 'react';
import type { EnvTarget } from '@/contracts/web';

export interface EnvRow {
  key: string;
  value: string;
}

export const blankRow = (): EnvRow => ({ key: '', value: '' });

/** Rows somebody has begun to fill in. */
export const filled = (rows: EnvRow[]): EnvRow[] => rows.filter(({ key, value }) => key.trim() || value);

/** The first thing wrong with these rows, or null. */
export function rowsProblem(
  rows: EnvRow[],
  taken: string[] = [],
  targets: EnvTarget[] = TARGETS
): string | null {
  const seen = new Set(taken);
  for (const { key } of filled(rows)) {
    const problem = keyProblem(key.trim());
    if (problem) return problem;
    if (seen.has(key.trim()))
      return `A variable with the name "${key.trim()}" already exists for the target ${targets.join(',')}.`;
    seen.add(key.trim());
  }
  return null;
}

function merge(rows: EnvRow[], added: EnvRow[]): EnvRow[] {
  const names = new Set(added.map(({ key }) => key));
  return [...filled(rows).filter(({ key }) => !names.has(key)), ...added];
}

/** Name and value pairs. Pasting or importing a .env file fills all rows at once. */
export function EnvRows({
  rows,
  onChange,
  footer
}: {
  rows: EnvRow[];
  onChange: (rows: EnvRow[]) => void;
  footer?: ReactNode;
}): React.JSX.Element {
  const edit = (at: number, patch: Partial<EnvRow>): void =>
    onChange(rows.map((row, i) => (i === at ? { ...row, ...patch } : row)));
  const paste = (event: ClipboardEvent, at: number): void => {
    const text = event.clipboardData.getData('text');
    if (!looksLikeEnv(text)) return;
    event.preventDefault();
    onChange(
      merge(
        rows.filter((_, i) => i !== at || rows[i].key),
        parseEnv(text)
      )
    );
  };
  const load = async (): Promise<void> => {
    const file = await pickFile({ title: 'Import .env' });
    if (!file) return;
    const entries = parseEnv(await vfs.readText(file.volume, file.path).catch(() => ''));
    if (entries.length) onChange(merge(rows, entries));
    else toast(`No variables found in ${file.name}`);
  };
  return (
    <div>
      <div className='grid gap-3'>
        <div className='hidden grid-cols-[1fr_1fr_32px] gap-3 text-[13px] text-(--soft) @xl:grid'>
          <span>Key</span>
          <span>Value</span>
        </div>
        {rows.map((row, i) => (
          <div key={i} className='grid grid-cols-[1fr_32px] gap-x-3 gap-y-2 @xl:grid-cols-[1fr_1fr_32px]'>
            <Input
              mono
              value={row.key}
              spellCheck={false}
              autoCapitalize='off'
              autoComplete='off'
              aria-label={`Key ${i + 1}`}
              placeholder='e.g. CLIENT_KEY'
              onPaste={(event) => paste(event, i)}
              onChange={(event) => edit(i, { key: event.target.value.replace(/\s/g, '_') })}
            />
            <Input
              mono
              value={row.value}
              spellCheck={false}
              autoComplete='off'
              aria-label={`Value ${i + 1}`}
              className='col-start-1 row-start-2 @xl:col-start-2 @xl:row-start-1'
              onChange={(event) => edit(i, { value: event.target.value })}
            />
            <IconButton
              label={`Remove variable ${i + 1}`}
              className='mt-0.5'
              onClick={() => onChange(rows.length > 1 ? rows.filter((_, at) => at !== i) : [blankRow()])}
            >
              <CircleMinus size={16} />
            </IconButton>
          </div>
        ))}
      </div>
      <Button
        look='secondary'
        size='small'
        className='mt-3'
        icon={<CirclePlus size={15} />}
        onClick={() => onChange([...rows, blankRow()])}
      >
        Add Another
      </Button>
      <div className='mt-4 flex flex-wrap items-center gap-3 border-t border-(--edge) pt-4'>
        <Button look='secondary' size='small' onClick={() => void load()}>
          Import .env
        </Button>
        <span className='text-[13px] text-(--muted)'>or paste the .env contents above</span>
        {footer && <span className='ml-auto'>{footer}</span>}
      </div>
    </div>
  );
}
