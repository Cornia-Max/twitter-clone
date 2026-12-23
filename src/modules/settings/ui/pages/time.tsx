import { useState } from 'react';
import { HOUR, MINUTE } from '@/kernel/clock';
import {
  replyTimeInWords,
  setReplyTime,
  useMessagesOnTheWay,
  useNotReadYet,
  useReplyTime
} from '@/world/pace';
import { plural } from '@/ui/format';
import { Button, MaterialDialog, TextField } from '../../shared/controls';
import { Group, Page, RadioRow, Row } from '../kit';
import { SkipSection, SpeedSection } from './time-ahead';

const CHOICES = [
  { after: 0, title: 'Instant', detail: 'Everybody answers right away' },
  { after: MINUTE, title: 'After 1 minute', detail: 'They read it, think and write back' },
  { after: 5 * MINUTE, title: 'After 5 minutes', detail: 'Time to do something else in between' }
];
const LONGEST = 24 * 60;

function RepliesSection(): React.JSX.Element {
  const after = useReplyTime();
  const onTheWay = useMessagesOnTheWay();
  const unopened = useNotReadYet();
  const [asking, setAsking] = useState(false);
  const own = after !== null && !CHOICES.some((choice) => choice.after === after);
  return (
    <>
      <Group
        title='How fast do others reply?'
        role='radiogroup'
        label='How fast others reply'
        note='For everybody who answers you: mail, texts, X, Discord, support, and what companies decide. On the phone, offices are open and queues are short. Bills, deadlines, parcels and work keep their own dates.'
      >
        {CHOICES.map((choice) => (
          <RadioRow
            key={choice.after}
            title={choice.title}
            detail={choice.detail}
            on={after === choice.after}
            onSelect={() => setReplyTime(choice.after)}
          />
        ))}
        <RadioRow
          title='Your own delay'
          detail={own ? replyTimeInWords(after) : 'Choose the minutes yourself'}
          on={own}
          onSelect={() => setAsking(true)}
        />
        <RadioRow
          title='Real time'
          detail='As long as it really takes: a friend minutes, a company hours or a day, offices when they are open'
          on={after === null}
          onSelect={() => setReplyTime(null)}
        />
      </Group>
      <Group note='The button “Speed up” in the quick settings switches between real time and your last choice. Swipe down from the top of the screen to find it.'>
        <Row
          title={
            onTheWay
              ? `${plural(onTheWay, 'message')} on the way to you`
              : unopened
                ? `${plural(unopened, 'message')} of yours not answered yet`
                : 'No message on the way right now'
          }
          detail={
            (onTheWay || unopened) && after === null
              ? 'Choose a faster time above and it goes quicker'
              : undefined
          }
        />
      </Group>
      {asking && <DelayDialog after={own ? after : 10 * MINUTE} onClose={() => setAsking(false)} />}
    </>
  );
}

function DelayDialog({ after, onClose }: { after: number; onClose: () => void }): React.JSX.Element {
  const [text, setText] = useState(String(Math.round(after / MINUTE)));
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const minutes = Number(text.trim().replace(',', '.'));
    if (!text.trim() || !Number.isFinite(minutes) || minutes < 0 || minutes > LONGEST)
      return setError('Enter minutes between 0 and 1440 (a day).');
    setReplyTime(Math.round(minutes * MINUTE));
    onClose();
  };
  return (
    <MaterialDialog
      open
      onClose={onClose}
      title='Your own delay'
      actions={
        <>
          <Button look='text' size='s' onClick={onClose}>
            Cancel
          </Button>
          <Button size='s' onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <form
        noValidate
        className='pt-2'
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField
          label='Minutes until they answer'
          inputMode='decimal'
          autoFocus
          value={text}
          error={error}
          hint={`${HOUR / MINUTE} is an hour`}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          onFocus={(event) => event.target.select()}
        />
      </form>
    </MaterialDialog>
  );
}

export const TimePage = (): React.JSX.Element => (
  <Page title='Speed & time'>
    <RepliesSection />
    <SkipSection />
    <SpeedSection />
  </Page>
);
