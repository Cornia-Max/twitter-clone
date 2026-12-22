import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { plural } from '@/ui/format';
import { Icon, Prompt, Sheet, TAP } from '../../shared/kit';
import { Thumb } from '../../shared/thumb';
import { addToAlbum, createAlbum, photos } from '../library';

export function AlbumPrompt({
  paths = [],
  onClose,
  onDone
}: {
  paths?: string[];
  onClose: () => void;
  onDone: (id: string) => void;
}): React.JSX.Element {
  const names = photos.use((s) => Object.values(s.albums).map((album) => album.name.toLowerCase()));
  return (
    <Prompt
      title='New album'
      label='Album title'
      action='Create'
      check={(value) =>
        names.includes(value.toLowerCase()) ? 'You already have an album with this title' : null
      }
      onClose={onClose}
      onDone={(name) => onDone(createAlbum(name, paths))}
    />
  );
}

export function AddToAlbum({ paths, onClose }: { paths: string[]; onClose: () => void }): React.JSX.Element {
  const albums = photos.use((s) => s.albums);
  const [naming, setNaming] = useState(false);
  if (naming)
    return (
      <AlbumPrompt
        paths={paths}
        onClose={onClose}
        onDone={() => {
          onClose();
          toast('Album created');
        }}
      />
    );
  const row = cn('flex h-18 w-full items-center gap-4 px-6 text-left', TAP);
  return (
    <Sheet open onClose={onClose} label='Add to album'>
      <h2 className='px-6 pb-2 text-lg'>Add to album</h2>
      <button type='button' className={row} onClick={() => setNaming(true)}>
        <span className='grid size-13 place-items-center rounded-xl bg-(--active) text-(--on-active)'>
          <Icon name='add' />
        </span>
        New album
      </button>
      {Object.values(albums)
        .sort((a, b) => b.at - a.at)
        .map((album) => (
          <button
            key={album.id}
            type='button'
            className={row}
            onClick={() => {
              const fresh = paths.filter((path) => !album.paths.includes(path)).length;
              addToAlbum(album.id, paths);
              onClose();
              toast(fresh ? `${plural(fresh, 'item')} added to ${album.name}` : `Already in ${album.name}`);
            }}
          >
            {album.paths[0] ? (
              <Thumb volume='phone' path={album.paths[0]} version={0} className='size-13 rounded-xl' />
            ) : (
              <span className='grid size-13 place-items-center rounded-xl bg-(--high) text-(--sub)'>
                <Icon name='photo_album' />
              </span>
            )}
            <span>
              <span className='block'>{album.name}</span>
              <span className='block text-sm text-(--sub)'>{plural(album.paths.length, 'item')}</span>
            </span>
          </button>
        ))}
    </Sheet>
  );
}
