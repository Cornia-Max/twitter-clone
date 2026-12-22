import { useMemo } from 'react';
import { createSlice } from '@/kernel/slice';
import { myId, setInterests, TOPICS, useMyId } from '../../engine';
import { useNav } from '../core/nav';
import { topicName } from '../core/topics';
import { DialogHeader, XDialog } from '../parts/dialog';
import { XButton } from '../parts/button';
import { pinList, useLists } from '../../more/engine/lists';
import type { Id } from '@/contracts/common';
import type { Topic } from '../../engine/types';

const tabs = createSlice('x.topicTabs', () => ({ byAccount: {} as Record<Id, Topic[]> }));
/** What stands beside "Following" before anybody has chosen. */
const USUAL: Topic[] = ['sport', 'startups'];

export function useTopicTabs(): Topic[] {
  const my = useMyId();
  const chosen = tabs.use((s) => (my ? s.byAccount[my] : undefined));
  return useMemo(() => (my ? (chosen ?? USUAL) : []), [my, chosen]);
}

const picks = createSlice('x.interests', () => ({ done: {} as Record<string, boolean> }));
export const useAsked = (accountId?: Id): boolean => picks.use((s) => !!s.done[accountId ?? '']);
/** What a new account wants to see, or nothing when it would rather not say. It is only asked once. */
export function chooseInterests(topics: Topic[]): void {
  const my = myId();
  if (!my) return;
  picks.set((s) => void (s.done[my] = true));
  if (!topics.length) return;
  setInterests(topics);
  tabs.set((s) => void (s.byAccount[my] = topics.slice(0, 3)));
}

const toggle = (topic: Topic, now: Topic[]): void => {
  const my = myId();
  if (my)
    tabs.set(
      (s) =>
        void (s.byAccount[my] = now.includes(topic) ? now.filter((one) => one !== topic) : [...now, topic])
    );
};

/** The "+" beside the timelines: subjects and Lists that get a tab of their own. */
export function ChooseTimelines({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const topics = useTopicTabs();
  const lists = useLists();
  const { navigate } = useNav();
  const chip = (key: string, label: string, on: boolean, change: () => void): React.JSX.Element => (
    <XButton key={key} size='sm' look={on ? 'solid' : 'outline'} aria-pressed={on} onClick={change}>
      {label}
    </XButton>
  );
  return (
    <XDialog open={open} onClose={onClose} label='Timelines' fill={false} className='w-[min(92cqw,440px)]'>
      <DialogHeader title='Timelines' onClose={onClose} />
      <div className='px-5 pb-6'>
        <p className='text-(--x-dim)'>Each one you add gets a tab on Home.</p>
        <h3 className='mt-5 mb-3 text-[17px] font-extrabold'>Topics</h3>
        <div className='flex flex-wrap gap-2'>
          {TOPICS.map((topic) =>
            chip(topic, topicName(topic), topics.includes(topic), () => toggle(topic, topics))
          )}
        </div>
        <h3 className='mt-6 mb-3 text-[17px] font-extrabold'>Your Lists</h3>
        <div className='flex flex-wrap gap-2'>
          {lists.map(({ id, name, pinned }) => chip(id, name, pinned, () => pinList(id, !pinned)))}
          {!lists.length && (
            <XButton size='sm' look='outline' onClick={() => navigate('/i/lists')}>
              Create a List
            </XButton>
          )}
        </div>
      </div>
    </XDialog>
  );
}
