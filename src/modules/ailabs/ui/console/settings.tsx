import { useState } from 'react';
import { openApp, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { signOut } from '@/world/accounts';
import { edit } from '../../engine/dev/orgs';
import { FIELD, Main, Outline } from '../chat/kit';
import { Card, PageBody, useConsole } from './kit';
import { HELP, NAMES } from './vendor';

export function Settings(): React.JSX.Element {
  const { org, vendor, info, account } = useConsole();
  const [name, setName] = useState(org.name);
  const changed = name.trim() && name.trim() !== org.name;
  return (
    <PageBody title={NAMES[vendor].settings}>
      <div className='grid max-w-2xl gap-4'>
        <Card>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              edit(org.id, (draft) => void (draft.name = name.trim()));
              toast('Saved');
            }}
          >
            <label className='grid gap-1.5'>
              <span className='font-medium'>Organization name</span>
              <input
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={FIELD}
              />
            </label>
            <Main type='submit' className='mt-3' disabled={!changed}>
              Save
            </Main>
          </form>
        </Card>
        <Card>
          <h2 className='font-medium'>Organization ID</h2>
          <div className='mt-2 flex items-center gap-2'>
            <code className='min-w-0 flex-1 truncate rounded-lg bg-(--hover) px-3 py-2 font-mono text-[13px]'>
              {org.id}
            </code>
            <Outline
              onClick={() =>
                void copyText(org.id).then((ok) => toast(ok ? 'Copied' : 'Copying is not allowed here'))
              }
            >
              Copy
            </Outline>
          </div>
        </Card>
        <Card>
          <h2 className='font-medium'>{account.displayName}</h2>
          <p className='text-(--soft)'>{account.email}</p>
          <div className='mt-3 flex flex-wrap gap-2'>
            <Outline
              onClick={() =>
                openApp(
                  'gmail',
                  `/compose?to=${encodeURIComponent(HELP[vendor])}&subject=${encodeURIComponent(`${info.name}: ${org.name}`)}`
                )
              }
            >
              Write to support
            </Outline>
            <Outline className='text-(--danger)!' onClick={() => signOut(info.service)}>
              Log out
            </Outline>
          </div>
        </Card>
      </div>
    </PageBody>
  );
}
