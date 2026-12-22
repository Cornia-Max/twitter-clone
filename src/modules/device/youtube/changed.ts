import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { holdings } from '@/world/holdings';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { Video } from './videos';

/*
 * What a company the player runs changed on its YouTube channel. The videos are the real ones and stay as they are on
 * the real YouTube; everything here lies over them wherever they are listed, found or watched in this world.
 */

export interface VideoChange {
  title?: string;
  text?: string;
  thumbnail?: string;
  /** Unlisted plays with its link and is in no list, a private one plays for nobody but the channel. */
  state?: 'unlisted' | 'private' | 'deleted';
  commentsOff?: boolean;
  at: Ms;
}
export interface CommunityPost {
  id: Id;
  at: Ms;
  text: string;
  media?: MediaItem[];
}
export interface ChannelChange {
  about?: string;
  picture?: string;
  posts: CommunityPost[];
}
export const changed = createSlice('youtube_changed', () => ({
  videos: {} as Record<string, VideoChange>,
  channels: {} as Record<string, ChannelChange>
}));

/** Channels whose address says nothing about the domain of their company. */
const CHANNELS: Record<string, string> = {
  'anthropic.com': '/@anthropic-ai',
  'openai.com': '/@OpenAI',
  'deepmind.google': '/@googledeepmind',
  'huggingface.co': '/@HuggingFace',
  'mistral.ai': '/@MistralAI',
  'x.ai': '/@xai',
  'nvidia.com': '/@NVIDIA',
  'meta.com': '/@Meta',
  'google.com': '/@Google',
  'microsoft.com': '/@Microsoft',
  'apple.com': '/@Apple',
  'tesla.com': '/@tesla',
  'spacex.com': '/@SpaceX',
  'stripe.com': '/@stripe',
  'github.com': '/@GitHub',
  'discord.com': '/@discord',
  'spotify.com': '/@Spotify',
  'netflix.com': '/@Netflix',
  'amazon.com': '/@amazon'
};
export const channelOf = (domain: string | undefined): string | undefined =>
  domain ? CHANNELS[domain] : undefined;
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The company of the player that this channel belongs to. */
export const bossOf = (path: string): Id | undefined =>
  Object.values(holdings.get().items).find(
    ({ control, domain }) => control && !!channelOf(domain) && same(channelOf(domain)!, path)
  )?.companyId;

export const changeOf = (id: string): VideoChange | undefined => changed.get().videos[id];
export function changeVideo(id: string, patch: Partial<Omit<VideoChange, 'at'>>): void {
  changed.set((s) => void (s.videos[id] = { ...s.videos[id], ...patch, at: clock.now() }));
}
export const forgetChange = (id: string): void => changed.set((s) => void delete s.videos[id]);
export function changeChannel(path: string, recipe: (channel: ChannelChange) => void): void {
  changed.set((s) => recipe((s.channels[path] ??= { posts: [] })));
}
export function postCommunity(path: string, text: string, media?: MediaItem[]): CommunityPost {
  const post: CommunityPost = {
    id: newId('ytp'),
    at: clock.now(),
    text: text.trim(),
    ...(media?.length && { media })
  };
  changeChannel(path, (channel) => void channel.posts.unshift(post));
  return post;
}

/** A video as it is in this world. */
export const inThisWorld = (video: Video, change: VideoChange | undefined): Video =>
  change?.title || change?.text !== undefined
    ? { ...video, title: change.title ?? video.title, text: change.text ?? video.text }
    : video;
export const listed = (change: VideoChange | undefined): boolean => !change?.state;
