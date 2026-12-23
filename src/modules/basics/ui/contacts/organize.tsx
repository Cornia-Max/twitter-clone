import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { basename, vfs } from '@/kernel/vfs';
import { isInstalled, openApp, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { pickFile } from '@/ui/file-picker';
import { freePath, PHONE } from '@/ui/phone-files';
import { useAccount } from '@/world/accounts';
import {
  duplicates,
  fromVcards,
  keepApart,
  merge,
  restoreContact,
  saveContact,
  toVcard,
  trashed,
  useContacts
} from '../../engine/contacts';
import { contactsState } from '../../engine/contacts-state';
import { prettyNumber } from '../../engine/numbers';
import { nameOfEntry } from '../../engine/directory';
import { ask } from '../root';
import { askText, Btn, Check, confirmThat, Empty, Face, Icon, IconBtn, M3, More, Setting, TAP } from '../kit';
import type { Contact } from '../../engine/contacts';
import type { SurfaceProps } from '@/contracts/module';

export function Organize({
  contacts,
  navigate
}: {
  contacts: Contact[];
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const google = useAccount('google');
  const twice = duplicates(contacts).length;
  const gone = trashed().length;

  const load = async (): Promise<void> => {
    const file = await pickFile({ accept: '.vcf,text/vcard', title: 'Import contacts' });
    if (!file) return;
    const cards = fromVcards(await vfs.readText(file.volume, file.path));
    for (const card of cards) saveContact(card);
    toast(
      cards.length
        ? `${cards.length} ${cards.length === 1 ? 'contact' : 'contacts'} imported`
        : 'There are no contacts in this file'
    );
  };
  const store = async (): Promise<void> => {
    const path = await freePath(PHONE, '/Download/contacts.vcf');
    await vfs.write(PHONE, path, contacts.map(toVcard).join('\r\n'));
    toast(
      `Saved as ${basename(path)} in Downloads`,
      isInstalled('files') ? { label: 'Open', run: () => openApp('files', '/Download') } : undefined
    );
  };

  return (
    <>
      <h2 className='px-4 pt-5 pb-3 text-sm font-medium'>{google ? 'Google' : 'Device'}</h2>
      <div className='mx-2.5 rounded-xl bg-(--surface) p-4'>
        <p className='flex items-center gap-3 text-sm'>
          {google ? (
            <Face name={google.displayName} src={google.avatarUrl} own size={24} />
          ) : (
            <Icon name='smartphone' className='text-(--sub)' />
          )}
          {google?.email ?? 'Saved on this phone only'}
        </p>
        <p className='mt-2'>
          <span className='text-[28px]'>{contacts.length}</span>{' '}
          {contacts.length === 1 ? 'contact' : 'contacts'}{' '}
          {google ? 'in your Google Account' : 'on this device'}
        </p>
        {google && (
          <p className='mt-1 flex items-center gap-2 text-sm text-(--sub)'>
            <Icon name='cloud_done' size={18} className='text-(--primary)' /> Up to date
          </p>
        )}
      </div>
      <div className='mx-2.5 mt-3 space-y-0.5 overflow-hidden rounded-xl *:bg-(--surface) *:px-4!'>
        <Setting
          icon='merge'
          title='Merge & fix'
          text={
            twice
              ? `${twice} ${twice === 1 ? 'person' : 'people'} with duplicate listings`
              : 'Easy ways to fix up your contacts'
          }
          onClick={() => navigate('/merge')}
        />
        <Setting
          icon='label'
          title='Labels'
          text='Put people in groups'
          onClick={() => navigate('/labels')}
        />
        <Setting
          icon='download'
          title='Import'
          text='Add contacts from a .vcf file'
          onClick={() => void load()}
        />
        <Setting
          icon='save'
          title='Export'
          text='Save all contacts to a .vcf file'
          onClick={() => void store()}
        />
        <Setting
          icon='block'
          title='Blocked numbers'
          text='Numbers that cannot call or text you'
          onClick={() => openApp('messages', '/settings')}
        />
        <Setting
          icon='delete'
          title='Trash'
          text={
            gone
              ? `${gone} deleted ${gone === 1 ? 'contact' : 'contacts'}`
              : 'Contacts deleted in the last 30 days'
          }
          onClick={() => navigate('/trash')}
        />
      </div>
    </>
  );
}

const Page = ({
  title,
  back,
  children,
  menu
}: {
  title: string;
  back: () => void;
  children: React.ReactNode;
  menu?: React.ReactNode;
}): React.JSX.Element => (
  <section className='flex h-full flex-col'>
    <header className='flex h-16 shrink-0 items-center px-1'>
      <IconBtn icon='arrow_back' label='Back' onClick={back} />
      <h1 className='flex-1 px-2 text-[22px]'>{title}</h1>
      {menu}
    </header>
    <div className='min-h-0 flex-1 overflow-y-auto pb-10'>
      <div className='mx-auto max-w-[40rem] px-3'>{children}</div>
    </div>
  </section>
);

export function MergeAndFix({ back }: { back: () => void }): React.JSX.Element {
  const contacts = useContacts();
  const groups = duplicates(contacts);
  return (
    <Page
      title='Merge duplicates'
      back={back}
      menu={
        groups.length > 1 && (
          <More
            items={[
              {
                label: 'Merge all',
                onSelect: () =>
                  void confirmThat({
                    title: `Merge ${groups.length} duplicates?`,
                    text: 'Numbers, addresses and notes are all kept.',
                    yes: 'Merge all'
                  }).then((yes) => {
                    if (!yes) return;
                    groups.forEach((g) => merge(g));
                    toast(`${groups.length} contacts merged`);
                  })
              }
            ]}
          />
        )
      }
    >
      {groups.map((group) => (
        <article
          key={group.map((c) => c.id).join()}
          className='mb-3 rounded-xl border border-(--line) bg-(--surface)'
        >
          <h2 className='px-4 pt-4 pb-2 font-medium'>{group[0].name}</h2>
          {group.map((c) => (
            <div key={c.id} className='flex items-center gap-4 px-4 py-2'>
              <Face name={c.name} src={c.photo} business={c.business} />
              <span className='min-w-0'>
                <span className='block truncate'>{c.name}</span>
                <span className='block truncate text-sm text-(--sub)'>
                  {[c.phones[0] && prettyNumber(c.phones[0].value), c.emails[0]?.value]
                    .filter(Boolean)
                    .join(' • ') || 'No details'}
                </span>
              </span>
            </div>
          ))}
          <div className='flex justify-end gap-1 p-2'>
            <Btn onClick={() => keepApart(group)}>Dismiss</Btn>
            <Btn
              onClick={() => {
                merge(group);
                toast('Contacts merged');
              }}
            >
              Merge
            </Btn>
          </div>
        </article>
      ))}
      {!groups.length && (
        <Empty icon='task_alt' title='No duplicates' text='Every person is in your contacts once' />
      )}
    </Page>
  );
}

export function TrashPage({ back }: { back: () => void }): React.JSX.Element {
  contactsState.use();
  const gone = trashed();
  return (
    <Page
      title='Trash'
      back={back}
      menu={
        !!gone.length && (
          <Btn
            className='mr-2'
            onClick={() =>
              void confirmThat({
                title: 'Empty trash?',
                text: 'These contacts will be deleted forever.',
                yes: 'Empty trash'
              }).then((yes) => yes && contactsState.set((s) => void (s.trash = [])))
            }
          >
            Empty
          </Btn>
        )
      }
    >
      {gone.map(({ entry, at }) => (
        <div
          key={entry.id}
          className='mb-0.5 flex items-center gap-4 rounded-xl bg-(--surface) py-2 pr-2 pl-4'
        >
          <Face name={nameOfEntry(entry) || '?'} src={entry.photo} />
          <span className='min-w-0 flex-1'>
            <span className='block truncate'>
              {nameOfEntry(entry) || entry.emails[0]?.value || entry.phones[0]?.value}
            </span>
            <span className='block text-sm text-(--sub)'>
              {Math.max(1, Math.ceil(30 - (clock.now() - at) / DAY))} days left
            </span>
          </span>
          <Btn
            onClick={() => {
              restoreContact(entry.id);
              toast('Contact recovered');
            }}
          >
            Recover
          </Btn>
        </div>
      ))}
      {!gone.length && (
        <Empty icon='delete' title='No contacts in trash' text='Contacts you delete stay here for 30 days' />
      )}
    </Page>
  );
}

const newLabel = async (): Promise<string | undefined> => {
  const name = await askText({ title: 'Create label', label: 'Label name', yes: 'Save' });
  if (name) contactsState.set((s) => void (s.labels[name] ??= []));
  return name;
};

export function ManageLabels({
  back,
  navigate
}: {
  back: () => void;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const { labels } = contactsState.use();
  const names = Object.keys(labels).sort();
  return (
    <Page
      title='Labels'
      back={back}
      menu={<IconBtn icon='add' label='Create label' onClick={() => void newLabel()} />}
    >
      {names.map((name) => (
        <div key={name} className='mb-0.5 flex items-center rounded-xl bg-(--surface) pr-1'>
          <button
            type='button'
            onClick={() => navigate(`/contacts?label=${encodeURIComponent(name)}`)}
            className={cn('flex h-16 min-w-0 flex-1 items-center gap-4 rounded-xl px-4 text-left', TAP)}
          >
            <Icon name='label' className='text-(--sub)' />
            <span className='flex-1 truncate'>{name}</span>
            <span className='text-sm text-(--sub)'>{labels[name].length}</span>
          </button>
          <More
            items={[
              {
                label: 'Rename',
                onSelect: () =>
                  void askText({ title: 'Rename label', value: name, label: 'Label name', yes: 'Save' }).then(
                    (next) =>
                      next &&
                      next !== name &&
                      contactsState.set((s) => {
                        s.labels[next] = [...new Set([...(s.labels[next] ?? []), ...s.labels[name]])];
                        delete s.labels[name];
                      })
                  )
              },
              {
                label: 'Delete label',
                onSelect: () =>
                  void confirmThat({
                    title: `Delete “${name}”?`,
                    text: 'The contacts themselves are kept.',
                    yes: 'Delete'
                  }).then((yes) => yes && contactsState.set((s) => void delete s.labels[name]))
              }
            ]}
          />
        </div>
      ))}
      {!names.length && (
        <Empty
          icon='label'
          title='No labels yet'
          text='Labels put people into groups, such as Family or Investors'
        >
          <Btn onClick={() => void newLabel()}>Create label</Btn>
        </Empty>
      )}
    </Page>
  );
}

function LabelDialog({
  first,
  close
}: {
  first: string[];
  close: (labels?: string[]) => void;
}): React.JSX.Element {
  const { labels } = contactsState.use();
  const [chosen, setChosen] = useState(first);
  const [name, setName] = useState('');
  const add = (): void => {
    const wanted = name.trim();
    if (!wanted) return;
    contactsState.set((s) => void (s.labels[wanted] ??= []));
    setChosen((c) => [...new Set([...c, wanted])]);
    setName('');
  };
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Labels'
      className={cn(
        M3,
        'flex max-h-[80%] w-[21rem] flex-col rounded-[28px] bg-(--surface) pt-6 pb-4 dark:bg-(--high)'
      )}
    >
      <h2 className='px-6 pb-3 text-2xl'>Labels</h2>
      <div className='min-h-0 overflow-y-auto'>
        {Object.keys(labels)
          .sort()
          .map((label) => {
            const on = chosen.includes(label);
            return (
              <button
                key={label}
                type='button'
                role='checkbox'
                aria-checked={on}
                onClick={() => setChosen(on ? chosen.filter((c) => c !== label) : [...chosen, label])}
                className={cn('flex h-12 w-full items-center gap-4 px-6 text-left', TAP)}
              >
                <Check on={on} /> {label}
              </button>
            );
          })}
      </div>
      <form
        className='flex items-center gap-4 px-6 py-2'
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Icon name='add' className='text-(--sub)' />
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label='New label'
          placeholder='New label'
          className='h-10 min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--sub)'
        />
        {name.trim() && <Btn type='submit'>Add</Btn>}
      </form>
      <div className='flex justify-end gap-2 px-4 pt-2'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn onClick={() => close(name.trim() ? [...new Set([...chosen, name.trim()])] : chosen)}>OK</Btn>
      </div>
    </Dialog>
  );
}
export const pickLabels = (first: string[]): Promise<string[] | undefined> =>
  ask<string[]>((close) => <LabelDialog first={first.filter((l) => l !== 'Coworkers')} close={close} />);
