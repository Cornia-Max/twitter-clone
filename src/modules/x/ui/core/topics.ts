import type { Topic } from '../../engine/types';

const NAMES: Record<Topic, string> = {
  ai: 'AI',
  dev: 'Software',
  tech: 'Technology',
  startups: 'Business',
  news: 'News',
  politics: 'Politics',
  science: 'Science',
  space: 'Space',
  sport: 'Sports',
  music: 'Music',
  games: 'Gaming',
  film: 'Movies & TV',
  art: 'Art & Design',
  finance: 'Stocks & Economy',
  crypto: 'Crypto',
  food: 'Food',
  health: 'Health',
  weather: 'Weather',
  life: 'Everyday life'
};
/** What X calls a subject. */
export const topicName = (topic: Topic): string => NAMES[topic];
