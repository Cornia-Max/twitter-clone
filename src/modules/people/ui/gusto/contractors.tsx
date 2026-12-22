import { useState } from 'react';
import { newId } from '@/kernel/ids';
import { openApp, toast } from '@/os/api';
import { shortDate } from '@/ui/format';
import { actors } from '@/world/actors';
import { payContractor } from '../../engine/payroll';
import { payroll } from '../../engine/state';
import { usd } from '../../engine/words';
import { amount, Btn, Input, Modal, Note, Nothing, Page, Problem } from './kit';
import type { Contractor } from '../../engine/types';

/** Freelancers: paid without taxes, whenever you like. */
export function Contractors(): React.JSX.Element {
  const list = payroll.use((s) => s.contractors);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Contractor>();
  return (
    <Page
      title='Contractors'
      up={{ to: '/pay', label: 'Pay' }}
      text='People and studios who invoice you. No taxes are withheld.'
      action={list.length > 0 && <Btn onClick={() => setAdding(true)}>Add contractor</Btn>}
    >
      {list.length ? (
        <ul className='divide-y divide-(--g-line) border-y border-(--g-line)'>
          {[...list]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((c) => {
              const total = c.payments.reduce((sum, p) => sum + p.cents, 0);
              const last = c.payments.at(-1);
              return (
                <li key={c.id} className='flex flex-wrap items-center gap-3 py-3.5 text-[15px] leading-6'>
                  <span className='min-w-0 flex-1 basis-52'>
                    <b className='block font-semibold'>{c.name}</b>
                    <span className='block text-[14px] text-(--g-soft)'>
                      {c.email}
                      {last &&
                        ` · ${usd(total)} so far, last on ${shortDate(last.at)}${last.memo ? ` for ${last.memo}` : ''}`}
                    </span>
                  </span>
                  <Btn
                    look='link'
                    onClick={() => openApp('gmail', `/compose?to=${encodeURIComponent(c.email)}`)}
                  >
                    Email
                  </Btn>
                  <Btn look='line' onClick={() => setPaying(c)}>
                    Pay
                  </Btn>
                </li>
              );
            })}
        </ul>
      ) : (
        <Nothing
          title='No contractors yet'
          text='Add a freelancer by name and email, then pay them in seconds.'
        >
          <Btn onClick={() => setAdding(true)}>Add contractor</Btn>
        </Nothing>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title='Add contractor'>
        {adding && <AddForm onDone={() => setAdding(false)} />}
      </Modal>
      <Modal open={!!paying} onClose={() => setPaying(undefined)} title={`Pay ${paying?.name ?? ''}`}>
        {paying && <PayForm contractor={paying} onDone={() => setPaying(undefined)} />}
      </Modal>
    </Page>
  );
}
function AddForm({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState('');
  return (
    <form
      className='space-y-4 pb-3'
      onSubmit={(event) => {
        event.preventDefault();
        const address = email.trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(address)) return setProblem('Enter a valid email address.');
        if (payroll.get().contractors.some((c) => c.email === address))
          return setProblem('This contractor is in your list already.');
        const actor = Object.values(actors.get().byId).find(
          (a) => a.handles.email?.toLowerCase() === address
        );
        payroll.set(
          (s) =>
            void s.contractors.push({
              id: newId('ctr'),
              name: name.trim(),
              email: address,
              actorId: actor?.id,
              payments: []
            })
        );
        onDone();
      }}
    >
      <Input label='Name' maxLength={80} value={name} onChange={({ target }) => setName(target.value)} />
      <Input
        label='Email'
        type='email'
        value={email}
        onChange={({ target }) => (setEmail(target.value), setProblem(''))}
      />
      <Problem>{problem}</Problem>
      <div className='flex justify-end'>
        <Btn type='submit' disabled={!name.trim() || !email.trim()}>
          Add
        </Btn>
      </div>
    </form>
  );
}
function PayForm({ contractor, onDone }: { contractor: Contractor; onDone: () => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const [memo, setMemo] = useState('');
  const [problem, setProblem] = useState('');
  const cents = amount(text);
  return (
    <form
      className='space-y-4 pb-3'
      onSubmit={(event) => {
        event.preventDefault();
        const result = payContractor(contractor.id, cents, memo.trim());
        if (!result.ok) return setProblem(result.message);
        toast(`${usd(cents)} sent to ${contractor.name}.`);
        onDone();
      }}
    >
      <Input
        label='Amount ($)'
        inputMode='decimal'
        placeholder='1,200.00'
        value={text}
        onChange={({ target }) => (setText(target.value), setProblem(''))}
      />
      <Input
        label='For'
        maxLength={100}
        placeholder='Logo and brand colors'
        value={memo}
        onChange={({ target }) => setMemo(target.value)}
      />
      {!contractor.actorId && (
        <Note tone='warn'>
          Nobody you know uses this address. Check it before you pay: transfers do not come back.
        </Note>
      )}
      <Problem>{problem}</Problem>
      <div className='flex justify-end'>
        <Btn type='submit' disabled={cents <= 0}>
          Pay {cents > 0 ? usd(cents) : ''}
        </Btn>
      </div>
    </form>
  );
}
