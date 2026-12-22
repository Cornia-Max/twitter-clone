import { useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { Button, Field, INPUT, ROOT } from './parts';
import type { Letter } from '../engine/claims';

interface LetterProps {
  open: boolean;
  heading: string;
  action: string;
  letter: () => Letter;
  onClose: () => void;
  onSend: (letter: Letter) => void;
}

/** A formal letter with a starting text; what is sent is what the player leaves in it. */
export const LetterDialog = (props: LetterProps): React.JSX.Element => (
  <Dialog
    open={props.open}
    onClose={props.onClose}
    label={props.heading}
    fullScreenOnNarrow
    className={cn(ROOT, 'flex w-[640px] flex-col rounded-[8px] bg-white p-6')}
  >
    <Form {...props} />
  </Dialog>
);

function Form({ heading, action, letter, onClose, onSend }: LetterProps): React.JSX.Element {
  const [{ subject, text }, setLetter] = useState(letter);
  return (
    <>
      <h2 className='mb-4 text-[20px] leading-7'>{heading}</h2>
      <div className='min-h-0 flex-1 overflow-y-auto p-px'>
        <Field
          label='Email Subject'
          value={subject}
          onChange={({ target }) => setLetter({ subject: target.value, text })}
        />
        <label className='mt-4 block text-[14px] font-medium'>
          Email Message
          <textarea
            rows={13}
            value={text}
            onChange={({ target }) => setLetter({ subject, text: target.value })}
            className={cn(INPUT, 'mt-1 resize-none py-2 text-[14px]! leading-[21px] font-normal')}
          />
        </label>
      </div>
      <div className='mt-5 flex gap-3'>
        <Button disabled={!text.trim() || !subject.trim()} onClick={() => onSend({ subject, text })}>
          {action}
        </Button>
        <Button look='soft' onClick={onClose}>
          Cancel
        </Button>
      </div>
    </>
  );
}
