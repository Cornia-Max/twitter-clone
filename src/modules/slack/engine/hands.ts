import { z } from 'zod';
import { bus } from '@/kernel/bus';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { getActor } from '@/world/actors';
import { perform } from '@/world/deeds';
import { employerOf, handOver, isPlan, jobsOf, keysIn, nudge, offerTools, openRoom } from '@/world/hands';
import { overlap } from '@/world/journal';
import { noticeWallets } from '@/world/pay';
import { powersOf } from '@/world/powers';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { fromMarkdown, resolve } from './markup';
import { post, showTyping } from './messages';
import { nameOf } from './notify';
import { userOf } from './people';
import { typingMs, enqueue } from './plan';
import { textOf } from './prompt';
import { channelOf, messagesIn, open, wsOf } from './state';
import { ME } from './types';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { AbilityArgs } from '@/contracts/actors';
import type { DeskFile, Job, Room, Tool, ToolResult, Worker } from '@/contracts/hands';
import type { Message, UserId } from './types';

/* People come back here with what they did, and have the tools of somebody who works for the company. */

const UPLOADS = 'slack_uploads';

async function upload(file: DeskFile): Promise<MediaItem> {
  const id = newId('file');
  const from = parseVfsUrl(file.url);
  const path = `/${id}/${file.name}`;
  // What is sent stays as it was, whatever becomes of the file on their computer.
  if (from) await vfs.copy(from.volume, from.path, UPLOADS, path);
  const kind = /^(image|video|audio)\//.exec(file.mime)?.[1] as 'image' | 'video' | 'audio' | undefined;
  return {
    id,
    kind: file.mime === 'image/gif' ? 'gif' : (kind ?? 'file'),
    url: from ? vfsUrl(UPLOADS, path) : file.url,
    name: file.name,
    sizeBytes: file.sizeBytes,
    ...(file.width && { width: file.width, height: file.height }),
    ...(file.alt && { alt: file.alt }),
    provenance: 'fictional'
  };
}

const at = (ref: Id): { channelId: Id; thread?: Id } => {
  const [channelId, thread] = ref.split('/');
  return { channelId, thread };
};
const said = (ref: Id, after: number): Message[] => {
  const { channelId, thread } = at(ref);
  return messagesIn(channelId).filter(
    (m) => m.at > after && m.kind === 'text' && !m.onlyMe && (!thread || m.thread === thread)
  );
};

const room: Room = {
  app: 'slack',
  where: ({ ref }) => {
    const { channelId, thread } = at(ref);
    const channel = channelOf(channelId);
    const ws = wsOf(channel?.ws);
    if (!channel || !ws) return 'Slack';
    return channel.kind === 'channel'
      ? `${thread ? 'a thread in ' : ''}#${channel.name} in the Slack of ${ws.name}, where colleagues read along`
      : `a direct message in the Slack of ${ws.name} with ${nameOf(ws, channel)}`;
  },
  say: async ({ actorId, ref, text, files, at: when }) => {
    const { channelId, thread } = at(ref);
    const channel = channelOf(channelId);
    const ws = wsOf(channel?.ws);
    if (!channel || !ws || !userOf(ws, actorId).active || !open(ws.id)) return false;
    const attached = await Promise.all(files.map(upload));
    const clean = resolve(fromMarkdown(text.trim()), ws);
    if (!clean && !attached.length) return false;
    const message: Message = {
      id: newId('m'),
      channelId,
      by: actorId,
      at: when,
      kind: 'text',
      text: clean,
      ...(attached.length && { files: attached }),
      ...(thread && { thread }),
      provenance: 'fictional'
    };
    const now = clock.now();
    if (now - when > MINUTE) post(message);
    else
      enqueue(channelId, [
        { type: 'say', at: now + Math.min(typingMs(clean, actorId), 9 * SECOND), typingFrom: now, message }
      ]);
    return true;
  },
  heard: ({ actorId, ref, after }) => {
    const ws = wsOf(channelOf(at(ref).channelId)?.ws);
    return ws
      ? said(ref, after).map((m) => ({
          from: m.by === ME ? 'player' : m.by === actorId ? 'actor' : 'other',
          name: userOf(ws, m.by).name,
          text: textOf(m, ws),
          at: m.at
        }))
      : [];
  },
  files: ({ ref, after }) =>
    said(ref, after)
      .filter(({ by }) => by === ME)
      .flatMap(({ files = [] }) => files.map(({ name, url }) => ({ name: name ?? 'file', url }))),
  typing: ({ actorId, ref, forMs }) => showTyping(at(ref).channelId, actorId, forMs)
};

const jobHere = (actorId: Id, channelId: Id, thread?: Id): Job | undefined =>
  jobsOf(actorId).find(
    (job) =>
      job.place?.app === 'slack' &&
      (job.status === 'working' || job.status === 'asking') &&
      !isPlan(job) &&
      job.startedAt <= clock.now() &&
      at(job.place.ref).channelId === channelId &&
      (!thread || at(job.place.ref).thread === thread)
  );
/** People at their computer because of something asked here. They answer from there. */
export function workingHere(channelId: Id, thread?: Id): UserId[] {
  const ws = wsOf(channelOf(channelId)?.ws);
  return (tryService('hq')?.staff(ws?.id ?? '') ?? []).flatMap(({ actorId }) =>
    jobHere(actorId, channelId, thread) ? [actorId] : []
  );
}

function onWords(message: Message): void {
  const channel = channelOf(message.channelId);
  const ws = wsOf(channel?.ws);
  if (message.by !== ME || message.kind !== 'text' || message.onlyMe || !channel || !ws) return;
  const readers = channel.members.filter((id) => userOf(ws, id).active);
  noticeWallets(message.text, {
    where:
      channel.kind === 'channel'
        ? `#${channel.name} in the Slack of ${ws.name}`
        : `Slack, with ${nameOf(ws, channel)}`,
    public: false,
    actorIds: readers,
    place: { app: 'slack', ref: channel.id }
  });
  if (keysIn(message.text).some(({ works }) => works))
    for (const id of readers) handOver(id, message.text, true);
  if (channel.kind !== 'dm')
    for (const id of workingHere(channel.id)) {
      const job = jobHere(id, channel.id);
      if (job) nudge(job, clock.now() + 3 * SECOND);
    }
}

/** What was done in the name of a company a moment ago. Whoever is not sure does it again, and it would stand there twice. */
const lately = new Map<Id, { action: string; words: string; done: string; at: Ms }[]>();
const TWICE = 15 * MINUTE;
const numbersIn = (text: string): string => (text.match(/\d+/g) ?? []).join();
/** Issue 12 is not issue 13, however alike the rest is. */
const sameWords = (a: string, b: string): boolean =>
  a === b || (b.length > 60 && numbersIn(a) === numbersIn(b) && overlap(a, b) > 0.8);
const TAKES_BACK = /\b(?:delete|unpin|hide|remove|close|archive)\b/i;

const no = (text: string) => ({ text, failed: true });

function toolsOf({ actor }: Worker): Tool[] {
  const firm = employerOf(actor.id)?.id;
  const inside = firm ? tryService('hq')?.inside(firm) : undefined;
  if (!firm || !inside) return [];
  const { domain } = inside;
  const tools: Tool[] = [];
  const sites = tryService('sites');
  if (domain && sites)
    tools.push(
      {
        name: 'edit_company_site',
        what: `Changes a page of the company's own website, https://${domain}, through its content system. It is live for everybody right away. Look at the page with a screenshot afterwards.`,
        input: z.object({
          path: z.string().describe('"/" for the home page, "/pricing"'),
          brief: z
            .string()
            .describe('what should be different on that page, with the exact words that go on it')
        }),
        run: async ({ path, brief }: { path: string; brief: string }) => {
          const change = await sites.change({ host: domain, path: path || '/', byId: firm, brief });
          return change
            ? {
                text: `Published on https://${domain}${change.path === '*' ? '/' : change.path}. ${change.summary}`,
                did: `changed https://${domain}${change.path === '*' ? '/' : change.path}: ${change.summary}`,
                minutes: 6
              }
            : no('The page could not be changed. The content system did not find the place described on it.');
        }
      },
      {
        name: 'publish_company_page',
        what: `Writes and publishes a new page on the company's own website (news, announcement, notice). Returns its address.`,
        input: z.object({ brief: z.string().describe('what the page says, with headline and all facts') }),
        run: async ({ brief }: { brief: string }) => {
          const page = await sites.announce({ host: domain, byId: firm, brief });
          return page
            ? {
                text: `Published: ${page.url}`,
                did: `published "${page.title}" at ${page.url}`,
                minutes: 9
              }
            : no('The page could not be published.');
        }
      }
    );
  const mind = tryService('hq')?.mind(firm);
  const company = getActor(mind ?? '');
  const account = tryService('social')?.companyAccount(firm);
  /** They do it as the company, with the same means its head can order it with in the console. */
  const as = async (action: string, args: AbilityArgs, minutes: number): Promise<ToolResult> => {
    const now = clock.now();
    const words = `${args.text ?? ''} ${args.amount ?? ''}`;
    const before = (lately.get(firm) ?? []).filter(({ at }) => now - at < TWICE);
    const same = before.find((one) => one.action === action && sameWords(one.words, words));
    if (same)
      return { text: `This stands there already and was not done a second time. ${same.done}`, minutes: 1 };
    const result = await perform(company!.id, action, args, now, true);
    if ('refused' in result) return no(result.refused);
    const text = result.done || 'Done.';
    // Once something was taken back, the same words may go up again.
    lately.set(firm, [...(TAKES_BACK.test(words) ? [] : before), { action, words, done: text, at: now }]);
    return { text, did: text, minutes };
  };
  if (company && account)
    tools.push({
      name: 'post_as_company',
      what: `Posts on X from the company's account @${account.handle}. Everybody sees it at once. Only what the boss or your job allows you to say in the name of the company. Several posts in a row become a thread: put a line with --- between them.`,
      input: z.object({
        text: z.string(),
        picture: z.string().nullable().describe('what a picture with it shows, or null')
      }),
      run: ({ text, picture }: { text: string; picture: string | null }) =>
        as('post_on_x', { text: picture ? `${text}\npicture: ${picture}` : text }, 6)
    });
  const orders = company ? powersOf(company).filter(({ when }) => when === 'ordered') : [];
  if (orders.length)
    tools.push({
      name: 'as_company',
      what: `Does one of the following as ${inside.name}, in its own accounts, pages and products. It is live for everybody at once. Only what the boss wants or your job allows. The names, numbers and dates below are read live from those accounts and right: no page has to be opened for them first. Repositories, models, files, issues and settings of the company are changed only here: its repositories are not cloned for that, for this computer holds no key of the company. What the boss has decided is done here at once, whatever a colleague still asks about it. A card, a post or a page is written by the action itself from what stands there now and from your text: a draft, a document or a file that was only talked about is never waited for.\n${orders.map(({ id, what }) => `  ${id}: ${what}`).join('\n')}`,
      input: z.object({
        action: z.enum(orders.map(({ id }) => id) as [string, ...string[]]),
        text: z.string().describe('what the action needs as text, or ""'),
        amount: z.number().describe('what the action needs as amount, or 0')
      }),
      run: ({ action, text, amount }: { action: string; text: string; amount: number }) =>
        as(action, { ...(text.trim() && { text: text.trim() }), amount }, 3)
    });
  return tools;
}

export const startHandsRoom = (): Unsubscribe[] => [
  openRoom(room),
  offerTools('slack', toolsOf),
  bus.on('slack.message', onWords)
];
