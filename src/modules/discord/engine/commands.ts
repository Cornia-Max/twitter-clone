import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { getPlayer } from '@/world/player';
import { APPS } from './apps';
import { clyde, receive, send } from './messages';
import { permissionsIn } from './permissions';
import { userOf } from './people';
import { mayModerate, moderate, setNick } from './servers';
import { myId, serverOf } from './state';
import type { ModerationAction } from './servers';
import type { Channel, Embed, Server } from './types';
import type { Permission } from './permissions';
import type { Ms } from '@/contracts/common';

export interface Option {
  name: string;
  description: string;
  required?: boolean;
  type?: 'text' | 'user';
}
export interface Command {
  name: string;
  description: string;
  /** The app that offers it; built in without. */
  appId?: string;
  options: Option[];
  needs?: Permission;
  serverOnly?: boolean;
}

const member: Option = { name: 'user', description: 'The member', required: true, type: 'user' };
const reason: Option = { name: 'reason', description: 'The reason, if any' };

export const BUILT_IN: Command[] = [
  {
    name: 'gif',
    description: 'Search GIFs on the web',
    options: [{ name: 'query', description: 'Search query', required: true }]
  },
  {
    name: 'me',
    description: 'Displays text with emphasis.',
    options: [{ name: 'message', description: 'Your message', required: true }]
  },
  {
    name: 'nick',
    description: 'Change your nickname on this server.',
    options: [{ name: 'new_nick', description: 'New nickname' }],
    needs: 'change_nick',
    serverOnly: true
  },
  { name: 'poll', description: 'Create a poll.', options: [], needs: 'polls' },
  {
    name: 'shrug',
    description: 'Appends ¯\\_(ツ)_/¯ to your message.',
    options: [{ name: 'message', description: 'Your message' }]
  },
  {
    name: 'spoiler',
    description: 'Marks your message as a spoiler.',
    options: [{ name: 'message', description: 'Your message', required: true }]
  },
  {
    name: 'tableflip',
    description: 'Appends (╯°□°)╯︵ ┻━┻ to your message.',
    options: [{ name: 'message', description: 'Your message' }]
  },
  {
    name: 'unflip',
    description: 'Appends ┬─┬ノ( º _ ºノ) to your message.',
    options: [{ name: 'message', description: 'Your message' }]
  },
  {
    name: 'msg',
    description: 'Message a user.',
    options: [member, { name: 'message', description: 'Your message', required: true }]
  },
  {
    name: 'timeout',
    description: 'Time out a user',
    options: [member, { name: 'duration', description: '60s, 5m, 10m, 1h, 1d or 1w' }, reason],
    needs: 'timeout',
    serverOnly: true
  },
  {
    name: 'kick',
    description: 'Remove a user from the server.',
    options: [member, reason],
    needs: 'kick',
    serverOnly: true
  },
  {
    name: 'ban',
    description: 'Ban a user from the server.',
    options: [member, reason],
    needs: 'ban',
    serverOnly: true
  }
];

/** The commands that can be used here: Discord's own and those of the apps in this server. */
export function commandsFor(server: Server | undefined, channel: Channel): Command[] {
  const mine = server && permissionsIn(server, myId(), channel, clock.now());
  const apps = (server?.apps ?? []).flatMap((id) => {
    const app = APPS[id];
    return app
      ? app.commands.map(({ option, ...command }): Command => ({
          ...command,
          options: option ? [option] : [],
          appId: id
        }))
      : [];
  });
  return [
    ...(mine && !mine.has('use_apps') ? [] : apps),
    ...BUILT_IN.filter((c) => (!c.serverOnly || server) && (!c.needs || !mine || mine.has(c.needs)))
  ];
}

/** '10m' to milliseconds. */
export function duration(text: string | undefined): Ms | null {
  const match = /^(\d+)\s*([smhdw])/i.exec(text?.trim() || '10m');
  if (!match) return null;
  const unit = { s: 1000, m: MINUTE, h: HOUR, d: DAY, w: 7 * DAY }[match[2].toLowerCase()] ?? MINUTE;
  return Math.min(Number(match[1]) * unit, 28 * DAY);
}

const WEATHER: [number, string][] = [
  [0, 'Clear'],
  [2, 'Partly cloudy'],
  [3, 'Overcast'],
  [48, 'Fog'],
  [57, 'Drizzle'],
  [67, 'Rain'],
  [77, 'Snow'],
  [82, 'Showers'],
  [86, 'Snow showers'],
  [99, 'Thunderstorm']
];
const weatherText = (code: number): string => WEATHER.find(([upTo]) => code <= upTo)?.[1] ?? 'Unknown';

/** Apps answer with real data, or say that they could not get it. */
async function appAnswer(name: string, query: string): Promise<{ embeds?: Embed[]; text?: string }> {
  if (name === 'news') {
    const items = await mirror.news({ query: query || undefined, limit: 5 });
    if (!items.length) return { text: 'No news found, or the news service did not answer.' };
    return {
      embeds: [
        {
          title: query ? `News: ${query}` : 'Top stories',
          description: items
            .map((item) => `[${item.title.replace(/[[\]]/g, '')}](${item.url})\n-# ${item.source}`)
            .join('\n'),
          imageUrl: items[0].imageUrl,
          color: '#5865f2',
          provenance: 'mirrored'
        }
      ]
    };
  }
  if (name === 'wiki') {
    const page = await mirror.wikiSummary(query);
    if (!page) return { text: `Wikipedia has no article for "${query}", or did not answer.` };
    return {
      embeds: [
        {
          site: 'Wikipedia',
          title: page.title,
          url: page.url,
          description: page.extract.slice(0, 700),
          imageUrl: page.imageUrl,
          color: '#81828a',
          provenance: 'mirrored'
        }
      ]
    };
  }
  if (name === 'weather') {
    const [place] = query ? await mirror.searchPlace(query) : [];
    const home = getPlayer()?.home;
    const at = place ?? (!query && home ? home : undefined);
    const now = at && (await mirror.weather(at.lat, at.lon));
    if (!at || !now) return { text: query ? `No weather for "${query}".` : 'Name a place.' };
    const f = (c: number): string => `${Math.round(c)}°C (${Math.round(c * 1.8 + 32)}°F)`;
    return {
      embeds: [
        {
          title: `Weather in ${at.city || at.region}`,
          description: `**${f(now.tempC)}**, ${weatherText(now.code).toLowerCase()}`,
          fields: [
            { name: 'Feels like', value: f(now.feelsLikeC), inline: true },
            { name: 'Humidity', value: `${Math.round(now.humidity)}%`, inline: true },
            { name: 'Wind', value: `${Math.round(now.windKph)} km/h`, inline: true }
          ],
          color: '#4f7bd9',
          provenance: 'mirrored'
        }
      ]
    };
  }
  if (name === 'status') {
    const machines = (tryService('compute')?.machines() ?? []).filter(
      ({ status }) => status !== 'terminated'
    );
    const hits = machines.filter(
      (machine) => !query || machine.name.toLowerCase().includes(query.toLowerCase())
    );
    if (!hits.length)
      return {
        text: query ? `Nothing named "${query}" is being watched.` : 'No machines are being watched yet.'
      };
    return {
      embeds: [
        {
          title: 'Machines',
          fields: hits.slice(0, 12).map((machine) => ({
            name: machine.name,
            value: `${machine.status} (${machine.provider})`,
            inline: true
          })),
          color: hits.every(({ status }) => status === 'running') ? '#3d9e60' : '#ca9654',
          provenance: 'system'
        }
      ]
    };
  }
  return { text: 'This command is not available.' };
}

const FACES: Record<string, string> = {
  shrug: '¯\\_(ツ)_/¯',
  tableflip: '(╯°□°)╯︵ ┻━┻',
  unflip: '┬─┬ノ( º _ ºノ)'
};

/** Runs a slash command. `poll`, `gif` and `msg` are opened by the composer because they need its panels. */
export async function runCommand(
  command: Command,
  channel: Channel,
  values: Record<string, string>
): Promise<void> {
  const server = serverOf(channel.serverId);
  const { name } = command;
  if (command.appId) {
    const query = Object.values(values).join(' ').trim();
    const answer = await appAnswer(name, query).catch(
      () => ({ text: 'The application did not respond.' }) as { text: string; embeds?: Embed[] }
    );
    receive({
      channelId: channel.id,
      kind: 'app',
      authorId: command.appId,
      text: answer.text ?? '',
      embeds: answer.embeds,
      app: { id: command.appId, command: name, byId: myId() },
      provenance: 'system'
    });
    return;
  }
  if (name in FACES) send(channel.id, { text: [values.message, FACES[name]].filter(Boolean).join(' ') });
  else if (name === 'me') send(channel.id, { text: `_${values.message}_` });
  else if (name === 'spoiler') send(channel.id, { text: `||${values.message}||` });
  else if (name === 'nick' && server) {
    setNick(server.id, myId(), values.new_nick ?? '');
    clyde(
      channel.id,
      values.new_nick
        ? `Your nickname on this server has been changed to **${values.new_nick}**.`
        : 'Your nickname on this server has been reset.'
    );
  } else if (server && (name === 'timeout' || name === 'kick' || name === 'ban')) {
    const target = values.user;
    const forMs = duration(values.duration);
    if (!server.members[target]) return void clyde(channel.id, 'That user is not in this server.');
    if (!mayModerate(server, target, name))
      return void clyde(channel.id, "You don't have permission to do that to this member.");
    if (name === 'timeout' && !forMs)
      return void clyde(channel.id, 'That is not a duration. Use something like `10m` or `1d`.');
    moderate(server.id, target, name as ModerationAction, {
      reason: values.reason,
      forMs: forMs ?? undefined
    });
    const did = { timeout: 'has been timed out', kick: 'was kicked', ban: 'was banned' }[name];
    clyde(
      channel.id,
      `**${userOf(target).name}** ${did}.${values.reason ? ` Reason: ${values.reason}` : ''}`
    );
  }
}
