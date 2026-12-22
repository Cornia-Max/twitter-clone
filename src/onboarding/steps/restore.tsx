import { useRef, useState } from 'react';
import { ArchiveRestore, Check } from 'lucide-react';
import { runtimeState } from '@/kernel/world';
import { secrets } from '@/world/settings';
import { plural } from '@/ui/format';
import { KeyField, TroubleNote, useConnect } from '@/modules/settings/shared/key-form';
import { Frame } from '../frame';
import type { Backup } from '@/modules/settings/engine/backup';

const engine = () => import('@/modules/settings/engine/backup');

const savedOn = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });

/** It was saved from the settings, and would wake up there. */
const atHome = (world: Backup): Backup => ({
  ...world,
  state: { ...world.state, ...(!!world.state.os && { os: { ...world.state.os, front: null } }) }
});

/** Goes on with a world that was exported at another address, or in another browser. */
export function Restore({ back }: { back: () => void }): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const connect = useConnect();
  const hasKey = secrets.use((s) => Boolean(s.anthropicKey));
  const [backup, setBackup] = useState<Backup | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** It failed at the very end, when nothing runs any more. */
  const stopped = runtimeState.use((s) => s.phase === 'cold') && !loading;

  const read = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setProblem(null);
    setBackup(null);
    try {
      setBackup(await (await engine()).readBackup(file));
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  const load = async (world: Backup): Promise<void> => {
    if (connect.key && !(await connect.submit())) return;
    setProblem(null);
    setLoading(true);
    try {
      await (await engine()).restoreWorld(atHome(world));
      location.reload();
    } catch (error) {
      setProblem((error as Error).message);
      setLoading(false);
    }
  };
  const choose = (): void => input.current?.click();

  return (
    <Frame
      icon={<ArchiveRestore size={36} strokeWidth={1.75} />}
      title='Load a saved world'
      lead={
        backup
          ? undefined
          : 'Choose the file you got from Export world. That is in the settings of the phone, under Claude & world, Backup & erase.'
      }
      onBack={loading ? undefined : back}
      secondary={backup && !loading ? { label: 'Other file', onClick: choose } : undefined}
      primary={{
        label: stopped ? 'Start again' : backup ? 'Load' : 'Choose file',
        busy: loading || connect.busy
      }}
      onSubmit={() => {
        if (stopped) location.reload();
        else if (backup) void load(backup);
        else choose();
      }}
    >
      <input
        ref={input}
        type='file'
        accept='.zip,application/zip,application/x-zip-compressed'
        aria-label='Saved world'
        hidden
        onChange={(event) => {
          void read(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <div className='flex flex-col gap-7'>
        {problem && <TroubleNote trouble={{ title: 'This world was not loaded', text: problem }} />}
        {backup && (
          <div className='flex items-center gap-4 rounded-[24px] bg-(--m-card) p-4'>
            <div className='min-w-0 flex-1'>
              <p className='truncate text-[18px]'>{backup.manifest.player ?? 'Your world'}</p>
              <p className='text-[14px] leading-5 text-(--m-sub)'>
                Saved {savedOn(backup.manifest.exportedAt)}
                {backup.files.length > 0 && `, with ${plural(backup.files.length, 'file')}`}
              </p>
            </div>
            <span className='grid h-7 w-7 shrink-0 place-items-center rounded-full bg-(--m-accent) text-(--m-on-accent)'>
              <Check size={18} strokeWidth={3} />
            </span>
          </div>
        )}
        {backup && !hasKey && (
          <div>
            <p className='mb-4 text-[14px] leading-5 text-(--m-sub)'>
              Your Claude key is never in the file. Enter it again so that people answer you, or do it later
              in the settings.
            </p>
            <KeyField connect={connect} />
          </div>
        )}
      </div>
    </Frame>
  );
}
