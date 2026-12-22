import { z } from 'zod';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import type { PublicServer } from './catalogue';
import type { Ms } from '@/contracts/common';

/*
 * Servers of the real Discord, as its public invite preview describes them. Only the invites are written here: names,
 * pictures and numbers are Discord's.
 */

const INVITES: Partial<Record<PublicServer['category'], string[]>> = {
  'Science & Tech': ['midjourney', 'openai', 'anthropic', 'cursor', 'runpod', 'nvidiadeveloper'],
  Education: ['python', 'programming', 'reactiflux'],
  Gaming: ['minecraft', 'valorant', 'genshinimpact', 'fortnite']
};
const CODES = Object.values(INVITES).flat();

const Preview = z.object({
  guild: z.object({
    id: z.string(),
    name: z.string(),
    icon: z.string().nullish(),
    splash: z.string().nullish(),
    description: z.string().nullish()
  }),
  approximate_member_count: z.number(),
  approximate_presence_count: z.number()
});

export interface RealServer {
  id: string;
  name: string;
  description: string;
  icon?: string;
  splash?: string;
  members: number;
  online: number;
  at: Ms;
}
export const realServers = createSlice('discord.real', () => ({ byCode: {} as Record<string, RealServer> }));

export async function readInvite(code: string): Promise<RealServer | null> {
  const answer = await mirror.raw(
    `https://discord.com/api/v10/invites/${encodeURIComponent(code)}?with_counts=true`
  );
  let body: unknown;
  try {
    body = JSON.parse(answer?.body ?? 'null');
  } catch {
    return null;
  }
  const { success, data } = Preview.safeParse(body);
  if (!success) return null;
  const { id, name, icon, splash, description } = data.guild;
  const server: RealServer = {
    id,
    name,
    description: description ?? '',
    ...(icon && { icon: `https://cdn.discordapp.com/icons/${id}/${icon}.png?size=128` }),
    ...(splash && { splash: `https://cdn.discordapp.com/splashes/${id}/${splash}.png?size=512` }),
    members: data.approximate_member_count,
    online: data.approximate_presence_count,
    at: clock.now()
  };
  if (CODES.includes(code)) realServers.set((s) => void (s.byCode[code] = server));
  return server;
}

let reading = false;
let askedAt = 0;
/** Reads the numbers again when somebody looks at them and they are from another day, one server after the other. */
export async function readServers(): Promise<void> {
  if (reading || !isOnline() || Date.now() - askedAt < HOUR) return;
  reading = true;
  askedAt = Date.now();
  try {
    for (const code of CODES) {
      if (clock.now() - (realServers.get().byCode[code]?.at ?? 0) < DAY) continue;
      await readInvite(code).catch(() => null);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  } finally {
    reading = false;
  }
}

/** Those that have been read, the biggest first. */
export function searchReal(
  byCode: Record<string, RealServer>,
  query: string,
  category?: string
): (RealServer & { code: string })[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const codes = category ? (INVITES[category as PublicServer['category']] ?? []) : CODES;
  return codes
    .flatMap((code) => (byCode[code] ? [{ ...byCode[code], code }] : []))
    .filter(({ name, description, code }) =>
      words.every((word) => `${name} ${description} ${code}`.toLowerCase().includes(word))
    )
    .sort((a, b) => b.members - a.members);
}
