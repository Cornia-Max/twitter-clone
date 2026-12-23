import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { accountsState, createAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { companies } from '@/world/company';
import { cabinet } from '@/world/papers';
import { player } from '@/world/player';
import { createDraft, getMail, saveDraft } from './compose';
import { attachedPapers, papersDue, setPapers } from './helper';

vi.mock('@/brain', async (real) => ({ ...(await real<object>()), brainAvailable: () => false }));

let draftId = '';
beforeEach(async () => {
  for (const slice of [mail, accountsState, companies, cabinet, player]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      name: 'Alex Rivera',
      birthday: '1990-01-02',
      home: {
        city: 'Kingston',
        region: 'Kingston',
        country: 'Jamaica',
        countryCode: 'JM',
        lat: 18,
        lon: -76.8
      }
    } as never;
  });
  companies.set((s) => {
    s.items.co = {
      id: 'co',
      name: 'Larkfield',
      legalName: 'Larkfield LLC',
      type: 'LLC',
      state: 'Delaware',
      status: 'active',
      description: 'Trains language models',
      address: 'Kingston, Jamaica',
      filedAt: Date.UTC(2026, 10, 1),
      incorporatedAt: Date.UTC(2026, 10, 1),
      sharesAuthorized: 100,
      holders: [{ name: 'Alex Rivera', shares: 100, class: 'common' }]
    } as never;
    s.currentId = 'co';
  });
  provide('register', {
    papers: () => [],
    filings: () => [],
    registeredAgent: () => 'Harvard Business Services, Inc.',
    registeredOffice: () => '16192 Coastal Highway, Lewes, DE 19958'
  } as never);
  const me = await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  draftId = createDraft({}, me)!.id;
  saveDraft(draftId, {
    attachments: [{ id: 'own', name: 'holiday.jpg', mime: 'image/jpeg', sizeBytes: 9, url: '' }]
  });
});
const names = (): string[] => getMail(draftId)?.attachments?.map(({ name }) => name) ?? [];

it('attaches exactly the papers of the chosen answer and leaves the files of the player alone', async () => {
  await setPapers(draftId, ['owners', 'owner_id']);
  expect(names()).toEqual(['holiday.jpg', 'List of owners.pdf', "Copy of the owner's ID.pdf"]);
  expect(attachedPapers(getMail(draftId))).toEqual(['owners', 'owner_id']);
  await setPapers(draftId, ['owners']);
  expect(names()).toEqual(['holiday.jpg', 'List of owners.pdf']);
  await setPapers(draftId, []);
  expect(names()).toEqual(['holiday.jpg']);
});
it('follows the last choice, however fast one changes', async () => {
  const first = setPapers(draftId, ['owners', 'owner_id']);
  void setPapers(draftId, ['owner_id']);
  expect(papersDue.get().byDraft[draftId]).toEqual(['owner_id']);
  void setPapers(draftId, []);
  await first;
  expect(names()).toEqual(['holiday.jpg']);
  expect(papersDue.get().byDraft).toEqual({});
});
