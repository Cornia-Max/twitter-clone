import { beforeEach, describe, expect, it } from 'vitest';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { persona } from '@/world/personas';
import { NOT_DONE } from '@/world/powers';
import { addressOf, letIn, linkOf, provideDrive } from './drive';
import { removeShared, shared, SHARED, sharingPowers } from './shared';

describe('files others share', () => {
  const friend = rememberActor(persona('drive-friend'));
  beforeEach(() => {
    shared.set((s) => void (s.items = []));
    mail.set((s) => void (s.items = []));
  });

  it('has nothing to offer without a Google Account', async () => {
    expect(sharingPowers(friend)).toEqual([]);
    await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
    expect(sharingPowers(friend)).toHaveLength(1);
  });

  it('turns their words into a real file, with a mail and a link that opens it', async () => {
    provideDrive();
    const [power] = sharingPowers(friend);
    expect(power.allow?.({ text: 'here is my plan' })).not.toBe(true);
    const text = 'budget.csv\nnote: as promised\n```csv\nitem,cost\ngpu,1200\n```';
    expect(power.allow?.({ text })).toBe(true);
    const done = await power.run({ text });
    const [item] = shared.get().items;
    expect(done).toContain(addressOf(item.id));
    expect(await vfs.readText(SHARED, item.path)).toBe('item,cost\ngpu,1200');
    expect(mail.get().items[0].text).toContain('as promised');
    expect(tryService('googleDrive')?.fileAt(addressOf(item.id))).toMatchObject({
      volume: SHARED,
      open: true
    });
    removeShared(item);
    expect(tryService('googleDrive')?.fileAt(addressOf(item.id))).toBeUndefined();
  });

  it('refuses an empty file in words', async () => {
    const [power] = sharingPowers(friend);
    expect(await power.run({ text: 'a.txt\n' })).toContain(NOT_DONE);
  });

  it('opens a file for the people it was shared with', () => {
    provideDrive();
    letIn('/plan.md', 'dana@example.com');
    const address = addressOf(linkOf('/plan.md')![0]);
    expect(tryService('googleDrive')?.fileAt(address)?.open).toBe(true);
    letIn('/plan.md', 'dana@example.com', false);
    expect(tryService('googleDrive')?.fileAt(address)?.open).toBe(false);
  });
});
