import { updateXSettings, useXSettings } from '../../../engine';
import { Icon, IconButton, useNav } from '../../../ui';
import { CheckRow, Section } from '../parts';

export const DmRules = (): React.JSX.Element => {
  const { dmsFrom, readReceipts, push } = useXSettings();
  return (
    <>
      <Section
        title='Allow message requests from:'
        text='People you follow will always be able to message you.'
      >
        {(
          [
            ['nobody', 'No one', ''],
            ['verified', 'Verified users', 'Only people with a checkmark can send you message requests.'],
            ['everyone', 'Everyone', 'Strangers, companies and brands can write to you too.']
          ] as const
        ).map(([value, title, text]) => (
          <CheckRow
            key={value}
            round
            title={title}
            text={text || undefined}
            checked={dmsFrom === value}
            onChange={() => updateXSettings({ dmsFrom: value })}
          />
        ))}
      </Section>
      <Section>
        <CheckRow
          title='Show read receipts'
          text='When someone sends you a message, they know you’ve seen it. If you turn this off, you won’t see “Seen” either.'
          checked={readReceipts}
          onChange={(on) => updateXSettings({ readReceipts: on })}
        />
        <CheckRow
          title='Notify me about new messages'
          checked={push.messages}
          onChange={(on) => updateXSettings({ push: { ...push, messages: on } })}
        />
      </Section>
    </>
  );
};

export function MessageSettings(): React.JSX.Element {
  const { close } = useNav();
  return (
    <div className='h-full overflow-y-auto'>
      <header className='flex h-[53px] items-center gap-5 px-2'>
        <IconButton label='Back' onClick={close} className='ml-1'>
          <Icon name='back' />
        </IconButton>
        <h1 className='text-xl font-bold'>Message settings</h1>
      </header>
      <DmRules />
    </div>
  );
}
