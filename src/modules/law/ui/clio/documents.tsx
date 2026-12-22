import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight, Download, FileText, Plus } from 'lucide-react';
import { clock, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { playerName } from '@/world/player';
import { usd } from '@/world/money';
import { pickFiles } from '@/ui/file-picker';
import { PayWith } from '@/ui/pay-with';
import { homeAddress } from '../../engine/address';
import { approveDraft, askForChanges, signEngagement } from '../../engine/counsel';
import { KIND } from '../../engine/filing';
import { fileNameOf, letterPaper, paperOf } from '../../engine/paper/forms';
import { pdfUrl } from '../../engine/paper/pdf';
import { law } from '../../engine/state';
import { PaperView } from '../paper-view';
import { Button, Card, date, due, FIELD, Problem, SOFT } from './parts';
import type { CaseEntry } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { Engagement, MatterDocument } from '../../engine/state';

type Go = (to: string) => void;

const STATUS: Record<MatterDocument['status'], string> = {
  waiting: 'Waiting for you',
  approved: 'Approved',
  changes: 'Changes requested',
  filed: 'Filed',
  none: ''
};

export function Documents({ matter, go }: { matter: Engagement; go: Go }): React.JSX.Element {
  const file = law.use((s) => s.cases)[matter.caseId ?? ''];
  // Counsel's file holds everything that was filed and sent in the case, besides what is only between the two.
  const papers: {
    id: string;
    at: number;
    name: string;
    note: string;
    bold?: boolean;
    go: string;
    entry?: CaseEntry;
  }[] = [
    ...matter.documents.map((d) => ({
      id: d.id,
      at: d.at,
      name: d.name,
      note:
        d.kind === 'upload'
          ? 'Uploaded by you'
          : d.kind === 'engagement' && d.status === 'approved'
            ? 'Signed'
            : STATUS[d.status],
      bold: d.status === 'waiting',
      go: `documents/${d.id}`
    })),
    ...(file?.entries ?? []).map((entry) => ({
      id: entry.id,
      at: entry.at,
      name: entry.title,
      note: entry.by === 'court' ? file.court : file[entry.by].name,
      go: '',
      entry
    }))
  ].sort((a, b) => b.at - a.at);
  return (
    <div className='mx-auto max-w-[720px] space-y-3 p-3 @2xl:p-5'>
      <div className='flex items-center justify-between'>
        <h2 className='text-[20px] font-semibold'>Documents</h2>
        {matter.status !== 'ended' && (
          <Button
            second
            className='flex h-9 items-center gap-1.5 text-[15px]!'
            onClick={async () => {
              const files = await pickFiles({ multiple: true });
              law.set((s) => {
                for (const { name, url } of files)
                  s.engagements[matter.id].documents.push({
                    id: newId('mdoc'),
                    at: clock.now(),
                    name,
                    url,
                    text: '',
                    kind: 'upload',
                    status: 'none'
                  });
              });
            }}
          >
            <Plus className='size-4' /> Upload
          </Button>
        )}
      </div>
      <Card className='p-0'>
        {papers.map((paper) => {
          const upload = matter.documents.find(({ id, url }) => id === paper.id && url);
          const row =
            'flex w-full items-center gap-3 border-t border-[#e7ecf0] px-4 py-3 text-left first:border-t-0 hover:bg-[#f7f9fa]';
          const inside = (
            <>
              <FileText className='size-5 shrink-0 text-[#c20e2b]' strokeWidth={1.8} />
              <span className='min-w-0 flex-1'>
                <span className={cn('block truncate', paper.bold && 'font-semibold')}>{paper.name}</span>
                <span className={cn('block truncate text-[13px]', paper.bold ? 'text-[#0a4a9c]' : SOFT)}>
                  {date(paper.at)}
                  {paper.note && `, ${paper.note}`}
                </span>
              </span>
            </>
          );
          if (upload)
            return (
              <a key={paper.id} className={row} href={upload.url} download={upload.name}>
                {inside} <Download className='size-4' />
              </a>
            );
          if (paper.entry && file)
            return (
              <EntryRow key={paper.id} className={row} matterCase={file} entry={paper.entry}>
                {inside}
              </EntryRow>
            );
          return (
            <button key={paper.id} className={row} onClick={() => go(paper.go)}>
              {inside} <ChevronRight className='size-4 text-[#576c82]' />
            </button>
          );
        })}
      </Card>
    </div>
  );
}

function EntryRow({
  matterCase,
  entry,
  className,
  children
}: {
  matterCase: Parameters<typeof paperOf>[0];
  entry: CaseEntry;
  className: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const layout = useMemo(() => (open ? paperOf(matterCase, entry) : null), [open, matterCase, entry]);
  return (
    <div className='border-t border-[#e7ecf0] first:border-t-0'>
      <button className={cn(className, 'border-t-0')} aria-expanded={open} onClick={() => setOpen(!open)}>
        {children}
        <ChevronRight className={cn('size-4 text-[#576c82]', open && 'rotate-90')} />
      </button>
      {layout && (
        <div className='bg-[#e9edf1] p-3'>
          <a
            className='mb-2 inline-flex items-center gap-1.5 text-[14px] text-[#006cd8]'
            href={pdfUrl(layout)}
            download={fileNameOf(matterCase, entry)}
          >
            <Download className='size-4' /> Download
          </a>
          <PaperView layout={layout} />
        </div>
      )}
    </div>
  );
}

export function DocumentView({
  matter,
  doc,
  go
}: {
  matter: Engagement;
  doc: MatterDocument;
  go: Go;
}): React.JSX.Element {
  const firm = law.get().firms[matter.firmId];
  const file = law.use((s) => s.cases)[matter.caseId ?? ''];
  const layout = useMemo(
    () =>
      // A draft looks the way it will be filed.
      file?.filedAt && doc.filing
        ? paperOf(file, {
            id: doc.id,
            at: doc.at,
            title: doc.name.replace(/\.pdf$/, ''),
            text: doc.text,
            by: file.playerIs,
            kind: KIND[doc.filing.type],
            // Papers between the parties stay off the docket.
            ...(KIND[doc.filing.type] !== 'documents' && {
              number: file.entries.reduce((most, { number = 0 }) => Math.max(most, number), 0) + 1
            })
          })
        : letterPaper({
            title: doc.name.replace(/\.pdf$/, ''),
            from: [firm?.name ?? '', firm?.address ?? '', firm?.city ?? ''].filter(Boolean),
            to: [playerName(), ...homeAddress()],
            at: doc.at,
            body: doc.signedAt
              ? `${doc.text}\n\nSigned by ${doc.signedName} on ${date(doc.signedAt)}`
              : doc.text
          }),
    [doc, firm, file]
  );
  return (
    <>
      <header className='flex shrink-0 items-center gap-2 border-b border-[#dde3e9] bg-white px-2 py-2.5'>
        <button aria-label='Back' className='p-2' onClick={() => go('documents')}>
          <ChevronLeft className='size-5' />
        </button>
        <h1 className='min-w-0 flex-1 truncate text-[17px] font-medium'>{doc.name.replace(/\.pdf$/, '')}</h1>
        <span className={cn(SOFT, 'text-[13px]')}>{doc.signedAt ? 'Signed' : STATUS[doc.status]}</span>
        <a aria-label='Download' className='p-2' href={pdfUrl(layout)} download={doc.name}>
          <Download className='size-5' />
        </a>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto bg-[#e9edf1]'>
        <PaperView layout={layout} className='px-2 py-3 @2xl:px-6' />
      </div>
      {doc.kind === 'engagement' && matter.status === 'proposed' && <Sign matter={matter} go={go} />}
      {doc.kind === 'draft' && doc.status === 'waiting' && matter.status === 'active' && (
        <Review matter={matter} doc={doc} go={go} />
      )}
    </>
  );
}

const BAR = 'max-h-[60%] shrink-0 overflow-y-auto border-t border-[#dde3e9] bg-white p-4';

function Sign({ matter, go }: { matter: Engagement; go: Go }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  if (!open)
    return (
      <div className={BAR}>
        <Button className='mx-auto block h-11 w-full max-w-[640px]' onClick={() => setOpen(true)}>
          Sign document
        </Button>
      </div>
    );
  return (
    <form
      className={BAR}
      onSubmit={(event) => {
        event.preventDefault();
        const result = signEngagement(matter.id, name, source);
        if (result.ok) go('');
        else setError(result.message);
      }}
    >
      <div className='mx-auto max-w-[640px] space-y-3'>
        <label className='block text-[14px] font-medium'>
          Type your full name to sign
          <input
            className={cn(FIELD, 'mt-1 font-[cursive] text-[20px]!')}
            placeholder={playerName()}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
        </label>
        {matter.retainerCents > 0 && (
          <div>
            <p className='mb-1.5 text-[14px] font-medium'>Retainer: {usd(matter.retainerCents)}</p>
            <PayWith value={source} onChange={setSource} variant='select' autoSelect label='Pay with' />
          </div>
        )}
        <Problem>{error}</Problem>
        <div className='flex gap-2'>
          <Button disabled={!name.trim()}>
            {matter.retainerCents ? `Sign and pay ${usd(matter.retainerCents)}` : 'Sign'}
          </Button>
          <Button type='button' second onClick={() => setOpen(false)}>
            Not now
          </Button>
        </div>
      </div>
    </form>
  );
}

function Review({ matter, doc, go }: { matter: Engagement; doc: MatterDocument; go: Go }): React.JSX.Element {
  const now = useNow(60_000);
  const [changing, setChanging] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  return (
    <div className={BAR}>
      <div className='mx-auto max-w-[640px] space-y-3'>
        {doc.dueAt && (
          <p className={cn('text-[14px]', due(doc.dueAt, now).late ? 'text-[#c20e2b]' : SOFT)}>
            To be filed by {date(doc.dueAt)}
          </p>
        )}
        {changing && (
          <textarea
            autoFocus
            rows={4}
            aria-label='What should change?'
            placeholder='What should change?'
            className='w-full rounded-[6px] border border-[#90a6bc] p-3 text-[16px] outline-none focus:border-[#006cd8]'
            value={notes}
            onChange={({ target }) => setNotes(target.value)}
          />
        )}
        <Problem>{error}</Problem>
        <div className='flex gap-2'>
          {changing ? (
            <>
              <Button
                disabled={!notes.trim()}
                onClick={() => {
                  askForChanges(matter.id, doc.id, notes);
                  go('messages');
                }}
              >
                Send
              </Button>
              <Button second onClick={() => setChanging(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                onClick={() => {
                  const result = approveDraft(matter.id, doc.id);
                  if (!result.ok) setError(result.message);
                }}
              >
                {doc.filing ? 'Approve and file' : 'Approve'}
              </Button>
              <Button second onClick={() => setChanging(true)}>
                Request changes
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
