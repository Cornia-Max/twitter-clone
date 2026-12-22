import { useEffect, useState } from 'react';
import { basename, vfs } from '@/kernel/vfs';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { bytes } from '@/ui/format';
import { mimeOf } from '@/ui/mime';
import { Media } from '@/ui/media';
import { vfsUrl } from '@/ui/media-url';
import { saveDownload } from '../../engine/helpers';
import { useNotebook } from '../context';
import { IconButton, Note, PanelTitle } from '../parts';
import { editorColours } from '../theme';

const TEXT_LIMIT = 1_000_000;
type Content =
  { kind: 'text'; text: string } | { kind: 'media' } | { kind: 'binary' | 'gone' | 'large'; size: number };

/** A file of the runtime next to the notebook. Text can be edited and saves itself. */
export function FilePanel({ volume, path }: { volume: string; path: string }): React.JSX.Element {
  const { view, theme } = useNotebook();
  const [content, setContent] = useState<Content | null>(null);
  const name = basename(path);
  const mime = mimeOf(path);

  useEffect(() => {
    let alive = true;
    const load = async (): Promise<void> => {
      const stat = await vfs.stat(volume, path);
      if (!stat) return void (alive && setContent({ kind: 'gone', size: 0 }));
      if (/^(image|video|audio)\//.test(mime)) return void (alive && setContent({ kind: 'media' }));
      if (stat.size > TEXT_LIMIT) return void (alive && setContent({ kind: 'large', size: stat.size }));
      const data = await vfs.read(volume, path);
      if (!alive) return;
      if (data.subarray(0, 4000).includes(0)) setContent({ kind: 'binary', size: stat.size });
      else {
        const text = new TextDecoder().decode(data);
        setContent((old) => (old?.kind === 'text' && old.text === text ? old : { kind: 'text', text }));
      }
    };
    void load();
    const stop = vfs.watch(
      volume,
      (paths) => void (paths.some((p) => p === path || path.startsWith(`${p}/`)) && load())
    );
    return () => {
      alive = false;
      stop();
    };
  }, [volume, path, mime]);

  return (
    <>
      <PanelTitle
        onClose={() => view.set({ right: null, file: null })}
        actions={
          <IconButton
            icon='download'
            label='Download'
            box={36}
            onClick={() => void vfs.read(volume, path).then((data) => saveDownload(name, data))}
          />
        }
      >
        <span title={path}>{name}</span>
      </PanelTitle>
      <div className='min-h-0 flex-1 overflow-auto'>
        {content?.kind === 'text' ? (
          <CodeEditor
            value={content.text}
            language={languageOf(path)}
            theme={theme}
            fontSize={13}
            style={editorColours(theme)}
            onChange={(text) => {
              setContent({ kind: 'text', text });
              void vfs.write(volume, path, text);
            }}
          />
        ) : content?.kind === 'media' ? (
          <div className='p-4'>
            <Media
              item={{
                id: path,
                kind: mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image',
                url: vfsUrl(volume, path),
                alt: name,
                name,
                provenance: 'player'
              }}
              controls
              className='max-w-full'
            />
          </div>
        ) : content ? (
          <Note className='p-5'>
            {content.kind === 'gone'
              ? 'This file does not exist any more.'
              : content.kind === 'large'
                ? `This file has ${bytes(content.size)}, too much to show here. Download it or read it with Python.`
                : `This is a binary file (${bytes(content.size)}).`}
          </Note>
        ) : (
          <Note className='p-5'>Loading…</Note>
        )}
      </div>
    </>
  );
}
