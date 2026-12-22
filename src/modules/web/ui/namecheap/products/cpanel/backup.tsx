import { useState } from 'react';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { backUp, extract, freeName } from '../../../../engine/hosted/files';
import { editAccount } from '../../../../engine/hosted/state';
import { Alert, Button, bytes, Card, Modal, Page, stamp } from './kit';
import type { PageProps } from './kit';

export default function Backup({ account, open }: PageProps): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const work = async (job: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      toast(await job());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That did not work.');
    } finally {
      setBusy(false);
      setRestoring(null);
    }
  };
  return (
    <Page
      title='Backup'
      open={open}
      text='A backup holds all files of your home directory in one zip. Keep a copy outside of this server.'
    >
      {error && <Alert kind='error'>{error}</Alert>}
      <Card
        title='Full Backup'
        action={
          <Button
            busy={busy}
            onClick={() => void work(async () => `${(await backUp(account)).slice(1)} is ready`)}
          >
            Generate a Backup
          </Button>
        }
        flush
      >
        <ul className='divide-y divide-[#e3e7ef]'>
          {account.backups.map((b) => (
            <li key={b.id} className='flex flex-wrap items-center gap-3 px-4 py-3 text-sm @3xl:px-6'>
              <span className='min-w-0 flex-1 basis-56'>
                <span className='block break-all'>{b.file.slice(1)}</span>
                <span className='text-[#667085]'>
                  {stamp(b.at)}, {bytes(b.bytes)}
                </span>
              </span>
              <Button
                look='plain'
                className='min-h-9'
                disabled={busy}
                onClick={() =>
                  void work(async () => {
                    await vfs.copy(
                      account.volume,
                      b.file,
                      'phone',
                      await freeName('phone', `/Download${b.file}`)
                    );
                    return 'Saved to Downloads';
                  })
                }
              >
                Download
              </Button>
              <Button look='quiet' className='min-h-9' disabled={busy} onClick={() => setRestoring(b.file)}>
                Restore
              </Button>
              <Button
                look='quiet'
                className='min-h-9'
                disabled={busy}
                onClick={() =>
                  void work(async () => {
                    await vfs.rm(account.volume, b.file).catch(() => undefined);
                    editAccount(
                      account.id,
                      (a) => void (a.backups = a.backups.filter(({ id }) => id !== b.id))
                    );
                    return 'Backup deleted';
                  })
                }
              >
                Delete
              </Button>
            </li>
          ))}
          {!account.backups.length && (
            <li className='px-6 py-7 text-center text-sm text-[#667085]'>No backups yet.</li>
          )}
        </ul>
      </Card>
      <Card title='Restore a Home Directory Backup'>
        <p className='mb-4 text-sm leading-6'>
          Choose a backup file you downloaded before. Files with the same name are replaced.
        </p>
        <Button
          look='plain'
          busy={busy}
          onClick={() =>
            void work(async () => {
              const file = await pickFile({ accept: '.zip' });
              if (!file) return 'Nothing chosen';
              const target = await freeName(account.volume, `/tmp/${file.name}`);
              await vfs.copy(file.volume, file.path, account.volume, target);
              const files = await extract(account, target, '/').finally(() => vfs.rm(account.volume, target));
              return `${files.length} files restored`;
            })
          }
        >
          Choose File
        </Button>
      </Card>
      {restoring && (
        <Modal
          title='Restore'
          action='Restore'
          busy={busy}
          onClose={() => setRestoring(null)}
          onAction={() =>
            void work(async () => `${(await extract(account, restoring, '/')).length} files restored`)
          }
        >
          Every file in this backup replaces the present one with the same name. Files that were added later
          stay.
        </Modal>
      )}
    </Page>
  );
}
