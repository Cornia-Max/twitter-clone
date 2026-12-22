import { useState } from 'react';
import cn from 'clsx';
import { pickFile } from '@/ui/file-picker';
import { contactOf, draftOf, emptyDraft, saveContact } from '../../engine/contacts';
import { storedNumber } from '../../engine/numbers';
import { dayText } from '../../engine/time';
import { getPlayer } from '@/world/player';
import { Btn, confirmThat, Face, Field, Icon, IconBtn, More, TAP } from '../kit';
import { pickDate } from '../pickers';
import type { Draft } from '../../engine/contacts';
import type { Labelled } from '../../engine/contacts-state';
import type { IconName } from '../kit';

const PHONE_LABELS = ['Mobile', 'Work', 'Home', 'Main', 'Other'];
const MAIL_LABELS = ['Home', 'Work', 'Other'];

export function EditContact({
  id,
  phone = '',
  email = '',
  name = '',
  back,
  onSaved
}: {
  id?: string;
  phone?: string;
  email?: string;
  name?: string;
  back: () => void;
  onSaved: (id: string) => void;
}): React.JSX.Element {
  const contact = id ? contactOf(id) : undefined;
  const [first] = useState<Draft>(() => {
    if (contact) return draftOf(contact);
    const words = name.trim().split(/\s+/);
    return {
      ...emptyDraft(),
      first: words.length > 1 ? words.slice(0, -1).join(' ') : words[0],
      last: words.length > 1 ? (words.at(-1) ?? '') : '',
      phones: [{ value: phone, label: 'Mobile' }],
      emails: [{ value: email, label: 'Home' }]
    };
  });
  const [draft, setDraft] = useState(first);
  const [more, setMore] = useState(!!(first.address || first.website || first.notes || first.birthday));
  const set = (patch: Partial<Draft>): void => setDraft((d) => ({ ...d, ...patch }));
  const dirty = JSON.stringify(first) !== JSON.stringify(draft) || !!phone || !!email;
  const badMail = draft.emails.some(({ value }) => value.trim() && !/^\S+@\S+\.\S+$/.test(value.trim()));
  const filled = !!(
    draft.first.trim() ||
    draft.last.trim() ||
    draft.company?.trim() ||
    draft.phones.some((p) => p.value.trim()) ||
    draft.emails.some((e) => e.value.trim())
  );

  const leave = (): void => {
    if (!dirty) return back();
    void confirmThat({
      title: 'Discard changes?',
      text: 'What you typed will be lost.',
      yes: 'Discard',
      no: 'Keep editing'
    }).then((yes) => yes && back());
  };
  const save = (): void => {
    if (!filled || badMail) return;
    const home = getPlayer()?.phone;
    onSaved(
      saveContact(
        {
          ...draft,
          phones: draft.phones.map((p) => ({
            ...p,
            value: p.value.trim() ? storedNumber(p.value, home) : ''
          }))
        },
        contact?.id
      )
    );
  };

  return (
    <section className='flex h-full flex-col bg-(--surface)'>
      <header className='flex h-16 shrink-0 items-center gap-1 pr-4 pl-1'>
        <IconBtn icon='close' label='Close' onClick={leave} />
        <h1 className='flex-1 px-2 text-[22px]'>{contact ? 'Edit contact' : 'Create contact'}</h1>
        <Btn look='filled' onClick={save} disabled={!filled || badMail}>
          Save
        </Btn>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[34rem] space-y-4 px-4 pb-16'>
          <div className='flex flex-col items-center gap-2 pt-4 pb-3'>
            <button
              type='button'
              aria-label={draft.photo ? 'Change picture' : 'Add picture'}
              onClick={() =>
                void pickFile({ accept: 'image/*', title: 'Choose a picture' }).then(
                  (file) => file && set({ photo: file.url })
                )
              }
              className={cn('overflow-hidden rounded-full', TAP)}
            >
              {draft.photo ? (
                <Face name={draft.first} src={draft.photo} size={112} />
              ) : (
                <span className='grid size-28 place-items-center rounded-full bg-(--tint) text-(--on-tint)'>
                  <Icon name='add_photo_alternate' size={36} />
                </span>
              )}
            </button>
            {draft.photo ? (
              <Btn onClick={() => set({ photo: undefined })}>Remove picture</Btn>
            ) : (
              <span className='text-sm font-medium text-(--primary)'>Add picture</span>
            )}
          </div>
          <Block icon='person'>
            <Field
              label='First name'
              value={draft.first}
              onChange={(v) => set({ first: v })}
              autoFocus={!contact}
            />
            <Field label='Last name' value={draft.last} onChange={(v) => set({ last: v })} />
          </Block>
          <Block icon='business'>
            <Field
              label='Company'
              value={draft.company ?? ''}
              onChange={(v) => set({ company: v || undefined })}
            />
            <Field label='Title' value={draft.title ?? ''} onChange={(v) => set({ title: v || undefined })} />
          </Block>
          <Rows
            icon='call'
            name='Phone'
            labels={PHONE_LABELS}
            rows={draft.phones}
            inputMode='tel'
            onChange={(phones) => set({ phones })}
          />
          <Rows
            icon='mail'
            name='Email'
            labels={MAIL_LABELS}
            rows={draft.emails}
            inputMode='email'
            onChange={(emails) => set({ emails })}
          />
          {badMail && (
            <p className='pl-10 text-sm text-(--error)'>One of the email addresses is not complete</p>
          )}
          {more ? (
            <>
              <Block icon='location_on'>
                <Field
                  label='Address'
                  value={draft.address ?? ''}
                  onChange={(v) => set({ address: v || undefined })}
                  multiline
                />
              </Block>
              <Block icon='cake'>
                <div className='flex items-center gap-1'>
                  <button
                    type='button'
                    onClick={() =>
                      void pickDate(
                        /^\d{4}/.test(draft.birthday ?? '') ? (draft.birthday ?? '') : '1990-01-01',
                        { title: 'Birthday' }
                      ).then((day) => day && set({ birthday: day }))
                    }
                    className={cn(
                      'h-14 flex-1 rounded-[4px] border border-[#747775] px-4 text-left dark:border-[#8E918F]',
                      !draft.birthday && 'text-(--sub)',
                      TAP
                    )}
                  >
                    {draft.birthday
                      ? dayText(draft.birthday.replace(/^--/, '2000-'), {
                          month: 'long',
                          day: 'numeric',
                          ...(/^\d{4}/.test(draft.birthday) && { year: 'numeric' })
                        })
                      : 'Birthday'}
                  </button>
                  {draft.birthday && (
                    <IconBtn
                      icon='close'
                      label='Remove birthday'
                      onClick={() => set({ birthday: undefined })}
                    />
                  )}
                </div>
              </Block>
              <Block icon='public'>
                <Field
                  label='Website'
                  value={draft.website ?? ''}
                  onChange={(v) => set({ website: v || undefined })}
                  inputMode='url'
                />
              </Block>
              <Block icon='notes'>
                <Field
                  label='Notes'
                  value={draft.notes ?? ''}
                  onChange={(v) => set({ notes: v || undefined })}
                  multiline
                />
              </Block>
            </>
          ) : (
            <Btn className='ml-7' onClick={() => setMore(true)}>
              More fields
            </Btn>
          )}
        </div>
      </div>
    </section>
  );
}

const Block = ({ icon, children }: { icon: IconName; children: React.ReactNode }): React.JSX.Element => (
  <div className='flex gap-4'>
    <Icon name={icon} className='mt-4 text-(--sub)' />
    <div className='min-w-0 flex-1 space-y-3'>{children}</div>
  </div>
);

function Rows({
  icon,
  name,
  labels,
  rows,
  inputMode,
  onChange
}: {
  icon: IconName;
  name: string;
  labels: string[];
  rows: Labelled[];
  inputMode: 'tel' | 'email';
  onChange: (rows: Labelled[]) => void;
}): React.JSX.Element {
  const change = (i: number, patch: Partial<Labelled>): void =>
    onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return (
    <Block icon={icon}>
      {rows.map((row, i) => (
        <div key={i} className='flex items-center gap-1'>
          <Field
            label={name}
            value={row.value}
            onChange={(value) => change(i, { value })}
            inputMode={inputMode}
            className='min-w-0 flex-1'
          />
          <More
            label={`${name} label`}
            trigger={
              <button
                type='button'
                className={cn(
                  'flex h-14 w-26 items-center justify-between rounded-[4px] border border-[#747775] pr-2 pl-3 text-sm dark:border-[#8E918F]',
                  TAP
                )}
              >
                <span className='truncate'>{row.label}</span>
                <Icon name='arrow_drop_down' size={20} />
              </button>
            }
            items={[...new Set([...labels, row.label])].map((label) => ({
              label,
              checked: label === row.label,
              onSelect: () => change(i, { label })
            }))}
          />
          <IconBtn
            icon='close'
            label={`Remove ${name.toLowerCase()}`}
            size={40}
            onClick={() => onChange(rows.filter((_, n) => n !== i))}
          />
        </div>
      ))}
      <Btn
        icon='add'
        onClick={() =>
          onChange([
            ...rows,
            { value: '', label: labels.find((l) => !rows.some((r) => r.label === l)) ?? 'Other' }
          ])
        }
        className='-ml-2'
      >
        Add {name.toLowerCase()}
      </Btn>
    </Block>
  );
}
