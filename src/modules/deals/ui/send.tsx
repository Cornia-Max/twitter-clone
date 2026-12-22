import { useState } from 'react';
import cn from 'clsx';
import { BookUser, ChevronDown, FileText, FileUp, LayoutTemplate, PenLine, X } from 'lucide-react';
import { toast } from '@/os/api';
import { vfs } from '@/kernel/vfs';
import { pickFile } from '@/ui/file-picker';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { useAgreements } from '@/world/agreements';
import { discardDraft, readDocument, saveDraft, saveTemplate, sendDraft } from '../engine/outgoing';
import { deals } from '../engine/state';
import { AdoptDialog } from './adopt';
import { Button, Empty, Field, INPUT, Menu } from './parts';
import css from './deals.module.css';
import type { Go } from './actions';
import type { SignatureStyle } from '../engine/state';

/** "Send an Envelope": the document, who signs it, and the mail around it. */
export function Send({ id, go }: { id: string; go: Go }): React.JSX.Element {
  const { draft, templates } = deals.use((s) => ({ draft: s.drafts[id], templates: s.templates }));
  const [writing, setWriting] = useState(!draft?.text);
  const [adopting, setAdopting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = useAgreements().flatMap(({ counterpartyName, counterpartyEmail }) =>
    counterpartyEmail ? [{ name: counterpartyName, email: counterpartyEmail }] : []
  );
  const contacts = [...new Map(people.map((person) => [person.email, person])).values()];

  if (!draft)
    return (
      <div className='h-full bg-white'>
        <Empty title='This envelope was sent or deleted'>
          <button type='button' className='text-[#4100ca] hover:underline' onClick={() => go('/agreements')}>
            All Agreements
          </button>
        </Empty>
      </div>
    );
  const { name, text, to, subject, message } = draft;
  const set = (patch: Parameters<typeof saveDraft>[0]): void => {
    setError(null);
    saveDraft({ id, ...patch });
  };

  const upload = async (): Promise<void> => {
    const file = await pickFile({ accept: '.docx,.txt,.md,.html', title: 'Add a Document' });
    if (!file) return;
    try {
      const data = await vfs.read(file.volume, file.path);
      const read = data ? await readDocument({ name: file.name, data }) : '';
      if (!read) throw new Error('This document is empty.');
      const title = file.name.replace(/\.[^.]+$/, '');
      set({ name: title, text: read, subject: subject || title });
      setWriting(false);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The file could not be opened.');
    }
  };

  const check = (): string | null =>
    !text.trim()
      ? 'Add a document first.'
      : !to.name.trim()
        ? 'Enter the name of the recipient.'
        : !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to.email.trim())
          ? 'Enter a valid email address for the recipient.'
          : null;

  const send = async (style: SignatureStyle): Promise<void> => {
    setAdopting(false);
    setSending(true);
    const result = await sendDraft(id, style);
    setSending(false);
    if (!result.ok) return setError(result.message);
    toast(`Sent to ${to.name || to.email}`);
    go(`/agreements/${result.id}`);
  };

  const heading = 'border-t border-[#19182326] pt-7 text-[22px] leading-8 first:border-0 first:pt-0';
  return (
    <div className='flex h-full flex-col bg-white'>
      <header className='flex h-14 shrink-0 items-center bg-[#130032] px-2 text-white @2xl:px-4'>
        <button
          type='button'
          aria-label='Close'
          onClick={() => {
            if (!text.trim() && !to.email && !message) discardDraft(id);
            else toast('Saved in Drafts');
            go('/');
          }}
          className='rounded p-2.5 hover:bg-white/10'
        >
          <X size={20} />
        </button>
        <span className='mx-2 h-8 border-l border-white/30' />
        <h1 className='flex-1 px-2 text-[15px]'>Send an Envelope</h1>
        <Menu
          items={[
            {
              label: 'Save as Template',
              disabled: !text.trim(),
              onSelect: () => {
                saveTemplate(subject || name || 'Template', text);
                toast('Template saved');
              }
            },
            {
              label: 'Discard',
              danger: true,
              onSelect: () => {
                discardDraft(id);
                go('/');
              }
            }
          ]}
          trigger={
            <button
              type='button'
              className='flex items-center gap-1 rounded px-3 py-2 text-[14px] hover:bg-white/10'
            >
              Actions <ChevronDown size={15} />
            </button>
          }
        />
      </header>
      <main className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto grid max-w-[860px] gap-6 px-4 py-7 @2xl:px-8'>
          <h2 className={heading}>Add documents</h2>
          {writing ? (
            <div>
              <div className='mb-2 flex items-center justify-between gap-3'>
                <label htmlFor='document' className='text-[14px] font-medium'>
                  {name || 'Document'}
                </label>
                <span className='flex gap-2'>
                  <Button small look='soft' onClick={() => void upload()}>
                    <FileUp size={16} /> Upload
                  </Button>
                  {!!text.trim() && (
                    <Button small look='soft' onClick={() => setWriting(false)}>
                      Preview
                    </Button>
                  )}
                </span>
              </div>
              <textarea
                id='document'
                rows={14}
                value={text}
                onChange={({ target }) => set({ text: target.value })}
                placeholder='Write the agreement here. Start headings with ## and list items with 1.'
                className={cn(INPUT, 'resize-y py-3 text-[14px]! leading-[22px]')}
              />
            </div>
          ) : (
            <div className='flex flex-wrap items-start gap-5 rounded-[4px] border border-[#19182326] bg-[#f7f6f7] p-5'>
              <div className='h-[220px] w-[170px] overflow-hidden border border-[#19182326] bg-white p-3'>
                <Markdown
                  text={text.slice(0, 1600)}
                  className={cn(css.paper, 'text-[5px]! leading-[1.5]!')}
                />
              </div>
              <div className='min-w-0 flex-1 basis-[200px]'>
                <p className='flex items-center gap-2 text-[15px] font-medium break-words'>
                  <FileText size={18} className='shrink-0' /> {name || 'Document'}
                </p>
                <p className='mt-1 text-[13px] text-[#130032b3]'>
                  {text.split(/\s+/).length.toLocaleString('en-US')} words
                </p>
                <div className='mt-4 flex flex-wrap gap-2'>
                  <Button small look='outline' onClick={() => setWriting(true)}>
                    <PenLine size={15} /> Edit
                  </Button>
                  <Button small look='outline' onClick={() => void upload()}>
                    Replace
                  </Button>
                </div>
              </div>
            </div>
          )}
          {!text.trim() && Object.keys(templates).length > 0 && (
            <Menu
              align='start'
              items={Object.values(templates).map((template) => ({
                label: template.name,
                onSelect: () => {
                  set({ name: template.name, text: template.text, subject: subject || template.name });
                  setWriting(false);
                }
              }))}
              trigger={
                <Button small look='outline' className='justify-self-start'>
                  <LayoutTemplate size={15} /> Use a Template <ChevronDown size={15} />
                </Button>
              }
            />
          )}

          <h2 className={heading}>Add recipients</h2>
          <div className='rounded-[4px] border border-t-8 border-[#19182326] border-t-[#e3dcff] p-5 @2xl:p-7'>
            <div className='max-w-[540px] space-y-4'>
              <div className='flex items-end gap-2'>
                <div className='min-w-0 flex-1'>
                  <Field
                    label='Name'
                    required
                    value={to.name}
                    onChange={({ target }) => set({ to: { ...to, name: target.value } })}
                  />
                </div>
                {contacts.length > 0 && (
                  <Menu
                    items={contacts.map((contact) => ({
                      label: contact.name,
                      description: contact.email,
                      onSelect: () => set({ to: contact })
                    }))}
                    trigger={
                      <Button look='outline' aria-label='Address book' className='px-2.5!'>
                        <BookUser size={18} />
                      </Button>
                    }
                  />
                )}
              </div>
              <Field
                label='Email'
                required
                type='email'
                value={to.email}
                onChange={({ target }) => set({ to: { ...to, email: target.value } })}
              />
              <p className='text-[13px] text-[#130032b3]'>
                You sign first. They get the document with your signature on it.
              </p>
            </div>
          </div>

          <h2 className={heading}>Add message</h2>
          <Field
            label='Email Subject'
            value={subject}
            maxLength={100}
            onChange={({ target }) => set({ subject: target.value })}
          />
          <label className='block text-[14px] font-medium'>
            Email Message
            <textarea
              rows={5}
              value={message}
              maxLength={2000}
              placeholder='Enter Message'
              onChange={({ target }) => set({ message: target.value })}
              className={cn(INPUT, 'mt-1 resize-none py-2 font-normal')}
            />
          </label>
        </div>
      </main>
      <footer className='flex shrink-0 items-center justify-end gap-4 border-t border-[#19182326] px-4 py-3 @2xl:px-6'>
        {error && (
          <p role='alert' className='min-w-0 flex-1 text-[14px] text-[#c70547]'>
            {error}
          </p>
        )}
        <Button
          disabled={sending}
          onClick={() => {
            const problem = check();
            if (problem) setError(problem);
            else setAdopting(true);
          }}
        >
          {sending && <Spinner size={16} color='#fff' />} Sign and Send
        </Button>
      </footer>
      <AdoptDialog open={adopting} onClose={() => setAdopting(false)} onAdopt={(style) => void send(style)} />
    </div>
  );
}
