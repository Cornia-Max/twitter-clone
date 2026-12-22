import { useState } from 'react';
import cn from 'clsx';
import { copyText } from '@/ui/code-block';
import { hasAccess, setAccess } from '../../engine/helpers';
import { colab, secrets } from '../../engine/store';
import { useNotebook } from '../context';
import { Icon } from '../icons';
import { FIELD, IconButton, Note, PanelTitle, Pill, Switch } from '../parts';

export function SecretsPanel(): React.JSX.Element {
  const { view, doc } = useNotebook();
  const items = secrets.use((s) => s.items);
  colab.use((s) => s.access[doc.key]);
  const [shown, setShown] = useState<number[]>([]);
  const names = items.map(({ name }) => name);
  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })}>Secrets</PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-6'>
        <Note>
          Configure your code by storing environment variables, file paths or keys. Values stored here are
          private, visible only to you and the notebooks that you select.
        </Note>
        <Note className='mt-2'>Secret names cannot contain spaces.</Note>
        <ul className='mt-4 flex flex-col gap-3'>
          {items.map((item, i) => {
            const wrong = /\s/.test(item.name)
              ? 'Names cannot contain spaces.'
              : names.indexOf(item.name) !== i && item.name
                ? 'This name is already used.'
                : '';
            return (
              <li key={i} className='rounded-lg bg-(--c-card) p-3'>
                <div className='mb-2 flex items-center gap-2 text-xs text-(--c-quiet)'>
                  <Switch
                    label={`Notebook access to ${item.name || 'this secret'}`}
                    checked={hasAccess(doc.key, item.name)}
                    onChange={(on) => item.name && setAccess(doc.key, item.name, on)}
                  />
                  Notebook access
                  <span className='flex-1' />
                  <IconButton
                    icon={shown.includes(i) ? 'eyeOff' : 'eye'}
                    label={shown.includes(i) ? 'Hide value' : 'Show value'}
                    box={28}
                    size={18}
                    onClick={() => setShown((s) => (s.includes(i) ? s.filter((n) => n !== i) : [...s, i]))}
                  />
                  <IconButton
                    icon='copy'
                    label='Copy value'
                    box={28}
                    size={18}
                    onClick={() => void copyText(item.value).then(() => view.snack('Value copied'))}
                  />
                  <IconButton
                    icon='delete'
                    label={`Delete ${item.name || 'secret'}`}
                    box={28}
                    size={18}
                    onClick={() => {
                      secrets.set((s) => void s.items.splice(i, 1));
                      setShown([]);
                    }}
                  />
                </div>
                <input
                  aria-label='Name'
                  placeholder='Name'
                  autoComplete='off'
                  spellCheck={false}
                  value={item.name}
                  onChange={(event) => secrets.set((s) => void (s.items[i].name = event.target.value))}
                  className={cn(FIELD, 'h-9 font-mono')}
                />
                {wrong && <p className='mt-1 text-xs text-(--c-error)'>{wrong}</p>}
                <input
                  aria-label='Value'
                  placeholder='Value'
                  autoComplete='off'
                  data-1p-ignore
                  type={shown.includes(i) ? 'text' : 'password'}
                  value={item.value}
                  onChange={(event) => secrets.set((s) => void (s.items[i].value = event.target.value))}
                  className={cn(FIELD, 'mt-2 h-9 font-mono')}
                />
              </li>
            );
          })}
        </ul>
        <Pill
          tone='text'
          className='mt-2 h-9'
          onClick={() => secrets.set((s) => void s.items.push({ name: '', value: '' }))}
        >
          <Icon name='add' size={20} /> Add new secret
        </Pill>
        <Note className='mt-4'>Access your secret keys in Python via:</Note>
        <pre className='mt-2 overflow-x-auto rounded-lg bg-(--c-card) p-3 font-mono text-xs leading-5'>
          {`from google.colab import userdata\nuserdata.get('${names.find(Boolean) ?? 'secretName'}')`}
        </pre>
        <Note className='mt-4 text-xs'>
          Kept in this browser only. Use tokens from accounts of this world, not real ones.
        </Note>
      </div>
    </>
  );
}
