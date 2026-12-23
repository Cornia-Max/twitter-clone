import { DAY } from '@/kernel/clock';
import { isOut, matterOf, stories } from './state';
import type { Ms } from '@/contracts/common';

/**
 * What everybody knows and some bring up by themselves, for people who write about their day: nearly always right after
 * the player said so, half as often every two days later, and now and then for as long as it goes on.
 */
export function talkedOf(now: Ms, chance: (probability: number) => boolean): string[] {
  return stories
    .get()
    .items.filter(
      (story) =>
        isOut(story) &&
        !story.goneAt &&
        !story.endedAt &&
        !story.grave &&
        story.size >= 0.12 &&
        chance(
          Math.max(
            0.06,
            Math.min(0.95, 0.4 + story.size) * 0.5 ** ((now - (story.outAt ?? story.at)) / (2 * DAY))
          )
        )
    )
    .slice(0, 2)
    .map(({ title, facts, newsAt }) => {
      const matter = matterOf(facts)
        .map(({ text }) => text)
        .join(' ');
      const how =
        newsAt && now - newsAt < DAY
          ? 'Only became known today, and many talk about it'
          : 'Widely known, and people still talk about it';
      return `${how}: ${matter.length > 260 ? title : matter || title}`;
    });
}
