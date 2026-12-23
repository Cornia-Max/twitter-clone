import { useState } from 'react';
import { Check, Clock3, FileUp, RefreshCw, X } from 'lucide-react';
import { pickFiles } from '@/ui/file-picker';
import { handIn } from '@/world/account-desk/hand-in';
import { Badge, inputClass, Outline, Primary } from '../kit/controls';
import { IconBox, Panel } from '../kit/panel';
import { day } from '../labels';
import type { CustomerFile, Requirement } from '@/contracts/account-desk';

const STATE = {
  missing: { label: 'Missing', tone: 'amber', icon: <FileUp size={16} /> },
  received: { label: 'Received', tone: 'blue', icon: <Clock3 size={16} /> },
  accepted: { label: 'Accepted', tone: 'green', icon: <Check size={16} /> },
  rejected: { label: 'Not accepted', tone: 'red', icon: <X size={16} /> }
} as const;

/** For one point of the list, or for the case as a whole. */
async function send(actorId: string, one?: Requirement): Promise<void> {
  const files = await pickFiles({ multiple: true, title: one?.text ?? 'Send a document' });
  handIn(
    actorId,
    files.map(({ name, url, mime, sizeBytes }) => ({
      ...(one && { requirementId: one.id }),
      name,
      url,
      mime,
      sizeBytes
    })),
    'uploaded in the console'
  );
}

function Row({ one, actorId }: { one: Requirement; actorId: string }): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  const state = STATE[one.state];
  const upload = (): Promise<void> => send(actorId, one);
  const open = one.state === 'missing' || one.state === 'rejected';
  return (
    <li className='flex gap-3.5 py-4 first:pt-0 last:pb-0'>
      <IconBox>{state.icon}</IconBox>
      <div className='min-w-0 flex-1'>
        <div className='flex flex-wrap items-start justify-between gap-2'>
          <p className='min-w-0 text-[14px] leading-6 font-medium'>{one.text}</p>
          <Badge tone={state.tone}>{state.label}</Badge>
        </div>
        {(one.from || one.at) && (
          <p className='mt-0.5 text-xs text-(--muted)'>
            {[one.from, one.at && day(one.at)].filter(Boolean).join(', ')}
          </p>
        )}
        {one.why && <p className='mt-1 text-[13px] leading-5 text-(--soft)'>{one.why}</p>}
        {open && one.kind !== 'money' && text === null && (
          <div className='mt-2.5 flex flex-wrap gap-2'>
            {one.kind === 'paper' && (
              <Outline className='h-9' onClick={() => void upload()}>
                <FileUp aria-hidden size={14} /> Upload
              </Outline>
            )}
            <Outline className='h-9' onClick={() => setText('')}>
              {one.kind === 'website' ? 'Enter address' : 'Write'}
            </Outline>
          </div>
        )}
        {!open && one.kind === 'paper' && (
          <Outline className='mt-2.5 h-9' onClick={() => void upload()}>
            <RefreshCw aria-hidden size={13} /> Replace
          </Outline>
        )}
        {text !== null && (
          <form
            className='mt-2.5 grid gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (!text.trim()) return;
              handIn(
                actorId,
                [{ requirementId: one.id, name: 'answer', text: text.trim() }],
                'written in the console'
              );
              setText(null);
            }}
          >
            <textarea
              autoFocus
              aria-label={one.text}
              rows={one.kind === 'website' ? 1 : 3}
              value={text}
              onChange={(event) => setText(event.target.value)}
              className={`${inputClass} h-auto py-2`}
            />
            <div className='flex gap-2'>
              <Primary type='submit' icon={null}>
                Send
              </Primary>
              <Outline className='h-9' onClick={() => setText(null)}>
                Cancel
              </Outline>
            </div>
          </form>
        )}
      </div>
    </li>
  );
}

/** What was asked for, what has arrived and from where, and what is still missing. */
export const Papers = ({ file }: { file: CustomerFile }): React.JSX.Element => (
  <Panel className='p-5'>
    <ul className='divide-y divide-(--hair)'>
      {file.requirements.map((one) => (
        <Row key={one.id} one={one} actorId={file.actorId} />
      ))}
    </ul>
    <div className='mt-5 border-t border-(--hair) pt-4'>
      <Outline className='h-9' onClick={() => void send(file.actorId)}>
        <FileUp aria-hidden size={14} /> Send another document
      </Outline>
    </div>
  </Panel>
);
