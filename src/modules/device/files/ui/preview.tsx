import { useEffect, useState } from 'react';
import { basename, useTextFile, vfs } from '@/kernel/vfs';
import { bytes } from '@/ui/format';
import { AudioPlayer, Media, useMediaUrl, vfsUrl } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { Empty } from '../../shared/kit';
import { isText } from '../ops';
import type { VStat } from '@/kernel/vfs';
import type { FileRef } from '../ops';

const LONGEST_TEXT = 400_000;

function Text({ volume, path }: FileRef): React.JSX.Element | null {
  const text = useTextFile(volume, path);
  if (text === undefined) return null;
  if (text === null) return <Empty icon='error' title='This file no longer exists' />;
  if (!text) return <Empty icon='description' title='This file is empty' />;
  return (
    <div className='thin-scrollbar h-full overflow-auto bg-(--surface)'>
      <pre className='p-4 font-mono text-[13px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]'>
        {text.slice(0, LONGEST_TEXT)}
      </pre>
      {text.length > LONGEST_TEXT && (
        <p className='border-t border-(--hair) p-4 text-sm text-(--sub)'>
          The first {bytes(LONGEST_TEXT)} of {bytes(text.length)} are shown. Open it in an editor to see all
          of it.
        </p>
      )}
    </div>
  );
}

function Pdf({ volume, path }: FileRef): React.JSX.Element | null {
  const url = useMediaUrl(vfsUrl(volume, path));
  return url ? <iframe title={basename(path)} src={url} className='h-full w-full border-0 bg-white' /> : null;
}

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
  if (mime === 'application/pdf') return <Pdf volume={volume} path={path} />;
  if (isText(path)) return <Text volume={volume} path={path} />;
  return (
    <Empty icon='draft' title='No preview available'>
      {stat.name} is a {mime === 'application/octet-stream' ? 'binary file' : mime} of {bytes(stat.size)}. You
      can share it, copy it to a machine or download it to this device.
    </Empty>
  );
}
