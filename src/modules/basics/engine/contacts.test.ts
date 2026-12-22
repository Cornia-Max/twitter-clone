import { describe, expect, it } from 'vitest';
import { allContacts, emptyDraft, removeContact, restoreContact, saveContact, trashed } from './contacts';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';

describe('the trash', () => {
  it('keeps a contact the player typed in, and gives it back whole', () => {
    const id = saveContact({
      ...emptyDraft(),
      first: 'Nora',
      last: 'Ekberg',
      phones: [{ value: '(415) 555-0133', label: 'Mobile' }]
    });
    removeContact(id);
    expect(allContacts()).toEqual([]);
    expect(trashed().map(({ entry }) => entry.first)).toEqual(['Nora']);
    restoreContact(id);
    expect(allContacts()).toMatchObject([{ id, name: 'Nora Ekberg', origin: 'own' }]);
    expect(trashed()).toEqual([]);
  });

  it('keeps somebody the phone only knew, and lets the phone know them again', () => {
    const drawn = persona('contacts-test');
    const { id } = rememberActor({ ...drawn, relation: { ...drawn.relation, familiarity: 40 } });
    const names = (): string[] => allContacts().flatMap((c) => (c.id === id ? c.origin : []));
    expect(names()).toEqual(['met']);
    removeContact(id);
    expect(names()).toEqual([]);
    expect(trashed().map(({ entry }) => entry.id)).toEqual([id]);
    restoreContact(id);
    expect(names()).toEqual(['met']);
    expect(trashed()).toEqual([]);
  });
});
