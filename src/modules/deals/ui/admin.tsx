import { useState } from 'react';
import { signOut } from '@/world/accounts';
import { deals } from '../engine/state';
import { AdoptDialog } from './adopt';
import { SERVICE } from './login';
import { Button } from './parts';
import { Mark } from './signature';
import type { SimAccount } from '@/contracts/identity';

/** The player's profile: name, address and the signature used on documents. */
export function Admin({ account }: { account: SimAccount }): React.JSX.Element {
  const { signature } = deals.use((s) => ({ signature: s.signature }));
  const [editing, setEditing] = useState(false);
  return (
    <div className='mx-auto max-w-[720px] px-4 py-6 @4xl:px-8 @4xl:py-8'>
      <h1 className='text-[24px] leading-9 font-light text-[#130032] @4xl:text-[28px]'>My Profile</h1>
      <dl className='mt-6 rounded-[8px] border border-[#19182326] bg-white px-5 py-2 text-[14px]'>
        {[
          ['Name', account.displayName],
          ['Email', account.email ?? '']
        ].map(([label, value]) => (
          <div
            key={label}
            className='flex justify-between gap-6 border-b border-[#19182326] py-3 last:border-0'
          >
            <dt className='text-[#130032b3]'>{label}</dt>
            <dd className='min-w-0 truncate'>{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className='mt-8 text-[20px] leading-7'>Signatures</h2>
      <div className='mt-3 rounded-[8px] border border-[#19182326] bg-white p-5'>
        {signature ? (
          <div className='grid grid-cols-[1fr_100px] gap-6'>
            {[false, true].map((initials) => (
              <div key={String(initials)} className='min-w-0 border-l-2 border-[#4c00ff] pl-3'>
                <p className='text-[10px] font-semibold'>{initials ? 'Initial' : 'Signed by:'}</p>
                <span className='block pt-1'>
                  <Mark style={signature} initials={initials} height={36} />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className='text-[14px]'>You have not created a signature yet.</p>
        )}
        <Button small look='outline' className='mt-5' onClick={() => setEditing(true)}>
          {signature ? 'Edit' : 'Create Signature'}
        </Button>
      </div>
      <Button look='soft' className='mt-8' onClick={() => signOut(SERVICE)}>
        Log Out
      </Button>
      <AdoptDialog
        open={editing}
        action='Create'
        onClose={() => setEditing(false)}
        onAdopt={(style) => {
          deals.set((s) => void (s.signature = style));
          setEditing(false);
        }}
      />
    </div>
  );
}
