import { useState } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { RelativeTime } from '@/ui/format';
import { createToken, deleteToken, opens } from '../engine/access';
import { vercel } from '../engine/state';
import { Button, Input, Select } from '../kit/controls';
import { CopyIcon, Setting } from '../kit/surface';

type Life = '7' | '30' | '90' | 'never';
const LIVES: { value: Life; label: string }[] = [
  { value: '7', label: '7 Days' },
  { value: '30', label: '30 Days' },
  { value: '90', label: '90 Days' },
  { value: 'never', label: 'No Expiration' }
];

/** Keys for the command line. Whoever has one can change and deploy every project. */
export function Tokens(): React.JSX.Element {
  const { tokens } = vercel.use((s) => ({ tokens: s.tokens }));
  const [name, setName] = useState('');
  const [life, setLife] = useState<Life>('30');
  // Shown once, until the page is left.
  const [made, setMade] = useState<string | null>(null);
  const live = tokens.filter(({ deletedAt }) => !deletedAt);
  return (
    <>
      <Setting
        title='Create Token'
        text='A token signs in the Vercel CLI on any machine. Whoever has it can change and deploy all of your projects.'
        note='It is shown only once, right after you create it.'
        action={
          <Button
            size='small'
            disabled={!name.trim()}
            onClick={() => {
              setMade(createToken(name, life === 'never' ? undefined : clock.now() + Number(life) * DAY));
              setName('');
            }}
          >
            Create
          </Button>
        }
      >
        <div className='grid gap-3 @lg:grid-cols-[1fr_180px]'>
          <Input
            value={name}
            maxLength={60}
            aria-label='Token name'
            placeholder='What is this token for?'
            onChange={(event) => setName(event.target.value)}
          />
          <Select label='Expiration' value={life} onChange={setLife} options={LIVES} />
        </div>
        {made && (
          <div className='mt-4 flex items-center gap-2 rounded-md bg-(--hover) px-3 py-2'>
            <code className='min-w-0 flex-1 font-[family-name:var(--mono)] text-[13px] break-all'>
              {made}
            </code>
            <CopyIcon text={made} label='Copy token' />
          </div>
        )}
      </Setting>
      <Setting title='Tokens' text={live.length ? undefined : 'You have not created a token yet.'}>
        {live.length > 0 && (
          <ul className='rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
            {live.map((token) => (
              <li
                key={token.id}
                className='flex flex-wrap items-center gap-3 border-t border-(--edge) px-4 py-3 first:border-t-0'
              >
                <span className='min-w-0 flex-1 basis-40'>
                  <span className='block truncate font-medium'>{token.name}</span>
                  <span className='block text-(--muted)'>
                    …{token.end} ·{' '}
                    {!opens(token) ? (
                      'Expired'
                    ) : token.lastUsedAt ? (
                      <>
                        Last used <RelativeTime at={token.lastUsedAt} style='long' />
                      </>
                    ) : (
                      'Never used'
                    )}
                  </span>
                </span>
                <Button size='small' look='secondary' onClick={() => deleteToken(token.id)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Setting>
    </>
  );
}
