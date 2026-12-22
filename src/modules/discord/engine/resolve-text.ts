import { channelsOf } from './servers';
import { nameIn, userOf } from './people';
import { othersIn } from './dms';
import { myId } from './state';
import type { Channel, Server, UserId } from './types';

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * What people type ('@mika', '#general', ':blob:') to what a message stores. Used for the player's composer and for
 * everything the model writes, so a mention is always a real one. Longest names win: '@ann-marie' is not '@ann'.
 */
export function resolveText(
  text: string,
  context: { server?: Server; channel?: Channel; mayPingEveryone?: boolean }
): string {
  const { server, channel, mayPingEveryone } = context;
  const people: UserId[] = server
    ? Object.keys(server.members)
    : channel
      ? [...othersIn(channel), myId()]
      : [];
  const names = new Map<string, string>();
  const add = (name: string | undefined, markup: string): void => {
    if (name && name.length > 1 && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), markup);
  };
  for (const id of people) {
    add(userOf(id).username, `<@${id}>`);
    add(nameIn(server, id), `<@${id}>`);
  }
  for (const role of server?.roles ?? []) if (role.id !== server?.id) add(role.name, `<@&${role.id}>`);

  // Code is left alone.
  return text
    .split(/(```[\s\S]*?```|`[^`]*`)/)
    .map((part, i) => {
      if (i % 2) return part;
      let out = part;
      const wanted = [...names.keys()].filter((name) => out.toLowerCase().includes(`@${name}`));
      for (const name of wanted.sort((a, b) => b.length - a.length))
        out = out.replace(
          new RegExp(`(?<![\\w<])@${escape(name)}(?![\\p{L}\\p{N}_])`, 'giu'),
          names.get(name) as string
        );
      if (server) {
        const channels = channelsOf(server.id).filter(({ kind }) => kind !== 'category');
        out = out.replace(/(?<![\w<&/])#([\p{L}\p{N}_-]+)/gu, (whole, name: string) => {
          const found = channels.find((c) => c.name.toLowerCase() === name.toLowerCase());
          return found ? `<#${found.id}>` : whole;
        });
        out = out.replace(/(?<![\w<]):(\w{2,32}):(?!\w*>)/g, (whole, name: string) => {
          const emoji = server.emojis.find((e) => e.name.toLowerCase() === name.toLowerCase());
          return emoji ? `<:${emoji.name}:${emoji.id}>` : whole;
        });
      }
      // A zero-width space keeps the words and takes away the ping.
      return mayPingEveryone ? out : out.replace(/@(everyone|here)\b/g, '@\u200b$1');
    })
    .join('');
}
