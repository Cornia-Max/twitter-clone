import { z } from 'zod';
import { createSlice } from '@/kernel/slice';
import { getActor, rememberActor } from '@/world/actors';
import { asMarkdown, offerTools, openDoor, openRoom, parcel } from '@/world/hands';
import { getHub } from '../data/client';
import { apiOf } from '../data/api';
import { personOf, proposeChange } from './community';
import { accountNamed, colleagues, myOrgs } from './me';
import { receiveLike, settled } from './repos';
import { findRepo, hub, keyOf, threads } from './state';
import { addEvent, openThread, repoIdOf, setStatus } from './threads';
import { canWrite, findToken } from './tokens';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Key, Room, Tool, ToolResult } from '@/contracts/hands';
import type { RepoType } from '@/contracts/hub';
import type { RepoRecord } from './types';

/* What people can do on Hugging Face from their own computers: with a token whatever its owner may, and in their own name
   what everybody with an account can. */

/* ------------------------------------------------------- keys ------------------------------------------------------ */

/** Wider than the tokens of this world, because real ones pasted by mistake must be recognised too. */
const SHAPE = /\bhf_[A-Za-z0-9]{24,}\b/g;

function keysIn(text: string): Key[] {
  if (!text.includes('hf_')) return [];
  return [...new Set(text.match(SHAPE) ?? [])].map((secret) => {
    const shown = `hf_…${secret.slice(-4)}`;
    const token = findToken(secret);
    if (!token)
      return { secret, shown, works: false, unknown: true, what: 'a token Hugging Face does not know (401)' };
    const name = `${token.role} token "${token.name}" of ${token.owner}`;
    if (token.revoked)
      return {
        secret,
        shown,
        works: false,
        what: `${name}, ${token.revoked === 'leaked' ? 'invalidated by Hugging Face because it was found in public' : 'deleted by its owner'} (401)`
      };
    const account = accountNamed(token.owner);
    const orgs = account ? myOrgs(account).map(({ name: org }) => org) : [];
    return {
      secret,
      shown,
      works: true,
      what: `${name}${orgs.length ? `, who is also in the organisations ${orgs.join(', ')}` : ''}: ${canWrite(token) ? 'may read and change every repo there' : 'may read private repos there, not change anything'}`
    };
  });
}

const openTheDoor = (): Unsubscribe =>
  openDoor({
    service: 'huggingface',
    keysIn,
    // Nobody can tell from a token what it may do. They find out when they use it, like everybody.
    rights: (actor, keys) => [
      ...Object.values(hub.get().orgs)
        .filter(({ invites }) => invites?.some(({ actorId }) => actorId === actor.id))
        .map(
          ({ name }) =>
            `the player has invited them into the organisation ${name}. They answer that themselves with the button in the mail from Hugging Face, and are then signed in here with an account and a token of their own, which nobody else can give them`
        ),
      ...keys.map(({ shown, secret }) => {
        const own = colleagues.get().byName[findToken(secret)?.owner.toLowerCase() ?? ''];
        if (own?.actorId !== actor.id)
          return `${shown}, an access token for Hugging Face. Whose it is shows "hf auth whoami", whether it may write shows only when they try`;
        const orgs = Object.values(hub.get().orgs).flatMap(
          ({ name, members }) =>
            members?.flatMap((member) =>
              member.actorId === actor.id ? `${name} of the player, role ${member.role}` : []
            ) ?? []
        );
        return `${shown}, their own access token for Hugging Face, as ${own.username}${orgs.length ? `, a member of ${orgs.join(' and of ')}` : ''}`;
      })
    ],
    env: ([key]): Record<string, string> => (key ? { HF_TOKEN: key.secret } : {}),
    git: ([key]): Record<string, string> => (key ? { 'huggingface.co': key.secret } : {})
  });

/* -------------------------------------------------- in their own name ---------------------------------------------- */

/** One like per person and repo. */
const likers = createSlice('huggingface.likers', () => ({ byKey: {} as Record<string, string[]> }));

const Where = {
  repo: z.string().describe('owner/name'),
  type: z.enum(['model', 'dataset', 'space'])
};
interface Spot {
  repo: string;
  type: RepoType;
}
const refuse = (text: string): ToolResult => ({ text, failed: true });

/** The repo as everybody sees it. A real one has no record here, but it can be talked about all the same. */
async function publicRepo({
  repo: id,
  type
}: Spot): Promise<{ record?: RepoRecord; key: string; id: string } | null> {
  const record = findRepo(type, id);
  if (record) {
    if (record.private || record.disabled) return null;
    await settled(record.key);
    return { record: findRepo(type, id) ?? record, key: record.key, id: record.id };
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(id)) return null;
  const { data } = await getHub<{ id: string; private?: boolean }>(apiOf(type, id));
  return data && !data.private ? { key: keyOf(type, data.id), id: data.id } : null;
}
const nowhere = ({ repo, type }: Spot): ToolResult =>
  refuse(
    `404 Repository not found: there is no public ${type} ${repo}, or it is private and their own account does not see it.`
  );
/** Their account is there from the first thing they do with it. */
const accountOf = (actor: Actor): ReturnType<typeof personOf> =>
  personOf(getActor(actor.id) ?? rememberActor(actor));

const discuss: Tool<Spot & { title: string; text: string }> = {
  name: 'hf_open_discussion',
  what: 'Opens a public discussion in the Community tab of a repo on Hugging Face, with their own account.',
  input: z.object({ ...Where, title: z.string(), text: z.string().describe('Markdown') }),
  run: async ({ title, text, ...spot }, { actor }) => {
    const found = await publicRepo(spot);
    if (!found) return nowhere(spot);
    if (found.record?.discussionsOff) return refuse('403 Discussions are disabled for this repo.');
    const thread = openThread({ key: found.key, title, text, author: accountOf(actor) });
    return {
      text: `Opened https://huggingface.co/${spot.type === 'model' ? '' : `${spot.type}s/`}${found.id}/discussions/${thread.num}`,
      did: `opened the public discussion #${thread.num} "${thread.title}" on ${found.id} on Hugging Face`,
      minutes: 2 + text.length / 500
    };
  }
};

const pullRequest: Tool<Spot & { path_in_repo: string; local_file: string; title: string; text: string }> = {
  name: 'hf_open_pull_request',
  what: "Proposes a changed text file as a public pull request on somebody else's repo, with their own account and without any token. local_file: the finished file on their computer.",
  input: z.object({
    ...Where,
    path_in_repo: z.string(),
    local_file: z.string(),
    title: z.string().describe('like a commit message'),
    text: z.string().describe('what they say about it, may be empty')
  }),
  run: async ({ path_in_repo: path, local_file: local, title, text, ...spot }, { actor, desk }) => {
    const found = await publicRepo(spot);
    if (!found) return nowhere(spot);
    if (!found.record) return refuse(`${found.id} does not take pull requests from this account.`);
    if (found.record.discussionsOff) return refuse('403 Pull requests are disabled for this repo.');
    const at = /^[/~]/.test(local) ? local : `${desk.cwd}/${local}`;
    if (!(await desk.file(at))) return refuse(`${local}: No such file or directory`);
    const thread = await proposeChange(found.record, accountOf(actor), {
      title,
      text,
      path,
      content: await desk.readText(at)
    });
    if (!thread)
      return refuse(
        `No pull request was opened: ${path} is the same there already, or it is not a text file.`
      );
    const { num } = thread;
    return {
      text: `Opened pull request #${num}: https://huggingface.co/${spot.type === 'model' ? '' : `${spot.type}s/`}${found.id}/discussions/${num}`,
      did: `opened the public pull request #${num} "${title}" (${path}) on ${found.id} on Hugging Face`,
      minutes: 3
    };
  }
};

const comment: Tool<Spot & { number: number; text: string; close: boolean }> = {
  name: 'hf_comment',
  what: 'Reads (empty text) or answers in a discussion or pull request on Hugging Face, with their own account. close: also closes it, if it is their own.',
  input: z.object({ ...Where, number: z.number(), text: z.string(), close: z.boolean() }),
  run: async ({ number, text, close, ...spot }, { actor }) => {
    const found = await publicRepo(spot);
    if (!found) return nowhere(spot);
    const thread = Object.values(threads.get().byId).find((t) => t.key === found.key && t.num === number);
    if (!thread) return refuse(`404 ${found.id} has no discussion #${number}.`);
    const story = `#${thread.num} ${thread.title} (${thread.pull ? 'pull request' : 'discussion'}, ${thread.status})\n${thread.events
      .filter(({ kind, hidden }) => kind === 'comment' && !hidden)
      .map(({ author, text: said }) => `${author.name}: ${said}`)
      .join(
        '\n'
      )}${thread.patch ? `\nIt changes ${thread.patch.map(({ path }) => path).join(', ')}. To get it: hf download ${found.id}${spot.type === 'model' ? '' : ` --repo-type ${spot.type}`} --revision refs/pr/${number}` : ''}`;
    if (!text.trim() && !close) return { text: story, minutes: 1 };
    if (thread.locked) return refuse('403 This discussion is locked.');
    const author = accountOf(actor);
    if (text.trim()) addEvent(thread.id, { kind: 'comment', author, text: text.trim() });
    if (close && thread.author.actorId !== actor.id)
      return refuse(
        `${text.trim() ? 'The comment is there. ' : ''}Only the author or the owner can close it.`
      );
    if (close) setStatus(thread.id, 'closed', author);
    return {
      text: 'Done.',
      did: `${text.trim() ? 'commented on' : 'closed'} the public #${number} "${thread.title}" on ${found.id} on Hugging Face`,
      minutes: 1 + text.length / 500
    };
  }
};

const like: Tool<Spot> = {
  name: 'hf_like',
  what: 'Likes a repo on Hugging Face with their own account.',
  input: z.object(Where),
  run: async (spot, { actor }) => {
    const found = await publicRepo(spot);
    if (!found) return nowhere(spot);
    if (likers.get().byKey[found.key]?.includes(actor.id)) return refuse('They liked it before.');
    likers.set((s) => void (s.byKey[found.key] = [...(s.byKey[found.key] ?? []), actor.id]));
    if (found.record) receiveLike(found.key);
    return {
      text: `Liked ${found.id}.`,
      did: `liked the public ${spot.type} ${found.id} on Hugging Face`,
      minutes: 0.2
    };
  }
};

/* ------------------------------------------------- where they come back -------------------------------------------- */

/** The Community tab: what they found out or changed they say there, where everybody reads it. */
const room: Room = {
  app: 'hf',
  where: ({ actorId, ref }) => {
    const thread = threads.get().byId[ref];
    const actor = getActor(actorId);
    return thread
      ? `the public ${thread.pull ? 'pull request' : 'discussion'} #${thread.num} "${thread.title}" on ${repoIdOf(thread.key)} on Hugging Face, where everybody reads along, in Markdown; their name there is ${actor ? personOf(actor).name : 'their own'}. A comment, not a chat: one that says it all`
      : 'a discussion on Hugging Face';
  },
  refuses: ({ mime }) => (/^image\//.test(mime) ? null : 'only pictures can go into a comment'),
  say: async ({ actorId, ref, text, files, at }) => {
    const thread = threads.get().byId[ref];
    const actor = getActor(actorId);
    if (!thread || thread.locked || !actor) return false;
    const pictures = await Promise.all(files.map((file) => parcel(file, 'hf_uploads')));
    const said = [text.trim(), ...pictures.map(asMarkdown)].filter(Boolean).join('\n\n');
    if (!said) return false;
    addEvent(ref, { kind: 'comment', author: personOf(actor), text: said, at });
    return true;
  },
  heard: ({ actorId, ref, after }) =>
    (threads.get().byId[ref]?.events ?? [])
      .filter(({ kind, hidden, at }) => kind === 'comment' && !hidden && at > after)
      .map(({ author, text, at }) => ({
        from: author.provenance === 'player' ? 'player' : author.actorId === actorId ? 'actor' : 'other',
        name: author.name,
        text,
        at
      }))
};

export const startHubHands = (): Unsubscribe[] => [
  openTheDoor(),
  openRoom(room),
  // Whoever has nothing to do with models has no account there either.
  offerTools('huggingface', ({ actor, job, keys }) =>
    actor.traits.techSavvy >= 0.5 || /hugging|\bhf\b/i.test(job.goal) || keys('huggingface').length
      ? [discuss, pullRequest, comment, like]
      : []
  )
];
