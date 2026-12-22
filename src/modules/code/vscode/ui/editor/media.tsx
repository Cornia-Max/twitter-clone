import { useState } from 'react';
import { mimeOf } from '@/ui/mime';
import { useMediaUrl, vfsUrl } from '@/ui/media-url';
import { live } from '../../engine/state';
import type { Folder } from '../../engine/types';

const bytes = (size: number): string =>
  size < 1024
    ? `${size} B`
    : size < 1e6
      ? `${(size / 1024).toFixed(2)} KB`
      : `${(size / 1048576).toFixed(2)} MB`;

/** Pictures, sounds and videos of the folder. A click enlarges a picture. */
export function Media({
  folder,
  path,
  size
}: {
  folder: Folder;
  path: string;
  size: number;
}): React.JSX.Element {
  const url = useMediaUrl(vfsUrl(folder.volume, path));
  const [real, setReal] = useState(false);
  const [dimensions, setDimensions] = useState('');
  const kind = mimeOf(path).split('/')[0];
  return (
    <div className='flex h-full flex-col'>
      <div className='grid min-h-0 flex-1 place-items-center overflow-auto p-4'>
        {url === null && <p className='text-[13px]'>An error occurred while loading this file.</p>}
        {url && kind === 'image' && (
          <img
            src={url}
            alt={path.slice(path.lastIndexOf('/') + 1)}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              setDimensions(`${naturalWidth}x${naturalHeight}`)
            }
            onClick={() => setReal(!real)}
            className={
              real ? 'max-w-none cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in object-contain'
            }
            style={{
              background: 'repeating-conic-gradient(#80808033 0 25%, transparent 0 50%) 0 0/20px 20px'
            }}
          />
        )}
        {url && kind === 'video' && <video src={url} controls className='max-h-full max-w-full' />}
        {url && kind === 'audio' && <audio src={url} controls className='w-80 max-w-full' />}
      </div>
      <p
        className='shrink-0 border-t border-(--v-line) px-3 py-1 text-right text-xs text-(--v-dim)'
        onClick={() => live.set((s) => void (s.cursor = null))}
      >
        {[dimensions, bytes(size)].filter(Boolean).join('  ·  ')}
      </p>
    </div>
  );
}
