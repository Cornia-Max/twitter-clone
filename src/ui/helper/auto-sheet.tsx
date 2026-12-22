import { useState } from 'react';
import cn from 'clsx';
import { openSheet, toast } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { answerForMe, goOn, helper, sentFor, stopAnswering } from '@/world/helper';
import { Chip, FADED, Mark, PHONE, SOFT } from './kit';
import type { Standing, Talk } from '@/world/helper';

const RULES = [
  'Answer questions about dates and details.',
  'Never agree to anything above $500.',
  'Ask me about anything legal.'
];

/** The limits, in one's own words. */
export function RuleField({
  rule,
  setRule
}: {
  rule: string;
  setRule: (rule: string) => void;
}): React.JSX.Element {
  return (
    <>
      <textarea
        aria-label='What it may do'
        rows={3}
        value={rule}
        onChange={({ target }) => setRule(target.value)}
        placeholder='Answer suppliers. Never agree to anything above $500. Ask me about anything legal.'
        className='w-full resize-none rounded-2xl border border-neutral-500/35 bg-transparent px-4 py-3 text-[16px] leading-6 outline-none placeholder:opacity-55 focus:border-(--ai)'
      />
      <div className='flex flex-wrap gap-2 pt-2'>
        {RULES.filter((one) => !rule.includes(one)).map((one) => (
          <Chip
            key={one}
            className='h-8! text-[13px]!'
            onClick={() => setRule(`${rule.trim()} ${one}`.trim())}
          >
            {one.replace(/\.$/, '')}
          </Chip>
        ))}
      </div>
    </>
  );
}

function AutoSheet({ talk, close }: { talk: Talk; close: () => void }): React.JSX.Element {
  const known = helper.use((s) => s.standing[`${talk.app}:${talk.ref}`]);
  const [rule, setRule] = useState(known?.rule || helper.get().all.rule);
  const all = helper.use((s) => s.sent);
  const sent = sentFor(talk.app, talk.ref, all).slice(0, 5);
  return (
    <div className={cn('px-5 pt-1 pb-6', PHONE)}>
      <h2 className='flex items-center gap-2 pb-1 text-[20px] font-medium'>
        <span className='text-(--ai)'>
          <Mark size={20} />
        </span>
        Answer {talk.with} for me
      </h2>
      <p className={cn('pb-4 text-[14px] leading-5', FADED)}>
        It answers what is routine and shows you what it sent. Money above your limit, law, press and anything
        odd stays with you. Say what it may do.
      </p>
      <RuleField rule={rule} setRule={setRule} />
      {!!sent.length && (
        <div className={cn('mt-4 space-y-3 rounded-2xl p-4 text-[14px] leading-5', SOFT)}>
          {sent.map((one) => (
            <p key={one.id}>
              <span className={cn('block text-[12.5px]', FADED)}>Sent {timeAgo(one.at)}</span>
              {one.text}
            </p>
          ))}
        </div>
      )}
      <div className='mt-5 flex gap-2.5'>
        <button
          type='button'
          className='h-12 flex-1 rounded-full bg-neutral-500/15 text-[15px] font-medium'
          onClick={() => {
            if (known?.on) stopAnswering(talk.app, talk.ref, talk.with);
            close();
          }}
        >
          {known?.on ? 'Turn off' : 'Cancel'}
        </button>
        <button
          type='button'
          className='h-12 flex-1 rounded-full bg-(--ai) text-[15px] font-medium text-(--ai-on)'
          onClick={() => {
            answerForMe(talk, rule);
            toast(`Answering ${talk.with} for you`);
            close();
          }}
        >
          {known?.on ? 'Save' : 'Turn on'}
        </button>
      </div>
    </div>
  );
}

export const openAuto = (talk: Talk): void =>
  void openSheet<void>((close) => <AutoSheet talk={talk} close={() => close()} />);

/** Says in the conversation that somebody else is answering it, with the way out next to it. */
export function AutoLine({ talk, standing }: { talk: Talk; standing: Standing }): React.JSX.Element {
  const all = helper.use((s) => s.sent);
  const count = sentFor(talk.app, talk.ref, all).length;
  return (
    <div className={cn('flex items-center gap-2 rounded-xl py-1 pr-1.5 pl-3 text-[14px] leading-5', SOFT)}>
      <button type='button' className='min-w-0 flex-1 py-1.5 text-left' onClick={() => openAuto(talk)}>
        <span className='block font-medium'>
          {standing.waits
            ? 'This one is yours'
            : count
              ? `Answered ${count} ${count === 1 ? 'time' : 'times'} for you`
              : 'Answering for you'}
        </span>
        <span className={cn('block', standing.waits ? '' : 'truncate', FADED)}>
          {standing.waits ?? (standing.rule || 'Only what is routine')}
        </span>
      </button>
      {standing.waits && (
        <Chip className='h-8!' onClick={() => goOn(talk.app, talk.ref)}>
          Go on
        </Chip>
      )}
      <Chip className='h-8!' onClick={() => stopAnswering(talk.app, talk.ref, talk.with)}>
        Turn off
      </Chip>
    </div>
  );
}
