import { updateXSettings, useXSettings } from '../../../../engine';
import { CheckRow, LinkRow, Section } from '../../parts';

export const NotificationHome = (): React.JSX.Element => (
  <>
    <LinkRow
      icon='sliders'
      title='Filters'
      text='Choose the notifications you’d like to see — and those you don’t.'
      path='/settings/notifications/filters'
    />
    <LinkRow
      icon='bell'
      title='Preferences'
      text='Select what buzzes your phone.'
      path='/settings/notifications/push'
    />
  </>
);

export function NotificationFilters(): React.JSX.Element {
  const { quiet = {} } = useXSettings();
  return (
    <>
      <Section
        title='Mute notifications from people:'
        text='These filters won’t affect notifications from people you follow.'
      >
        {(
          [
            ['notFollowing', 'You don’t follow'],
            ['notFollowers', 'Who don’t follow you'],
            ['newAccounts', 'With a new account'],
            ['noPhoto', 'Who have a default profile photo']
          ] as const
        ).map(([key, title]) => (
          <CheckRow
            key={key}
            title={title}
            checked={!!quiet[key]}
            onChange={(on) => updateXSettings({ quiet: { ...quiet, [key]: on } })}
          />
        ))}
      </Section>
      <LinkRow title='Muted words' path='/settings/privacy_and_safety/muted_words' />
    </>
  );
}

export function NotificationPreferences(): React.JSX.Element {
  const { push } = useXSettings();
  const all = Object.values(push).some(Boolean);
  return (
    <>
      <Section>
        <CheckRow
          title='Push notifications'
          text='Get push notifications to find out what’s going on when you’re not on X.'
          checked={all}
          onChange={(on) =>
            updateXSettings({ push: { likes: on, reposts: on, replies: on, follows: on, messages: on } })
          }
        />
      </Section>
      {all && (
        <Section title='Related to you and your posts'>
          {(
            [
              ['replies', 'Mentions and replies'],
              ['reposts', 'Reposts'],
              ['likes', 'Likes'],
              ['follows', 'New followers'],
              ['messages', 'Direct Messages']
            ] as const
          ).map(([key, title]) => (
            <CheckRow
              key={key}
              title={title}
              checked={push[key]}
              onChange={(on) => updateXSettings({ push: { ...push, [key]: on } })}
            />
          ))}
        </Section>
      )}
    </>
  );
}
