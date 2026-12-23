import { Fatal, options } from '../host/proc';
import { table } from './util';
import type { HubDone, HubService, RepoType } from '@/contracts/hub';
import type { Proc } from '../host/proc';

/* `hf repo …` and `hf repo-files …`: everything about a repository of the Hub but the files that go up and down. */

const TYPE = { 'repo-type:': 'type', 'type:': 'type', 'token:': 'token' } as const;

const usage = (what: string, missing: string): Fatal =>
  new Fatal(
    `Usage: hf ${what}\nTry 'hf ${what.split(' [')[0]} --help' for help.\n\nError: Missing argument '${missing}'.`,
    2,
    false
  );

function must(done: HubDone | undefined, url: string): void {
  if (done?.ok) return;
  const [, status, text] = /^(\d{3}) (.*)$/s.exec(done?.error ?? '') ?? [];
  throw new Fatal(
    status
      ? `${status} Client Error. for url: https://huggingface.co/api/${url}\n\n${text}`
      : (done?.error ?? 'Not possible here.'),
    1,
    false
  );
}

export interface Signed {
  hub: HubService;
  username: string;
}

/** Null: no such verb. */
export async function repoCommand(
  p: Proc,
  [action, ...args]: string[],
  signIn: (token?: string) => Promise<Signed>,
  kindOf: (type: string | true | undefined) => RepoType
): Promise<number | void | null> {
  const read = (known: Record<string, string>, list: string[]) => {
    const { opts, rest, all } = options(p, 'ym:', { ...TYPE, yes: 'y', ...known }, { args: list, status: 2 });
    return {
      opts,
      rest,
      all,
      type: kindOf(opts.type),
      sign: () => signIn(typeof opts.token === 'string' ? opts.token : undefined)
    };
  };
  const full = (id: string, username: string): string => (id.includes('/') ? id : `${username}/${id}`);
  switch (action) {
    case 'delete': {
      const { opts, rest, type, sign } = read({ 'missing-ok': 'ok' }, args);
      if (!rest[0]) throw usage('repo delete [OPTIONS] REPO_ID', 'REPO_ID');
      const { hub, username } = await sign();
      const repoId = full(rest[0], username);
      const done = hub.deleteRepo?.({ repoId, type });
      if (!(opts.ok && done && !done.ok && done.error.startsWith('404'))) must(done, 'repos/delete');
      return p.line(`Successfully deleted ${repoId} on the Hub.`);
    }
    case 'move': {
      const { rest, type, sign } = read({}, args);
      if (!rest[1]) throw usage('repo move [OPTIONS] FROM_ID TO_ID', rest[0] ? 'TO_ID' : 'FROM_ID');
      const { hub } = await sign();
      must(hub.moveRepo?.({ from: rest[0], to: rest[1], type }), 'repos/move');
      return p.line(`Successfully moved ${rest[0]} to ${rest[1]} on the Hub.`);
    }
    case 'settings': {
      const { opts, rest, type, sign } = read(
        { 'gated:': 'gated', private: 'private', 'no-private': 'open', public: 'open' },
        args
      );
      if (!rest[0]) throw usage('repo settings [OPTIONS] REPO_ID', 'REPO_ID');
      const { hub, username } = await sign();
      const repoId = full(rest[0], username);
      const gated = opts.gated;
      if (gated !== undefined && !/^(auto|manual|false)$/.test(String(gated)))
        throw new Fatal(
          `Error: Invalid value for '--gated': '${String(gated)}' is not one of 'auto', 'manual', 'false'.`,
          2,
          false
        );
      must(
        hub.updateRepo?.({
          repoId,
          type,
          ...((opts.private || opts.open) && { private: !!opts.private }),
          ...(gated !== undefined && { gated: gated === 'false' ? false : (gated as 'auto' | 'manual') })
        }),
        `${type}s/${repoId}/settings`
      );
      return p.line(`Successfully updated the settings of ${repoId} on the Hub.`);
    }
    case 'list': {
      const { opts, type, sign } = read({ 'author:': 'author' }, args);
      const { hub, username } = await sign();
      const owner = typeof opts.author === 'string' ? opts.author : username;
      const list = hub.repos({ owner, type });
      if (!list.length) return p.line('No results found.');
      return p.out(
        table(
          [
            ['ID', 'UPDATED', 'PRIVATE', 'DOWNLOADS', 'LIKES'],
            ...list.map((repo) => [
              repo.id,
              new Date(repo.updatedAt).toISOString().slice(0, 10),
              repo.private ? 'yes' : '',
              String(repo.downloads),
              String(repo.likes)
            ])
          ],
          [3, 4],
          2
        )
      );
    }
    case 'branch': {
      const [verb, ...more] = args;
      const { opts, rest, type, sign } = read({ 'revision:': 'revision', 'exist-ok': 'ok' }, more);
      const [id, name] = rest;
      if (!/^(create|delete)$/.test(verb ?? '')) return null;
      if (!name) throw usage(`repo branch ${verb} [OPTIONS] REPO_ID BRANCH`, id ? 'BRANCH' : 'REPO_ID');
      const { hub, username } = await sign();
      const repoId = full(id, username);
      const url = `${type}s/${repoId}/branch/${name}`;
      if (verb === 'delete') {
        must(await hub.deleteBranch?.({ repoId, type, name }), url);
        return p.line(`Successfully deleted ${name} branch on ${type} ${repoId}`);
      }
      const from = typeof opts.revision === 'string' ? opts.revision : undefined;
      const done = await hub.createBranch?.({ repoId, type, name, from });
      if (!(opts.ok && done && !done.ok && done.error.startsWith('409'))) must(done, url);
      return p.line(`Successfully created ${name} branch on ${type} ${repoId}`);
    }
    case 'tag': {
      const [verb, ...more] = args;
      const { opts, rest, type, sign } = read({ 'message:': 'm', 'revision:': 'revision' }, more);
      const [id, name] = rest;
      if (!/^(create|list|delete)$/.test(verb ?? '')) return null;
      if (!id || (verb !== 'list' && !name))
        throw usage(`repo tag ${verb} [OPTIONS] REPO_ID TAG`, id ? 'TAG' : 'REPO_ID');
      const { hub, username } = await sign();
      const repoId = full(id, username);
      if (verb === 'list') {
        const tags = hub.refs?.(repoId, type)?.tags ?? [];
        return p.line(
          tags.length
            ? `Tags for ${type} ${repoId}:\n${tags.map((tag) => tag.name).join('\n')}`
            : 'No tags found'
        );
      }
      p.line(`You are about to ${verb} tag ${name} on ${type} ${repoId}`);
      if (verb === 'delete') {
        if (!opts.y && p.tty && !/^(y(es)?|)$/i.test(((await p.ask('Proceed? [Y/n] ')) ?? 'n').trim()))
          return p.line('Abort');
        must(hub.deleteTag?.({ repoId, type, name }), `${type}s/${repoId}/tag/${name}`);
        return p.line(`Tag ${name} deleted on ${repoId}`);
      }
      must(
        hub.createTag?.({
          repoId,
          type,
          name,
          ...(typeof opts.revision === 'string' && { revision: opts.revision }),
          ...(typeof opts.m === 'string' && { message: opts.m })
        }),
        `${type}s/${repoId}/tag/main`
      );
      return p.line(`Tag ${name} created on ${repoId}`);
    }
  }
  return null;
}
