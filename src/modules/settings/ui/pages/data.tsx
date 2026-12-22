import { useEffect, useRef, useState } from 'react';
import {
  CalendarX2,
  CopyCheck,
  Download,
  Eraser,
  FileDown,
  History,
  ShieldCheck,
  Upload
} from 'lucide-react';
import { askToStay, keeping, keepNow, undoUpdate } from '@/kernel/keep';
import { createSlice } from '@/kernel/slice';
import { eraseWorld, runtimeState } from '@/kernel/world';
import { os, toast } from '@/os/api';
import { playerName, usePlayer } from '@/world/player';
import { settings } from '@/world/settings';
import { bytes, plural, timeAgo } from '@/ui/format';
import { forgetsUnvisited } from '@/kernel/compat';
import { fileMade } from '@/os/shell/save-file';
import { backupName, exportWorld, readBackup, restoreWorld, saveToDevice } from '../../engine/backup';
import { browserStorage } from '../../engine/volumes';
import { Button, MaterialDialog, TextField } from '../../shared/controls';
import { Cell, Group, Line, Meter, Page, Row, SwitchRow } from '../kit';
import type { Backup } from '../../engine/backup';

const WORD = 'erase my world';

function EraseDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const sure = typed.trim().toLowerCase() === WORD;
  const erase = (): void => {
    if (!sure || busy) return;
    setBusy(true);
    void eraseWorld();
  };
  const close = (): void => {
    setTyped('');
    onClose();
  };
  return (
    <MaterialDialog
      open={open}
      onClose={() => !busy && close()}
      title='Erase this world?'
      icon={<Eraser size={26} />}
      actions={
        <>
          <Button look='text' size='s' disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button look='danger' size='s' disabled={!sure} busy={busy} onClick={erase}>
            Erase
          </Button>
        </>
      }
    >
      <p>
        Every account, message, company, file and dollar in it is deleted, along with your saved Claude key.
        There is no way back without a backup.
      </p>
      <form
        className='mt-5'
        onSubmit={(event) => {
          event.preventDefault();
          erase();
        }}
      >
        <p className='mb-3'>
          Type <span className='font-medium text-(--m-text)'>{WORD}</span> to confirm.
        </p>
        <TextField
          label='Confirm'
          autoFocus
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </form>
    </MaterialDialog>
  );
}

const moment = (at: number): string =>
  new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** The copy the phone makes by itself, and the one from before the last update. */
function Copies({ disabled }: { disabled: boolean }): React.JSX.Element {
  const { now, before, failed } = keeping.use((s) => ({ now: s.now, before: s.before, failed: s.failed }));
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const copy = async (): Promise<void> => {
    setBusy(true);
    await keepNow({ files: true });
    setBusy(false);
    toast(keeping.get().failed ? 'The copy could not be made' : 'The copy is up to date');
  };
  const undo = async (): Promise<void> => {
    setBusy(true);
    try {
      await undoUpdate();
      location.reload();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <Row
        icon={<Line>{<CopyCheck />}</Line>}
        title='Automatic copy'
        detail={
          failed
            ? 'The last copy could not be made: this browser has no room for it. Export your world instead.'
            : now
              ? `Made ${timeAgo(now.at, { now: Date.now(), style: 'long' })}. If your browser deletes your world, it comes back from this copy by itself. Tap to copy now.`
              : 'The first one is made in a moment. If your browser deletes your world, it comes back from it by itself.'
        }
        disabled={disabled || busy}
        onClick={() => void copy()}
      />
      {before && (
        <Row
          icon={<Line>{<History />}</Line>}
          title='Go back to before the update'
          detail={`Your world as the last version left it, copied ${moment(before.at)}`}
          disabled={disabled || busy}
          onClick={() => setAsking(true)}
        />
      )}
      <MaterialDialog
        open={asking}
        onClose={() => !busy && setAsking(false)}
        title='Go back to before the update?'
        icon={<History size={26} />}
        actions={
          <>
            <Button look='text' size='s' disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button size='s' busy={busy} onClick={() => void undo()}>
              Go back
            </Button>
          </>
        }
      >
        <p>
          Accounts, messages, companies and money go back to how they were when the last update was installed
          {before && ` (${moment(before.at)})`}. What happened since then is gone. The phone keeps its new
          version, and files stay as they are.
        </p>
        {problem && (
          <p role='alert' className='mt-3 text-(--m-error)'>
            {problem}
          </p>
        )}
      </MaterialDialog>
    </>
  );
}

type Work = { kind: 'export' | 'import'; done: number; total: number } | null;
/** What is being packed or restored. It goes on when the player leaves this page. */
const job = createSlice('settings_backup', () => ({ work: null as Work }), { persist: false });
const setWork = (work: Work): void => job.set((s) => void (s.work = work));

export function DataPage(): React.JSX.Element {
  const me = usePlayer();
  const work = job.use((s) => s.work);
  const { fileBeforeUpdate, fileSavedAt } = settings.use((s) => ({
    fileBeforeUpdate: s.fileBeforeUpdate,
    fileSavedAt: s.fileSavedAt
  }));
  /** By an import that failed at the very end. Only a reload starts the world again. */
  const stopped = runtimeState.use((s) => s.phase === 'cold') && !work;
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<Backup | null>(null);
  const [erasing, setErasing] = useState(false);
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof browserStorage>>>(null);

  useEffect(() => void browserStorage().then(setStorage), []);

  const save = async (): Promise<void> => {
    setProblem(null);
    setWork({ kind: 'export', done: 0, total: 0 });
    try {
      const blob = await exportWorld(me ? playerName() : null, (done, total) =>
        setWork({ kind: 'export', done, total })
      );
      const name = backupName();
      saveToDevice(blob, name);
      fileMade();
      toast(`Saved ${name} (${bytes(blob.size)})`);
    } catch (error) {
      setProblem(`The backup could not be made: ${(error as Error).message}`);
    }
    setWork(null);
  };
  const open = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setProblem(null);
    try {
      setFound(await readBackup(file));
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  const restore = async (backup: Backup): Promise<void> => {
    setFound(null);
    setWork({ kind: 'import', done: 0, total: backup.files.length });
    try {
      await restoreWorld(backup, (done, total) => setWork({ kind: 'import', done, total }));
      location.reload();
    } catch (error) {
      console.warn('[settings] import failed', error);
      const seen = input.current && os.get().front === 'settings';
      // With nobody here to read that the world has stopped it starts again at once. A notification in it says why.
      if (runtimeState.get().phase === 'cold' && !seen) return location.reload();
      setProblem(`The backup was not imported. ${(error as Error).message} Your world is unchanged.`);
      setWork(null);
    }
  };
  const persist = async (): Promise<void> => {
    const granted = (await navigator.storage?.persist?.()) || (await askToStay());
    setStorage(await browserStorage());
    if (!granted) toast('The browser declined. It usually agrees once you bookmark or install this page.');
  };

  return (
    <Page title='Backup & erase'>
      <Group
        title='Backup'
        note='A backup holds everything in this world except your Claude key and X token. It is not encrypted.'
      >
        <Row
          icon={<Line>{<Download />}</Line>}
          title='Export world'
          detail={`Saves a zip file to your real device.${fileSavedAt ? ` The last one is from ${moment(fileSavedAt)}.` : ''}`}
          disabled={work !== null}
          onClick={() => void save()}
        />
        <Row
          icon={<Line>{<Upload />}</Line>}
          title='Import world'
          detail='Replaces this world with one from a backup'
          disabled={work !== null}
          onClick={() => input.current?.click()}
        />
        <SwitchRow
          icon={<Line>{<FileDown />}</Line>}
          title='Export before updates'
          detail='Restart now, on a new version, saves a file to your real device first.'
          on={fileBeforeUpdate}
          onChange={(on) => settings.set((s) => void (s.fileBeforeUpdate = on))}
        />
        {work && (
          <Cell>
            <p role='status' className='mb-3 text-[14px]'>
              {work.kind === 'export' ? 'Packing your world' : 'Restoring. Do not close this tab'}
              {work.total > 0 && `: ${work.done} of ${plural(work.total, 'file')}`}
            </p>
            <Meter share={work.total ? work.done / work.total : 0.05} label='Progress' />
          </Cell>
        )}
      </Group>
      {problem && !stopped && (
        <p role='alert' className='-mt-2 px-3 text-[14px] leading-5 text-(--m-error)'>
          {problem}
        </p>
      )}
      <input
        ref={input}
        type='file'
        accept='.zip,application/zip'
        hidden
        onChange={(event) => {
          void open(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      <Group
        title='Keep it safe'
        note={
          storage
            ? `This world uses ${bytes(storage.used)} of the ${bytes(storage.quota)} your browser allows.`
            : undefined
        }
      >
        <Copies disabled={work !== null} />
        {storage?.persisted ? (
          <Row
            icon={<Line>{<ShieldCheck />}</Line>}
            title='Protected from automatic cleanup'
            detail='Your browser will not delete this world to make room for others.'
          />
        ) : (
          <SwitchRow
            icon={<Line>{<ShieldCheck />}</Line>}
            title='Protect from automatic cleanup'
            detail='When your device runs out of space, browsers delete data of sites that did not ask for this.'
            on={false}
            onChange={() => void persist()}
          />
        )}
        {forgetsUnvisited() && (
          <Row
            icon={<Line>{<CalendarX2 />}</Line>}
            title='Safari erases what is not opened for seven days'
            detail='This does not happen on the home screen: tap Share, then Add to Home Screen. That one starts empty, so export this world first and import it there.'
          />
        )}
      </Group>

      <Group title='Start over'>
        <Row
          icon={<Line>{<Eraser />}</Line>}
          title='Erase world'
          detail='Deletes everything and begins again with setup'
          danger
          disabled={work !== null}
          onClick={() => setErasing(true)}
        />
      </Group>
      <EraseDialog open={erasing} onClose={() => setErasing(false)} />
      <MaterialDialog
        open={stopped}
        onClose={() => undefined}
        title='Your world has stopped'
        actions={
          <Button size='s' onClick={() => location.reload()} data-autofocus>
            Reload
          </Button>
        }
      >
        {problem ?? 'The backup was not imported. Your world is unchanged.'} Reload the page to go on.
      </MaterialDialog>
      <MaterialDialog
        open={found !== null}
        onClose={() => setFound(null)}
        title='Replace this world?'
        actions={
          <>
            <Button look='text' size='s' onClick={() => setFound(null)}>
              Cancel
            </Button>
            <Button size='s' onClick={() => found && void restore(found)}>
              Replace
            </Button>
          </>
        }
      >
        {found && (
          <>
            <p>
              {`Backup of ${found.manifest.player ?? 'an unnamed player'} from ${new Date(found.manifest.exportedAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}, with ${plural(found.files.length, 'file')}.`}
            </p>
            <p className='mt-3'>
              Everything in the current world is lost unless you export it first. Time has passed since the
              backup: bills and rentals catch up as if the tab had been closed. Your Claude key stays.
            </p>
          </>
        )}
      </MaterialDialog>
    </Page>
  );
}
