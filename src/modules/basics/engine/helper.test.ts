import { expect, it } from 'vitest';
import { receiveSms, sms } from '@/world/comms';
import { readTalk } from '@/world/helper';
import { startHelping } from './helper';

it('knows who writes, also from a number that is not their own', async () => {
  const stop = startHelping();
  receiveSms({ thread: '+1 (503) 555-0147', actorId: 'dale', body: 'The price holds until tomorrow.' });
  expect(await readTalk('messages', '+1 (503) 555-0147')).toMatchObject({ actorId: 'dale' });
  sms.reset();
  stop();
});
