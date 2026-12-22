import { useEffect } from 'react';
import { names } from '../../../engine/names';
import { verifyContact } from '../../../engine/names/contact';
import { Button, Notice, PANEL } from '../kit';
import type { Go } from './frame';

/** Where the link in the mail leads: opening it is the proof. */
export function Verify({ code, go }: { code: string; go: Go }): React.JSX.Element {
  const { contact } = names.use((s) => ({ contact: s.contact }));
  useEffect(() => void verifyContact(code), [code]);
  const good = !!contact?.done;
  return (
    <div className='mx-auto max-w-xl px-5 py-12'>
      <h1 className='text-3xl font-light text-(--muted)'>Contact verification</h1>
      <div className='mt-6 grid justify-items-start gap-5'>
        <Notice kind={good ? 'good' : 'error'}>
          {good
            ? 'Thank you. Your contact details are verified and all your domains work.'
            : 'This link is not valid any more. Use the one in the latest email from us.'}
        </Notice>
        <Button look='orange' className='h-11!' onClick={() => go(`${PANEL}/domains/list/`)}>
          Go to my domains
        </Button>
      </div>
    </div>
  );
}
