import { newId } from '@/kernel/ids';
import { pickFiles } from '@/ui/file-picker';
import type { MediaItem } from '@/contracts/common';
import type { PickedFile } from '@/ui/file-picker';

const pictureOf = ({ url, name, sizeBytes }: PickedFile): MediaItem => ({
  id: newId('media'),
  kind: 'image',
  url,
  name,
  sizeBytes,
  provenance: 'player'
});

/** Pictures the player chooses from the phone. */
export const pickPictures = async (title: string, max = 1): Promise<MediaItem[]> =>
  (await pickFiles({ accept: 'image/*', title, multiple: max > 1, max }))
    .filter(({ mime }) => mime.startsWith('image/'))
    .map(pictureOf);
