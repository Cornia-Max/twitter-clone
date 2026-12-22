import { useState } from 'react';
import cn from 'clsx';
import { Check, Plus, Trash2 } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { duration, plural } from '@/ui/format';
import { EmojiPicker } from '@/ui/emoji-picker';
import { send, vote } from '../engine/messages';
import { myId } from '../engine/state';
import { Button, Field, IconButton, Modal, ModalFooter, ModalHeader, Select, Toggle } from './kit';
import { SmileIcon } from './icons';
import type { Message, Poll } from '../engine/types';
import type { Id } from '@/contracts/common';

export function PollCard({ message, poll }: { message: Message; poll: Poll }): React.JSX.Element {
  const now = useNow(MINUTE);
  const over = poll.endsAt <= now;
  const mine = poll.options.flatMap(({ votes }, i) => (votes.includes(myId()) ? [i] : []));
  const [picked, setPicked] = useState<number[]>([]);
  const [peek, setPeek] = useState(false);
  const total = poll.options.reduce((sum, { votes }) => sum + votes.length, 0);
  const results = over || peek || mine.length > 0;
  const best = Math.max(...poll.options.map(({ votes }) => votes.length));
  return (
    <div className='w-full max-w-[440px] rounded-lg border border-(--d-line-muted) bg-(--d-high) p-4'>
      <h3 className='text-[16px] leading-5 font-medium text-(--d-strong)'>{poll.question}</h3>
      <p className='mt-1 mb-3 text-[14px] text-(--d-subtle)'>
        {poll.multiple ? 'Select one or more answers' : 'Select one answer'}
      </p>
      <div className='space-y-2' role={poll.multiple ? 'group' : 'radiogroup'}>
        {poll.options.map(({ text, emoji, votes }, i) => {
          const share = total ? Math.round((votes.length / total) * 100) : 0;
          const chosen = results ? mine.includes(i) : picked.includes(i);
          const winner = over && votes.length === best && total > 0;
          return (
            <button
              key={i}
              type='button'
              role={poll.multiple ? 'checkbox' : 'radio'}
              aria-checked={chosen}
              disabled={results}
              onClick={() =>
                setPicked(poll.multiple ? (chosen ? picked.filter((p) => p !== i) : [...picked, i]) : [i])
              }
              className={cn(
                'relative flex min-h-[50px] w-full items-center gap-3 overflow-hidden rounded-lg border px-4 py-2 text-left',
                chosen && !winner
                  ? 'border-[#5865f2]'
                  : winner
                    ? 'border-(--d-online)'
                    : 'border-transparent',
                'bg-(--d-hover) enabled:hover:bg-(--d-active)'
              )}
            >
              {results && (
                <span
                  className={cn(
                    'absolute inset-y-0 left-0 transition-[width] duration-500',
                    winner ? 'bg-(--d-online)/30' : chosen ? 'bg-[#5865f2]/30' : 'bg-(--d-selected)'
                  )}
                  style={{ width: `${share}%` }}
                />
              )}
              {emoji && (
                <span className='relative text-xl leading-none [font-size-adjust:none]'>{emoji}</span>
              )}
              <span className='relative min-w-0 flex-1 text-[14px] leading-[18px] font-semibold'>{text}</span>
              {results ? (
                <span className='relative flex shrink-0 items-center gap-2 text-[14px] text-(--d-subtle)'>
                  {plural(votes.length, 'vote')}
                  <b className='text-(--d-strong)'>{share}%</b>
                  {chosen && (
                    <Check
                      size={18}
                      className={winner ? 'text-(--d-positive)' : 'text-(--d-brandtext)'}
                      strokeWidth={3}
                    />
                  )}
                </span>
              ) : (
                <span
                  className={cn(
                    'relative grid size-[22px] shrink-0 place-items-center border-2',
                    poll.multiple ? 'rounded-[4px]' : 'rounded-full',
                    chosen ? 'border-[#5865f2] bg-[#5865f2] text-white' : 'border-(--d-line-strong)'
                  )}
                >
                  {chosen && <Check size={14} strokeWidth={3.5} />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className='mt-3 flex items-center gap-2 text-[14px] text-(--d-subtle)'>
        <span>{plural(total, 'vote')}</span>
        <span aria-hidden>·</span>
        <span className='flex-1'>{over ? 'Poll closed' : `${duration(poll.endsAt - now)} left`}</span>
        {!over &&
          (mine.length ? (
            <button
              type='button'
              className='text-(--d-link) hover:underline'
              onClick={() => vote(message.channelId, message.id, [])}
            >
              Remove Vote
            </button>
          ) : (
            <>
              <button
                type='button'
                className='text-(--d-link) hover:underline'
                onClick={() => setPeek(!peek)}
              >
                {peek ? 'Go back to vote' : 'Show results'}
              </button>
              {!peek && (
                <Button
                  size='sm'
                  disabled={!picked.length}
                  onClick={() => vote(message.channelId, message.id, picked)}
                >
                  Vote
                </Button>
              )}
            </>
          ))}
      </div>
    </div>
  );
}

const LENGTHS = [
  { value: HOUR, label: '1 Hour' },
  { value: 4 * HOUR, label: '4 Hours' },
  { value: 8 * HOUR, label: '8 Hours' },
  { value: DAY, label: '24 Hours' },
  { value: 3 * DAY, label: '3 Days' },
  { value: 7 * DAY, label: '1 Week' }
];

export function CreatePoll({
  channelId,
  onClose
}: {
  channelId: Id;
  onClose: () => void;
}): React.JSX.Element {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<{ text: string; emoji?: string }[]>([{ text: '' }, { text: '' }]);
  const [length, setLength] = useState(DAY);
  const [multiple, setMultiple] = useState(false);
  const filled = options.filter(({ text }) => text.trim());
  const change = (i: number, patch: Partial<{ text: string; emoji: string }>): void =>
    setOptions(options.map((option, j) => (i === j ? { ...option, ...patch } : option)));
  return (
    <Modal open onClose={onClose} label='Create a Poll' className='w-[480px]' fullScreenOnNarrow>
      <ModalHeader title='Create a Poll' onClose={onClose} />
      <div className='flex-1 space-y-5 overflow-y-auto px-6 pb-2'>
        <Field
          label='Question'
          autoFocus
          maxLength={300}
          placeholder='What question do you want to ask?'
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          hint={`${question.length} / 300`}
        />
        <div>
          <div className='mb-2 text-[16px] font-medium text-(--d-strong)'>Answers</div>
          <div className='space-y-2'>
            {options.map((option, i) => (
              <div key={i} className='flex items-center gap-2'>
                <EmojiPicker
                  side='bottom'
                  align='start'
                  onPick={(emoji) => change(i, { emoji })}
                  trigger={
                    <button
                      type='button'
                      aria-label={`Emoji for answer ${i + 1}`}
                      className='grid size-11 shrink-0 place-items-center rounded-lg text-[20px] text-(--d-subtle) hover:bg-(--d-hover)'
                    >
                      {option.emoji ?? <SmileIcon />}
                    </button>
                  }
                />
                <Field
                  className='flex-1'
                  aria-label={`Answer ${i + 1}`}
                  placeholder='Type your answer'
                  maxLength={55}
                  value={option.text}
                  onChange={(e) => change(i, { text: e.target.value })}
                />
                <IconButton
                  label='Remove answer'
                  disabled={options.length <= 1}
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}
                >
                  <Trash2 size={18} />
                </IconButton>
              </div>
            ))}
          </div>
          {options.length < 10 && (
            <Button
              look='plain'
              className='mt-3 w-full'
              onClick={() => setOptions([...options, { text: '' }])}
            >
              <Plus size={18} /> Add another answer
            </Button>
          )}
        </div>
        <div>
          <div className='mb-2 text-[16px] font-medium text-(--d-strong)'>Duration</div>
          <Select label='Duration' value={length} options={LENGTHS} onChange={setLength} />
        </div>
        <label className='flex items-center justify-between'>
          <span className='text-[16px] font-medium text-(--d-strong)'>Allow Multiple Answers</span>
          <Toggle label='Allow Multiple Answers' on={multiple} onChange={setMultiple} />
        </label>
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!question.trim() || filled.length < 1}
          onClick={() => {
            send(channelId, {
              text: '',
              poll: {
                question: question.trim(),
                multiple,
                endsAt: clock.now() + length,
                options: filled.map(({ text, emoji }) => ({ text: text.trim(), emoji, votes: [] }))
              }
            });
            onClose();
          }}
        >
          Post
        </Button>
      </ModalFooter>
    </Modal>
  );
}
