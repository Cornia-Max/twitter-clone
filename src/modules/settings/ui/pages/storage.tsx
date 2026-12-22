import { useEffect, useState } from 'react';
import {
  AppWindow,
  FileText,
  FolderOpen,
  FolderGit2,
  Globe,
  HardDrive,
  Images,
  Rocket,
  Server,
  Smartphone,
  Trash2
} from 'lucide-react';
import { openApp, isInstalled, toast } from '@/os/api';
import { vfs } from '@/kernel/vfs';
import { Spinner } from '@/ui/spinner';
import { bytes, plural, shortDate } from '@/ui/format';
import { mimeOf } from '@/ui/mime';
import { browserStorage, clearVolume, describeVolume, largestFiles, listVolumes } from '../../engine/volumes';
import { Button, MaterialDialog } from '../../shared/controls';
import { Badge, Cell, Empty, Group, Line, Meter, Page, Row, useNav } from '../kit';
import { useInstalledApps } from './apps';
import type { VolumeInfo, VolumeKind } from '../../engine/volumes';
import type { VStat } from '@/kernel/vfs';
import type { Tone } from '../kit';

const LOOK: Record<VolumeKind, [Tone, React.ReactNode]> = {
  phone: ['blue', <Smartphone key='i' />],
  drive: ['green', <FolderOpen key='i' />],
  machine: ['purple', <Server key='i' />],
  site: ['orange', <Globe key='i' />],
  deployment: ['teal', <Rocket key='i' />],
  hub: ['amber', <FolderGit2 key='i' />],
  github: ['grey', <FolderGit2 key='i' />],
  other: ['grey', <HardDrive key='i' />]
};

export function StoragePage(): React.JSX.Element {
  const [volumes, setVolumes] = useState<VolumeInfo[] | null>(null);
  const [space, setSpace] = useState<Awaited<ReturnType<typeof browserStorage>>>(null);
  const apps = useInstalledApps();
  useEffect(() => {
    let gone = false;
    void Promise.all([listVolumes(), browserStorage()]).then(([list, estimate]) => {
      if (gone) return;
      setVolumes(list);
      setSpace(estimate);
    });
    return () => void (gone = true);
  }, []);
  const files = volumes?.reduce((sum, v) => sum + v.bytes, 0) ?? 0;
  // The browser's own estimate can lag behind what was just written.
  const used = Math.max(space?.used ?? 0, files);
  const appMb = apps.reduce((sum, app) => sum + (app.store?.sizeMb ?? 0), 0);

  return (
    <Page title='Storage'>
      <Group
        note={
          space
            ? `All of it lives in this browser, which allows ${bytes(space.quota)}. When it runs out, new files cannot be saved.`
            : 'All of it lives in this browser.'
        }
      >
        <Cell>
          <p className='text-[36px] leading-[44px] tabular-nums'>{bytes(used)}</p>
          <p className='mb-4 text-[14px] text-(--m-sub)'>
            used{space ? ` of ${bytes(space.quota)}` : ''}, {bytes(files)} in files
          </p>
          <Meter
            share={space?.quota ? used / space.quota : 0}
            label='Storage used'
            over={Boolean(space && used > space.quota * 0.9)}
          />
        </Cell>
      </Group>
      {volumes === null ? (
        <div className='flex justify-center py-10 text-(--m-accent)'>
          <Spinner size={36} variant='android' label='Adding up files' />
        </div>
      ) : volumes.length ? (
        <Group title='Files'>
          {volumes.map((volume) => {
            const [tone, icon] = LOOK[volume.kind];
            return (
              <Row
                key={volume.id}
                to={`/storage/${encodeURIComponent(volume.id)}`}
                icon={<Badge tone={tone}>{icon}</Badge>}
                title={volume.name}
                detail={`${volume.detail} · ${plural(volume.files, 'file')}`}
                end={bytes(volume.bytes)}
              />
            );
          })}
        </Group>
      ) : (
        <Empty icon={<FileText />} title='No files yet'>
          Downloads, photos, code and server disks appear here.
        </Empty>
      )}
      <Group title='Apps'>
        <Row
          to='/apps'
          icon={
            <Badge tone='orange'>
              <AppWindow />
            </Badge>
          }
          title={plural(apps.length, 'app')}
          detail='Nominal size; apps take no real space here'
          end={appMb ? bytes(appMb * 1e6) : undefined}
        />
      </Group>
    </Page>
  );
}

const isPicture = (path: string): boolean => /^(image|video)\//.test(mimeOf(path));

export function VolumePage({ id }: { id: string }): React.JSX.Element {
  const { back } = useNav();
  const [info, setInfo] = useState<VolumeInfo | null>(null);
  const [files, setFiles] = useState<VStat[]>([]);
  const [doomed, setDoomed] = useState<VStat | 'all' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    const load = (): void =>
      void Promise.all([describeVolume(id), largestFiles(id)]).then(([details, largest]) => {
        if (gone) return;
        setInfo(details);
        setFiles(largest);
      });
    load();
    const unwatch = vfs.watch(id, load);
    return () => {
      gone = true;
      unwatch();
    };
  }, [id]);

  const remove = async (): Promise<void> => {
    if (!doomed || !info) return;
    setBusy(true);
    try {
      if (doomed === 'all') {
        await clearVolume(id);
        toast(`Freed ${bytes(info.bytes)}`);
        back();
      } else await vfs.rm(id, doomed.path);
    } catch (error) {
      toast((error as Error).message);
    }
    setBusy(false);
    setDoomed(null);
  };

  if (!info)
    return (
      <Page title='Storage'>
        <div className='flex justify-center py-16 text-(--m-accent)'>
          <Spinner size={36} variant='android' />
        </div>
      </Page>
    );
  return (
    <Page title={info.name}>
      <Group>
        <Row title={bytes(info.bytes)} detail={`${info.detail} · ${plural(info.files, 'file')}`} />
        {id === 'phone' && isInstalled('files') && (
          <Row icon={<Line>{<FolderOpen />}</Line>} title='Open in Files' onClick={() => openApp('files')} />
        )}
        {info.files > 0 && (
          <Row
            icon={<Line>{<Trash2 />}</Line>}
            title='Delete all files'
            detail={info.loss}
            danger
            onClick={() => setDoomed('all')}
          />
        )}
      </Group>
      {files.length ? (
        <Group title='Largest files'>
          {files.map((file) => (
            <Row
              key={file.path}
              icon={<Line>{isPicture(file.path) ? <Images /> : <FileText />}</Line>}
              title={<span className='break-all'>{file.name}</span>}
              detail={
                <span className='break-all'>
                  {bytes(file.size)} · {shortDate(file.mtime)} · {file.path.slice(0, -file.name.length)}
                </span>
              }
              end={<Trash2 size={20} aria-label='Delete' />}
              onClick={() => setDoomed(file)}
            />
          ))}
        </Group>
      ) : (
        <Empty icon={<FileText />} title='Nothing left here' />
      )}
      <MaterialDialog
        open={doomed !== null}
        onClose={() => !busy && setDoomed(null)}
        title={doomed === 'all' ? `Empty ${info.name}?` : 'Delete file?'}
        actions={
          <>
            <Button look='text' size='s' disabled={busy} onClick={() => setDoomed(null)}>
              Cancel
            </Button>
            <Button look='danger' size='s' busy={busy} onClick={() => void remove()}>
              Delete
            </Button>
          </>
        }
      >
        {doomed === 'all' ? (
          `${info.loss} This cannot be undone.`
        ) : (
          <span className='break-all'>
            {doomed?.path} is deleted for good.{' '}
            {info.kind === 'phone' ? '' : 'Whatever uses it may stop working.'}
          </span>
        )}
      </MaterialDialog>
    </Page>
  );
}
