import { MirrorError } from './guard';
import { request } from './http';
import type { MirrorDiscordServer } from '@/contracts/mirror';

/*
 * What Discord tells anybody who holds an invite: the card behind discord.gg/<code>, before joining. It is the only part
 * of their service that is read here; messages and members are nobody's business but their own.
 */

interface Preview {
  guild?: {
    id: string;
    name: string;
    icon?: string | null;
    banner?: string | null;
    splash?: string | null;
    description?: string | null;
    features?: string[];
    verification_level?: number;
    nsfw_level?: number;
    vanity_url_code?: string | null;
    premium_subscription_count?: number | null;
  };
  profile?: { tag?: string | null } | null;
  channel?: { name?: string | null; type?: number } | null;
  approximate_member_count?: number;
  approximate_presence_count?: number;
}

const HASH = /^(a_)?[0-9a-f]{32}$/;
const picture = (
  kind: 'icons' | 'banners' | 'splashes',
  id: string,
  hash: string | null | undefined,
  size: number
): string | undefined =>
  hash && HASH.test(hash) ? `https://cdn.discordapp.com/${kind}/${id}/${hash}.png?size=${size}` : undefined;

/** Null: there is no such invite, or not any more. */
export async function discordInvite(code: string): Promise<MirrorDiscordServer | null> {
  const answer = await request(
    `https://discord.com/api/v10/invites/${encodeURIComponent(code)}?with_counts=true`,
    { accept: 'application/json', strictSize: true, timeoutMs: 8000 }
  );
  if (answer.status === 404 || answer.status === 410) return null;
  if (answer.status < 200 || answer.status > 299)
    throw new MirrorError(answer.status === 429 ? 'busy' : 'status', 'Discord did not answer', answer.status);
  const { guild, profile, channel, ...numbers } = answer.json<Preview>();
  // Invites to a group chat or to a friend have no server behind them.
  if (!guild || !/^\d{5,25}$/.test(guild.id)) return null;
  const has = (feature: string): boolean => !!guild.features?.includes(feature);
  return {
    id: guild.id,
    code: guild.vanity_url_code || code,
    name: guild.name.slice(0, 100),
    description: (guild.description ?? '').slice(0, 400),
    icon: picture('icons', guild.id, guild.icon, 128),
    banner: picture('banners', guild.id, guild.banner, 512),
    splash: picture('splashes', guild.id, guild.splash, 512),
    members: numbers.approximate_member_count ?? 0,
    online: numbers.approximate_presence_count ?? 0,
    boosts: guild.premium_subscription_count ?? 0,
    verified: has('VERIFIED'),
    partnered: has('PARTNERED'),
    community: has('COMMUNITY'),
    onboarding: has('GUILD_ONBOARDING'),
    guide: has('GUILD_SERVER_GUIDE'),
    screening: has('MEMBER_VERIFICATION_GATE_ENABLED'),
    verification: guild.verification_level ?? 0,
    adult: guild.nsfw_level === 1 || guild.nsfw_level === 3,
    tag: profile?.tag?.slice(0, 8) || undefined,
    channel: channel?.name ? { name: channel.name.slice(0, 100), type: channel.type ?? 0 } : undefined
  };
}
