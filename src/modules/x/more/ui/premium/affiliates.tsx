import { useState } from 'react';
import { PayWith } from '@/ui/pay-with';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { useMe, useMyAccounts } from '../../../engine';
import { DialogHeader, to, useActions, useNav, UserCell, XButton, XDialog } from '../../../ui';
import { AFFILIATE_MONTH } from '../../engine/plans';
import { addAffiliate, removeAffiliate, useMembership } from '../../engine/premium';
import type { XAccount } from '@/contracts/social';

/** The accounts a verified organisation vouches for. Its logo stands next to their names. */
export function Affiliates(): React.JSX.Element | null {
  const { navigate } = useNav();
  const { toast, confirm } = useActions();
  const membership = useMembership();
  const me = useMe();
  const mine = useMyAccounts().filter(({ id }) => id !== me?.id);
  const known = useMethodOnFile('x-ads');
  const [adding, setAdding] = useState<XAccount>();
  const [source, setSource] = useState(known);
  const [error, setError] = useState<string>();
  if (!me || !membership) return null;
  const affiliated = membership.affiliates ?? [];
  const free = !affiliated.length;
  const invite = (): void => {
    if (!adding) return;
    const method = source ?? known;
    if (!free && !method) return setError('Choose how to pay.');
    const result = addAffiliate(adding.id, method ?? undefined);
    if (!result.ok) return setError(result.message);
    if (method) setMethodOnFile('x-ads', method);
    toast(`@${adding.handle} is affiliated with ${me.name}.`);
    setAdding(undefined);
  };
  return (
    <section>
      <h2 className='text-xl font-extrabold'>Affiliates</h2>
      <p className='mt-1 mb-2 text-(--x-dim)'>
        Affiliated accounts get a blue checkmark and your logo next to their name. The first is included,
        every other is {usd(AFFILIATE_MONTH)} a month.
      </p>
      {me.verified !== 'gold' && (
        <p className='mb-2 rounded-xl bg-(--x-card) px-4 py-3'>
          You can add affiliates once X has reviewed your organization.
        </p>
      )}
      <div className='-mx-4'>
        {mine.map((account) => {
          const on = affiliated.some(({ accountId }) => accountId === account.id);
          return (
            <UserCell
              key={account.id}
              account={account}
              bio={false}
              action={
                <XButton
                  size='sm'
                  look={on ? 'outline-danger' : 'solid'}
                  disabled={!on && me.verified !== 'gold'}
                  onClick={() => {
                    setError(undefined);
                    if (!on) return setAdding(account);
                    confirm({
                      title: `Remove @${account.handle}?`,
                      text: 'Its checkmark and your logo disappear from its profile.',
                      confirm: 'Remove',
                      danger: true,
                      run: () => removeAffiliate(account.id)
                    });
                  }}
                >
                  {on ? 'Remove' : 'Add'}
                </XButton>
              }
            />
          );
        })}
      </div>
      {!mine.length && (
        <div className='mt-3 flex items-center justify-between gap-3'>
          <span className='text-(--x-dim)'>Only accounts of yours can accept, and this is the only one.</span>
          <XButton size='sm' look='outline' onClick={() => navigate(to.signup)}>
            Create one
          </XButton>
        </div>
      )}
      <XDialog open={!!adding} onClose={() => setAdding(undefined)} label='Add affiliate'>
        <DialogHeader title='Add affiliate' onClose={() => setAdding(undefined)} />
        <div className='flex flex-col gap-4 p-4'>
          <p>
            <b>@{adding?.handle}</b> will show the logo of {me.name}.{' '}
            {free
              ? 'This one is included in your plan.'
              : `${usd(AFFILIATE_MONTH)} a month until you remove it.`}
          </p>
          {!free && <PayWith value={source ?? known} onChange={setSource} autoSelect />}
          {error && (
            <p role='alert' className='text-(--x-danger)'>
              {error}
            </p>
          )}
          <XButton look='accent' size='lg' onClick={invite}>
            {free ? 'Add' : `Pay ${usd(AFFILIATE_MONTH)} and add`}
          </XButton>
        </div>
      </XDialog>
    </section>
  );
}
