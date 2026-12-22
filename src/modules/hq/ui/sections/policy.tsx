import { useState } from 'react';
import cn from 'clsx';
import { shortDate } from '@/ui/format';
import { changePolicy, decisionsLine } from '../../engine/trust';
import { Area, Block, Button, Empty, Page, problemText, QUIET, Row, useConsole } from '../kit';

/** The rules for users, in plain text. The queue is flagged by whatever is written here. */
export function Policy(): React.JSX.Element {
  const { firm, go } = useConsole();
  const current = firm.policy[0];
  const [text, setText] = useState(current?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const changed = text.trim() !== (current?.text ?? '');
  return (
    <Page
      title='Policy'
      sub='What users may and may not do. Reviewers and filters go by this text, word for word.'
      actions={
        <Button
          look='main'
          disabled={!changed}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            setNote('');
            try {
              await changePolicy(firm.id, text);
              setNote('In force. The next cases are flagged by the new text.');
            } catch (error) {
              setNote(`In force. ${problemText(error)}`);
            }
            setBusy(false);
          }}
        >
          Put in force
        </Button>
      }
    >
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_300px]'>
        <Block>
          <Area
            label='Rules for users'
            value={text}
            rows={18}
            onChange={(e) => setText(e.target.value)}
            className='[&_textarea]:min-h-[380px] [&_textarea]:text-[14px] [&_textarea]:leading-[1.6]'
          />
          {note && (
            <p role='status' className='mt-3'>
              {note}{' '}
              <Button look='ghost' onClick={() => go('/review')}>
                Review queue
              </Button>
            </p>
          )}
        </Block>
        <div className='space-y-4'>
          <Block title='The last two weeks'>
            <p className='leading-[1.5]'>{decisionsLine(firm.id)}</p>
          </Block>
          <Block title='Versions' flush>
            {firm.policy.map((p, i) => (
              <Row key={p.at} onClick={() => setText(p.text)}>
                <span className='min-w-0 flex-1'>
                  {p.by}
                  <span className={cn('block text-[12px]', QUIET)}>
                    {i ? 'Was in force from' : 'In force since'} {shortDate(p.at)}
                  </span>
                </span>
              </Row>
            ))}
            {!firm.policy.length && <Empty>There were never any written rules.</Empty>}
          </Block>
        </div>
      </div>
    </Page>
  );
}
