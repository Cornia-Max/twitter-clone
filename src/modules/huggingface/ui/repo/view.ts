import { useMemo } from 'react';
import { clock } from '@/kernel/clock';
import { useHub } from '../../data/client';
import { apiOf, EXTRAS, time } from '../../data/api';
import { owns, useMe } from '../../engine/me';
import { canSee, likesOf, ownerAvatar } from '../../engine/repos';
import { lastMonth } from '../../engine/growth';
import { libraryOf, pipelineOf, readCard, tagsOf } from '../../engine/card';
import { hub, keyOf, pathOf, repos, useRepo } from '../../engine/state';
import { accessOf } from '../../engine/service';
import { changed, changeOf, differs } from '../../engine/changes';
import { realKey } from '../../engine/real';
import { stringify } from './yaml-out';
import type { Provenance } from '@/contracts/common';
import type { RepoType } from '@/contracts/hub';
import type { Overview, RepoExtras, RepoInfo } from '../../data/api';
import type { CardMeta, RepoKey, RepoRecord } from '../../engine/types';

/** One repo as its page needs it, whether it is real or of this world. */
export interface RepoView {
  key: RepoKey;
  type: RepoType;
  id: string;
  owner: string;
  name: string;
  path: string;
  provenance: Provenance;
  /** Branch, tag or commit that is shown. */
  rev: string;
  /** The player maintains it, and what is shown is a branch. */
  writable: boolean;
  /** Shown as it was at a commit of the past. */
  past?: { branch: string; sha: string; texts: Record<string, string> };
  record?: RepoRecord;
  info?: RepoInfo;
  extras?: RepoExtras;
  avatarUrl?: string;
  org: boolean;
  followers?: number;
  /** The player maintains it. */
  mine: boolean;
  private: boolean;
  gated: false | 'auto' | 'manual';
  access: ReturnType<typeof accessOf>;
  likes: number;
  downloads: number;
  createdAt: number;
  updatedAt: number;
  tags: string[];
  meta: CardMeta;
  task?: string;
  library?: string;
  params?: number;
  dtypes: Record<string, number>;
  chatTemplate?: string;
  discussionsOff?: boolean;
  /** A real one somebody changed here: its name on the real Hub. */
  original?: string;
}

export interface RepoState {
  repo: RepoView | null;
  loading: boolean;
  failed: boolean;
  /** Renamed: where it lives now. */
  movedTo?: string;
  reload: () => void;
}

export function useRepoView(type: RepoType, id: string): RepoState {
  const record = useRepo(type, id);
  const me = useMe();
  const state = hub.use();
  changed.use();
  const mirrored = !record;
  const main = useHub<RepoInfo>(mirrored ? `${apiOf(type, id)}` : null);
  const more = useHub<RepoExtras>(
    mirrored && type === 'model' && main.data ? `${apiOf(type, id)}${EXTRAS}` : null
  );
  const owner = id.includes('/') ? id.split('/')[0] : (main.data?.author ?? '');
  const org = useHub<Overview>(
    mirrored && main.data && owner ? `/api/organizations/${owner}/overview` : null
  );
  const user = useHub<Overview>(
    mirrored && main.data && owner && !org.data && !org.loading ? `/api/users/${owner}/overview` : null
  );
  const gone = Object.values(repos.get().byKey).some(
    (repo) => repo.deletedAt && repo.key === keyOf(type, id)
  );
  const info = main.data;
  // The YAML of a real card arrives parsed; our own reader wants the text.
  const mirroredMeta = useMemo(
    () => readCard(info ? `---\n${stringify(info.cardData ?? {})}---\n` : undefined),
    [info]
  );

  if (record) {
    if (!canSee(record)) return { repo: null, loading: false, failed: false, reload: main.reload };
    const now = clock.now();
    const gated = record.gated;
    return {
      loading: false,
      failed: false,
      reload: main.reload,
      movedTo: record.id.toLowerCase() === id.toLowerCase() ? undefined : pathOf(type, record.id),
      repo: {
        key: record.key,
        type,
        id: record.id,
        owner: record.owner,
        name: record.id.split('/')[1],
        path: pathOf(type, record.id),
        provenance: record.by,
        rev: 'main',
        writable: !!me && owns(record.owner, me),
        record,
        avatarUrl: ownerAvatar(record),
        org: !!state.orgs[record.owner.toLowerCase()] || record.by === 'simulated',
        mine: !!me && owns(record.owner, me),
        private: record.private,
        gated,
        access: accessOf(record.id, type, !!gated),
        likes: likesOf(record, now),
        downloads: lastMonth(record.growth, now),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        tags: tagsOf(type, record.meta, record.files, record.inspection),
        meta: record.meta,
        task: type === 'model' ? pipelineOf(record.meta, record.inspection) : undefined,
        library: type === 'model' ? libraryOf(record.meta, record.files, record.inspection) : undefined,
        params: record.inspection.params,
        dtypes: record.inspection.dtypes ?? {},
        chatTemplate: record.inspection.chatTemplate,
        discussionsOff: record.discussionsOff
      }
    };
  }
  if (!info || gone) return { repo: null, loading: main.loading, failed: main.failed, reload: main.reload };
  const change = changeOf(type, info.id);
  const key = realKey(type, info.id);
  const mine = !!me && owns(info.id.split('/')[0], me);
  const gated = info.gated || false;
  const face = org.data ?? user.data;
  return {
    loading: false,
    failed: false,
    reload: main.reload,
    movedTo:
      change?.name && change.name.toLowerCase() !== id.toLowerCase() ? pathOf(type, change.name) : undefined,
    repo: {
      key,
      type,
      id: info.id,
      owner,
      name: info.id.split('/').at(-1) ?? info.id,
      path: pathOf(type, info.id),
      provenance: 'mirrored',
      rev: 'main',
      writable: false,
      info,
      extras: more.data ?? undefined,
      avatarUrl: face?.avatarUrl,
      org: !user.data,
      followers: face?.numFollowers,
      mine,
      private: !!change?.private,
      gated,
      access: mine ? 'granted' : accessOf(info.id, type, !!gated),
      likes: (info.likes ?? 0) + (state.likes[key] ? 1 : 0),
      downloads: info.downloads ?? 0,
      createdAt: time(info.createdAt),
      updatedAt: time(info.lastModified),
      tags: info.tags ?? [],
      meta: mirroredMeta,
      task: info.pipeline_tag,
      library: info.library_name,
      params: info.safetensors?.total ?? info.gguf?.total,
      dtypes: info.safetensors?.parameters ?? {},
      chatTemplate: info.gguf?.chat_template ?? info.config?.tokenizer_config?.chat_template,
      discussionsOff: change?.discussionsOff,
      original: differs(change) ? change?.id : undefined
    }
  };
}
