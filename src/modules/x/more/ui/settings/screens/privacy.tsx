import { useState } from 'react';
import {
  accountById,
  block,
  mute,
  setInterests,
  TOPICS,
  updateXSettings,
  useMe,
  useMyId,
  useXSettings,
  viewAccount
} from '../../../../engine';
import { life, relations } from '../../../../engine/state';
import { Empty, Field, Icon, IconButton, useActions, UserCell, XButton } from '../../../../ui';
import { setProtected, useFollowRequests } from '../../../engine/privacy';
import { topicName } from '../../creator/analytics';
import { CheckRow, Chip, LinkRow, Section } from '../../parts';

export function PrivacyHome(): React.JSX.Element {
  const requests = useFollowRequests();
  return (
    <>
      <Section title='Your X activity'>
        <LinkRow
          icon='people'
          title='Audience, media and tagging'
          text='Manage what information you allow other people on X to see.'
          path='/settings/privacy_and_safety/audience'
        />
        {requests.length > 0 && (
          <LinkRow
            icon='userPlus'
            title='Follower requests'
            value={requests.length}
            path='/follower_requests'
          />
        )}
        <LinkRow
          icon='mail'
          title='Direct Messages'
          text='Manage who can message you directly.'
          path='/settings/privacy_and_safety/direct_messages'
        />
      </Section>
      <Section title='Content you see'>
        <LinkRow
          icon='heart'
          title='Interests'
          text='Decide what you see on X.'
          path='/settings/privacy_and_safety/interests'
        />
        <LinkRow
          icon='mute'
          title='Mute and block'
          text='Manage the accounts and words that you’ve muted or blocked.'
          path='/settings/privacy_and_safety/mute_and_block'
        />
      </Section>
    </>
  );
}

export function Audience(): React.JSX.Element | null {
  const { confirm } = useActions();
  const me = useMe();
  if (!me) return null;
  return (
    <>
      <Section>
        <CheckRow
          title='Protect your posts'
          text='When selected, your posts and other account information are only visible to people who follow you. New followers have to ask.'
          checked={!!me.protected}
          onChange={(on) =>
            confirm({
              title: on ? 'Protect your posts?' : 'Unprotect your posts?',
              text: on
                ? 'This will make them visible only to your X followers, and new followers need your approval.'
                : 'This will make them public. Anyone will be able to see and interact with your posts, and waiting requests are accepted.',
              confirm: on ? 'Protect' : 'Unprotect',
              run: () => setProtected(on)
            })
          }
        />
      </Section>
      {me.protected && <LinkRow title='Follower requests' path='/follower_requests' />}
    </>
  );
}

export function Interests(): React.JSX.Element {
  const id = useMyId();
  const { toast } = useActions();
  const taste = life.use((s) => s.taste[id ?? '']) ?? {};
  const [chosen, setChosen] = useState(() =>
    Object.entries(taste)
      .filter(([, weight]) => (weight ?? 0) >= 2)
      .map(([topic]) => topic)
  );
  return (
    <div className='flex flex-col gap-5 px-4 py-2'>
      <div className='flex flex-wrap gap-2'>
        {TOPICS.map((topic) => {
          const on = chosen.includes(topic);
          return (
            <Chip
              key={topic}
              on={on}
              onClick={() => setChosen(on ? chosen.filter((t) => t !== topic) : [...chosen, topic])}
            >
              {topicName(topic)}
            </Chip>
          );
        })}
      </div>
      <XButton
        className='w-fit'
        disabled={!chosen.length}
        onClick={() => {
          setInterests(chosen);
          toast('Your timeline will follow your interests.');
        }}
      >
        Save
      </XButton>
    </div>
  );
}

export const MuteAndBlock = (): React.JSX.Element => (
  <>
    <LinkRow title='Blocked accounts' path='/settings/privacy_and_safety/blocked' />
    <LinkRow title='Muted accounts' path='/settings/privacy_and_safety/muted' />
    <LinkRow title='Muted words' path='/settings/privacy_and_safety/muted_words' />
    <LinkRow title='Muted notifications' path='/settings/notifications/filters' />
  </>
);

function People({ kind }: { kind: 'blocked' | 'muted' }): React.JSX.Element {
  const me = useMyId();
  const { attempt } = useActions();
  const list = relations.use((s) => ({ l: me ? s.byAccount[me]?.[kind] : undefined })).l ?? {};
  // Those undone here stay until the page is left, like on X.
  const [ids] = useState(() => Object.keys(list));
  if (!ids.length)
    return kind === 'blocked' ? (
      <Empty title='Block unwanted accounts'>
        When you block someone, they won’t be able to follow or message you.
      </Empty>
    ) : (
      <Empty title='Mute unwanted accounts'>
        Posts from muted accounts won’t show up in your Home timeline.
      </Empty>
    );
  return (
    <>
      {ids.map((id) => {
        const account = accountById(id);
        const on = !!list[id];
        return account ? (
          <UserCell
            key={id}
            account={viewAccount(account)}
            bio
            action={
              <XButton
                size='sm'
                look={on ? 'danger' : 'outline'}
                onClick={() => void attempt(() => (kind === 'blocked' ? block(id) : mute(id)))}
              >
                {kind === 'blocked' ? (on ? 'Blocked' : 'Block') : on ? 'Muted' : 'Mute'}
              </XButton>
            }
          />
        ) : null;
      })}
    </>
  );
}
export const Blocked = (): React.JSX.Element => <People kind='blocked' />;
export const Muted = (): React.JSX.Element => <People kind='muted' />;

export function MutedWords(): React.JSX.Element {
  const { mutedWords } = useXSettings();
  const [word, setWord] = useState('');
  const add = (): void => {
    const next = word.trim();
    if (next && !mutedWords.some((w) => w.toLowerCase() === next.toLowerCase()))
      updateXSettings({ mutedWords: [next, ...mutedWords] });
    setWord('');
  };
  return (
    <>
      <form
        className='flex items-start gap-2 p-4'
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Field
          label='Enter word or phrase'
          value={word}
          onText={setWord}
          className='flex-1'
          hint='You can mute one word, phrase, @username, or hashtag at a time.'
        />
        <XButton type='submit' className='mt-3' disabled={!word.trim()}>
          Save
        </XButton>
      </form>
      {mutedWords.map((w) => (
        <div key={w} className='flex items-center gap-2 border-t border-(--x-line) py-2 pr-3 pl-4'>
          <span className='min-w-0 flex-1'>
            {w}
            <span className='block text-[13px] text-(--x-dim)'>
              Forever, in your timeline and notifications
            </span>
          </span>
          <IconButton
            label={`Unmute ${w}`}
            onClick={() => updateXSettings({ mutedWords: mutedWords.filter((x) => x !== w) })}
          >
            <Icon name='sound' className='text-(--x-danger)' />
          </IconButton>
        </div>
      ))}
      {!mutedWords.length && (
        <Empty title='Add muted words'>
          When you mute words, you won’t get any new notifications for posts that include them or see them in
          your Home timeline.
        </Empty>
      )}
    </>
  );
}
