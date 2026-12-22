import { useEffect } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { actors, findActor, getActor } from '@/world/actors';
import { activeEmployees, currentCompany } from '@/world/company';
import { pictureOf } from '@/world/pictures/face';
import { getPlayer } from '@/world/player';
import { contactsState } from './contacts-state';
import { actorAt, handOutNumbers, isPerson, knows, nameOfEntry } from './directory';
import { numberKey } from './numbers';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Entry, Labelled } from './contacts-state';

export interface Contact {
  id: Id;
  actorId?: Id;
  name: string;
  first: string;
  last: string;
  photo?: string;
  company?: string;
  title?: string;
  phones: Labelled[];
  emails: Labelled[];
  address?: string;
  birthday?: string;
  website?: string;
  notes?: string;
  handles: Actor['handles'];
  favourite: boolean;
  labels: string[];
  /** Where it comes from: the player typed it in, or the phone knows them from somewhere. */
  origin: 'own' | 'met';
  /** Real organisation or public figure. */
  real: boolean;
  business: boolean;
  lastContactAt?: number;
}

const splitName = (name: string): [string, string] => {
  const words = name.trim().split(/\s+/);
  return words.length < 2 ? [words[0] ?? '', ''] : [words.slice(0, -1).join(' '), words.at(-1) ?? ''];
};

function fromActor(actor: Actor, entry: Entry | undefined): Contact {
  const { favourites, labels } = contactsState.get();
  const [first, last] = isPerson(actor) ? splitName(actor.name) : [actor.name, ''];
  const job = activeEmployees().find(({ actorId }) => actorId === actor.id);
  const id = entry?.id ?? actor.id;
  const mail = actor.handles.email;
  const own = Object.keys(labels).filter((label) => labels[label].includes(id));
  return {
    id,
    actorId: actor.id,
    first: entry?.first ?? first,
    last: entry?.last ?? last,
    name: (entry && nameOfEntry(entry)) || actor.name,
    photo: entry?.photo ?? pictureOf({ actor }),
    company: entry?.company ?? (job ? currentCompany()?.name : undefined),
    title: entry?.title ?? job?.title ?? (isPerson(actor) ? actor.occupation : undefined),
    phones: entry?.phones ?? [
      ...(actor.handles.phone
        ? [{ value: actor.handles.phone, label: isPerson(actor) ? 'Mobile' : 'Main' }]
        : [])
    ],
    emails: entry?.emails ?? (mail?.includes('@') ? [{ value: mail, label: job ? 'Work' : 'Home' }] : []),
    address: entry?.address,
    birthday: entry?.birthday,
    website: entry?.website ?? actor.website,
    notes: entry?.notes,
    handles: actor.handles,
    favourite: favourites.includes(id),
    labels: job ? [...own, 'Coworkers'] : own,
    origin: 'met',
    real: actor.real,
    business: !isPerson(actor),
    lastContactAt: actor.relation.lastContactAt
  };
}

/** Who is behind a contact the player typed in: whoever has one of its addresses or numbers. */
export const actorBehind = ({ actorId, emails, phones }: Pick<Contact, 'actorId' | 'emails' | 'phones'>) =>
  actorId ??
  [
    ...emails.map(({ value }) => findActor('email', value)),
    ...phones.map(({ value }) => actorAt(value))
  ].find(Boolean)?.id;

function fromEntry(entry: Entry): Contact {
  const actor = getActor(actorBehind(entry) ?? '');
  const { favourites, labels } = contactsState.get();
  return {
    id: entry.id,
    first: entry.first,
    last: entry.last,
    name: nameOfEntry(entry) || entry.emails[0]?.value || entry.phones[0]?.value || '(No name)',
    photo: entry.photo ?? pictureOf({ actor }),
    company: entry.company,
    title: entry.title,
    phones: entry.phones,
    emails: entry.emails,
    address: entry.address,
    birthday: entry.birthday,
    website: entry.website,
    notes: entry.notes,
    handles: {},
    favourite: favourites.includes(entry.id),
    labels: Object.keys(labels).filter((label) => labels[label].includes(entry.id)),
    origin: 'own',
    real: false,
    business: !entry.first && !entry.last && !!entry.company
  };
}

/** Everybody in the phone: who the player typed in, and who they really have to do with. */
export function allContacts(): Contact[] {
  const { own, removed, sort } = contactsState.get();
  const entries = Object.values(own);
  const list = entries.map((entry) => {
    const actor = entry.actorId && getActor(entry.actorId);
    return actor ? fromActor(actor, entry) : fromEntry(entry);
  });
  const taken = new Set(entries.flatMap(({ actorId }) => actorId ?? []));
  for (const actor of Object.values(actors.get().byId))
    if (!taken.has(actor.id) && !removed.includes(actor.id) && actor.simulatable && knows(actor))
      list.push(fromActor(actor, undefined));
  const key = (c: Contact): string => (sort === 'last' && c.last ? `${c.last} ${c.first}` : c.name);
  return list.sort((a, b) => key(a).localeCompare(key(b), 'en', { sensitivity: 'base' }));
}

export function useContacts(): Contact[] {
  contactsState.use();
  // Relations change with every message; the list only with who is in it and what they are called.
  actors.use((s) =>
    Object.values(s.byId)
      .filter(knows)
      .map((a) => `${a.id}|${a.name}|${a.avatarUrl}|${a.handles.phone}|${a.relation.lastContactAt}`)
      .join('\n')
  );
  useEffect(handOutNumbers);
  return allContacts();
}

export function contactOf(id: Id): Contact | undefined {
  const known = allContacts().find((c) => c.id === id || c.actorId === id);
  if (known) return known;
  const actor = getActor(id);
  return actor ? fromActor(actor, undefined) : undefined;
}

export const letterOf = (contact: Contact): string => {
  const { sort } = contactsState.get();
  const word = sort === 'last' && contact.last ? contact.last : contact.name;
  const letter = word
    .normalize('NFD')
    .match(/[\p{L}]/u)?.[0]
    .toUpperCase();
  return letter && /^\p{L}/u.test(word.normalize('NFD')) ? letter : '#';
};

export function findContacts(all: Contact[], query: string): Contact[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return all;
  const digits = wanted.replace(/\D/g, '');
  return all.filter(
    (c) =>
      [c.name, c.company, c.title, ...c.emails.map(({ value }) => value), ...Object.values(c.handles)].some(
        (text) =>
          text?.toLowerCase().startsWith(wanted) ||
          text?.toLowerCase().includes(` ${wanted}`) ||
          (wanted.length > 2 && text?.toLowerCase().includes(wanted))
      ) ||
      (digits.length > 2 && c.phones.some(({ value }) => numberKey(value).includes(digits)))
  );
}

/* ----------------------------------------------------- changes ---------------------------------------------------- */

export type Draft = Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>;

export const emptyDraft = (): Draft => ({ first: '', last: '', phones: [], emails: [] });

export const draftOf = (c: Contact): Draft => ({
  actorId: c.actorId,
  first: c.first,
  last: c.last,
  company: c.company,
  title: c.title,
  phones: c.phones.map((p) => ({ ...p })),
  emails: c.emails.map((e) => ({ ...e })),
  address: c.address,
  birthday: c.birthday,
  website: c.website,
  notes: c.notes,
  photo: c.photo
});

export function saveContact(draft: Draft, id?: Id): Id {
  const now = clock.now();
  const key = id ?? newId('contact');
  const clean = (rows: Labelled[]): Labelled[] =>
    rows.map((r) => ({ ...r, value: r.value.trim() })).filter((r) => r.value);
  contactsState.set((s) => {
    s.own[key] = {
      ...draft,
      phones: clean(draft.phones),
      emails: clean(draft.emails),
      id: key,
      createdAt: s.own[key]?.createdAt ?? now,
      updatedAt: now
    };
    s.removed = s.removed.filter((actorId) => actorId !== draft.actorId);
  });
  return key;
}

export function removeContact(id: Id): void {
  const at = clock.now();
  const known = contactOf(id);
  contactsState.set((s) => {
    const entry = s.own[id];
    const actorId = entry?.actorId ?? (getActor(id) ? id : undefined);
    if (entry) {
      s.trash = [{ entry, at }, ...s.trash].slice(0, 100);
      delete s.own[id];
    } else if (known) {
      const shown = { ...draftOf(known), id, createdAt: at, updatedAt: at };
      s.trash = [{ entry: shown, at, met: true as const }, ...s.trash].slice(0, 100);
    }
    if (actorId && !s.removed.includes(actorId)) s.removed.push(actorId);
    s.favourites = s.favourites.filter((f) => f !== id);
    for (const label of Object.keys(s.labels)) s.labels[label] = s.labels[label].filter((c) => c !== id);
  });
}

export const trashed = (): { entry: Entry; at: number }[] =>
  contactsState.get().trash.filter(({ at }) => clock.now() - at < 30 * DAY);

export function restoreContact(id: Id): void {
  contactsState.set((s) => {
    const found = s.trash.find(({ entry }) => entry.id === id);
    if (!found) return;
    s.trash = s.trash.filter((t) => t !== found);
    if (!found.met) s.own[id] = found.entry;
    s.removed = s.removed.filter((r) => r !== found.entry.actorId);
  });
}

export function toggleFavourite(id: Id): void {
  contactsState.set((s) => {
    s.favourites = s.favourites.includes(id) ? s.favourites.filter((f) => f !== id) : [...s.favourites, id];
  });
}

export function setLabels(id: Id, labels: string[]): void {
  contactsState.set((s) => {
    for (const label of labels) s.labels[label] ??= [];
    for (const label of Object.keys(s.labels)) {
      const others = s.labels[label].filter((c) => c !== id);
      s.labels[label] = labels.includes(label) ? [...others, id] : others;
    }
  });
}

/* ------------------------------------------------- blocked numbers ------------------------------------------------ */

export const isBlocked = (number: string): boolean => contactsState.get().blocked.includes(numberKey(number));

export function setBlocked(number: string, blocked: boolean): void {
  const key = numberKey(number);
  contactsState.set((s) => {
    s.blocked = [...s.blocked.filter((b) => b !== key), ...(blocked ? [key] : [])];
  });
}

/* ----------------------------------------------------- merge ------------------------------------------------------ */

/** Entries that are the same person twice: the same name, number or address. */
export function duplicates(all: Contact[] = allContacts()): Contact[][] {
  const { notSame } = contactsState.get();
  const groups: Contact[][] = [];
  const same = (a: Contact, b: Contact): boolean =>
    a.name.toLowerCase() === b.name.toLowerCase() ||
    a.phones.some((p) => b.phones.some((q) => numberKey(p.value) === numberKey(q.value))) ||
    a.emails.some((p) => b.emails.some((q) => p.value.toLowerCase() === q.value.toLowerCase()));
  for (const contact of all) {
    const group = groups.find((g) => g.some((other) => same(contact, other)));
    if (group) group.push(contact);
    else groups.push([contact]);
  }
  return groups.filter((g) => g.length > 1 && !notSame.includes(pairKey(g)));
}

const pairKey = (group: Contact[]): string =>
  group
    .map(({ id }) => id)
    .sort()
    .join('+');

export function keepApart(group: Contact[]): void {
  contactsState.set((s) => void s.notSame.push(pairKey(group)));
}

export function merge(group: Contact[]): Id {
  const main = group.find(({ actorId }) => actorId) ?? group[0];
  const others = group.filter((c) => c !== main);
  const rows = (pick: (c: Contact) => Labelled[], key: (value: string) => string): Labelled[] => {
    const seen = new Set<string>();
    return [main, ...others].flatMap(pick).filter(({ value }) => {
      const known = seen.has(key(value));
      seen.add(key(value));
      return !known;
    });
  };
  const first = <K extends keyof Draft>(field: K): Draft[K] =>
    [main, ...others].map((c) => draftOf(c)[field]).find(Boolean) as Draft[K];
  const id = saveContact(
    {
      ...draftOf(main),
      phones: rows((c) => c.phones, numberKey),
      emails: rows(
        (c) => c.emails,
        (v) => v.toLowerCase()
      ),
      company: first('company'),
      title: first('title'),
      address: first('address'),
      birthday: first('birthday'),
      website: first('website'),
      photo: first('photo'),
      notes: [main, ...others].flatMap(({ notes }) => notes ?? []).join('\n') || undefined
    },
    main.id
  );
  const labels = [...new Set(group.flatMap((c) => c.labels))].filter((l) => l !== 'Coworkers');
  const favourite = group.some((c) => c.favourite);
  for (const other of others) removeContact(other.id);
  setLabels(id, labels);
  if (favourite && !contactsState.get().favourites.includes(id)) toggleFavourite(id);
  return id;
}

/** Entries as a vCard file, and back. */
export function toVcard(c: Contact): string {
  const safe = (text = ''): string => text.replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${safe(c.last)};${safe(c.first)};;;`,
    `FN:${safe(c.name)}`,
    c.company && `ORG:${safe(c.company)}`,
    c.title && `TITLE:${safe(c.title)}`,
    ...c.phones.map((p) => `TEL;TYPE=${p.label.toUpperCase()}:${p.value}`),
    ...c.emails.map((e) => `EMAIL;TYPE=${e.label.toUpperCase()}:${e.value}`),
    c.address && `ADR;TYPE=HOME:;;${safe(c.address)};;;;`,
    c.birthday && `BDAY:${c.birthday}`,
    c.website && `URL:${c.website}`,
    c.notes && `NOTE:${safe(c.notes)}`,
    'END:VCARD'
  ]
    .filter(Boolean)
    .join('\r\n');
}

export function fromVcards(text: string): Draft[] {
  const plain = (value: string): string => value.replace(/\\n/gi, '\n').replace(/\\([\\;,])/g, '$1');
  return text
    .replace(/\r?\n[ \t]/g, '')
    .split(/BEGIN:VCARD/i)
    .slice(1)
    .map((card) => {
      const draft = emptyDraft();
      for (const line of card.split(/\r?\n/)) {
        const [, head, value] = /^([^:]+):(.*)$/.exec(line) ?? [];
        if (!head || !value) continue;
        const name = head.split(';')[0].replace(/^.*\./, '').toUpperCase();
        const type = /TYPE=([A-Z]+)/i.exec(head)?.[1].toLowerCase() ?? 'mobile';
        const label = type === 'cell' ? 'Mobile' : type[0].toUpperCase() + type.slice(1);
        if (name === 'N') [draft.last, draft.first] = value.split(/(?<!\\);/).map(plain) as [string, string];
        else if (name === 'FN' && !draft.first && !draft.last)
          [draft.first, draft.last] = splitName(plain(value));
        else if (name === 'TEL') draft.phones.push({ value: value.replace(/^tel:/i, ''), label });
        else if (name === 'EMAIL')
          draft.emails.push({ value, label: ['Home', 'Work'].includes(label) ? label : 'Home' });
        else if (name === 'ORG') draft.company = plain(value.split(/(?<!\\);/)[0]);
        else if (name === 'TITLE') draft.title = plain(value);
        else if (name === 'ADR')
          draft.address = value
            .split(/(?<!\\);/)
            .map(plain)
            .filter(Boolean)
            .join(', ');
        else if (name === 'BDAY') draft.birthday = value.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
        else if (name === 'URL') draft.website = value;
        else if (name === 'NOTE') draft.notes = plain(value);
      }
      return draft;
    })
    .filter((d) => d.first || d.last || d.company || d.phones.length || d.emails.length);
}

/** The player's own card. */
export function ownCard(): Contact | null {
  const me = getPlayer();
  if (!me) return null;
  return {
    id: 'me',
    name: `${me.firstName} ${me.lastName}`.trim(),
    first: me.firstName,
    last: me.lastName,
    photo: me.avatarUrl,
    phones: [{ value: me.phone, label: 'Mobile' }],
    emails: [],
    birthday: me.birthday,
    handles: {},
    favourite: false,
    labels: [],
    origin: 'own',
    real: false,
    business: false
  };
}
