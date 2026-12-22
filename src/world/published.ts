import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/*
 * What is online in this world and can be taken offline again. The product that hosts something knows how to find it, take
 * it down and put it back; who wants it gone and why is decided elsewhere: a copyright notice, a court, the platform's
 * own rules.
 */

export interface Published {
  /** Unique on its platform and stable: a post id, 'model:owner/name', a project id. */
  ref: string;
  kind: 'post' | 'picture' | 'model' | 'dataset' | 'app' | 'code' | 'website' | 'product' | 'campaign';
  title: string;
  /** Where anybody can see it. */
  url: string;
  /** Who put it there. Absent for the player. */
  byId?: Id;
  at: Ms;
  /** What somebody who looks at it sees, in a few hundred characters: the text, what a picture shows, what a repo holds. */
  shows: string;
  /** The files, when it is made of files anybody can read: a vfs volume. */
  volume?: string;
  /** Addresses of the pictures it shows. */
  pictures?: string[];
}

export interface Removal {
  reason: 'copyright' | 'trademark' | 'court' | 'rules';
  /** Who asked for it, as the platform names them in its notice. */
  by: string;
  at: Ms;
  /** Where the notice or order can be read. */
  noticeUrl?: string;
}

export interface Platform {
  /** 'x', 'huggingface', 'github', 'vercel' */
  id: string;
  name: string;
  /** Where its copyright agent really takes notices. */
  copyrightMail: string;
  copyrightUrl?: string;
  /** What the player has online there right now, newest first. */
  mine(): Published[];
  /** By its ref or by its address, whoever published it. Null when it is not there (any more). */
  find(refOrUrl: string): Published | null;
  /** What others have online there and the player could have seen, newest first. Real things included. */
  others?(): Published[];
  /** Takes it offline and leaves what the real platform shows in its place. False when it was not there. */
  takeDown(ref: string, removal: Removal): boolean | Promise<boolean>;
  /** As if nothing had happened. False when that is no longer possible. */
  putBack(ref: string): boolean | Promise<boolean>;
}

/** Something that is online, and where. */
export type Located = Published & { platform: string };

const platforms = new Map<string, Platform>();

/** Call it in `start()`. */
export function hostContent(platform: Platform): Unsubscribe {
  platforms.set(platform.id, platform);
  return () => {
    if (platforms.get(platform.id) === platform) platforms.delete(platform.id);
  };
}

export const platformOf = (id: string): Platform | undefined => platforms.get(id);
export const allPlatforms = (): Platform[] => [...platforms.values()];

/** Everything the player has online anywhere, newest first. */
export const publishedByPlayer = (): Located[] =>
  allPlatforms()
    .flatMap((platform) => platform.mine().map((item) => ({ ...item, platform: platform.id })))
    .sort((a, b) => b.at - a.at);

/** By its ref or its address, on whatever platform it is. */
export function findPublished(refOrUrl: string): Located | null {
  for (const platform of platforms.values()) {
    const item = platform.find(refOrUrl);
    if (item) return { ...item, platform: platform.id };
  }
  return null;
}
