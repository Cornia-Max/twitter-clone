import { useState } from 'react';
import { pickFiles } from '@/ui/file-picker';
import type { ButtonHTMLAttributes } from 'react';
import type { PickedFile } from '@/ui/phone-files';

interface FilePickButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  onFiles: (files: PickedFile[]) => void;
  accept?: string;
  multiple?: boolean;
}

export function FilePickButton({
  onFiles,
  accept,
  multiple,
  ...rest
}: FilePickButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <button
      type='button'
      disabled={open}
      {...rest}
      onClick={() => {
        setOpen(true);
        void pickFiles({ accept, multiple })
          .then((files) => files.length && onFiles(files))
          .finally(() => setOpen(false));
      }}
    />
  );
}
