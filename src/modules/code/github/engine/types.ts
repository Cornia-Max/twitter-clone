import type { Id, Ms, Provenance } from '@/contracts/common';
import type { Removal } from '@/world/published';
import type { Growth } from './growth';

/** 'owner/name' in lower case. */
export type RepoKey = string;

export interface Person {
  login: string;
  /** Their display name, where the page shows one. */
  name?: string;
  avatarUrl?: string;
  /** Known people of this world, so their answers stay theirs. */
  actorId?: Id;
  provenance: Provenance;
}

export interface Release {
  id: Id;
  tag: string;
  title: string;
  notes: string;
  prerelease: boolean;
  draft: boolean;
  /** The branch the tag was made from. */
  target: string;
  at: Ms;
  /** Binaries attached by the player, kept in the repo's volume under /.git/releases/<id>/. */
  assets: { name: string; size: number }[];
  /** Who tapped what, by login. */
  reactions?: Record<string, string[]>;
}

export interface Label {
  name: string;
  /** Hex without '#'. */
  color: string;
  description: string;
}

export interface Verdict {
  /** 0..1: how well it is made and explained. */
  craft: number;
  /** 0..1: how much people who know the field would care. */
  interest: number;
  why: string;
  at: Ms;
}

/** What somebody may do in a repository of the player. */
export type RepoRole = 'read' | 'write' | 'admin';
export interface Collaborator {
  actorId: Id;
  login: string;
  name: string;
  avatarUrl?: string;
  role: RepoRole;
  /** Invited then, or here since then. */
  at: Ms;
}

export interface RepoRecord {
  key: RepoKey;
  owner: string;
  name: string;
  volume: string;
  /** Who it belongs to: the player's account, or somebody in this world who forked it. */
  accountId?: Id;
  description: string;
  homepage: string;
  topics: string[];
  private: boolean;
  archived: boolean;
  hasIssues: boolean;
  defaultBranch: string;
  /** Commit by which each branch was last seen, for "had recent pushes". */
  pushes: Record<string, Ms>;
  createdAt: Ms;
  pushedAt: Ms;
  /** What it was forked from. */
  parent?: string;
  growth: Growth;
  /** People with a face among those who starred it. The number itself comes from `growth`. */
  stargazers: { person: Person; at: Ms }[];
  forkedBy: { person: Person; at: Ms }[];
  labels: Label[];
  releases: Release[];
  nextNumber: number;
  verdict?: Verdict;
  announced?: boolean;
  /** Stars at the last milestone that was told. */
  milestone?: number;
  merges: { merge: boolean; squash: boolean; rebase: boolean; deleteBranch: boolean };
  /** Who works on it with their own account, and who was asked to. */
  collaborators?: Collaborator[];
  invites?: Collaborator[];
  /** Taken offline by GitHub. */
  removal?: Removal;
  publicSince?: Ms;
}

export type ThreadState = 'open' | 'closed' | 'merged';
export type CloseReason = 'completed' | 'not_planned' | 'duplicate';

export interface ThreadEvent {
  id: Id;
  kind:
    | 'comment'
    | 'closed'
    | 'reopened'
    | 'merged'
    | 'labeled'
    | 'unlabeled'
    | 'renamed'
    | 'pushed'
    | 'approved'
    | 'changes_requested'
    | 'reviewed'
    | 'assigned'
    | 'unassigned'
    | 'locked'
    | 'unlocked'
    | 'branch_deleted'
    | 'branch_restored';
  author: Person;
  at: Ms;
  /** Markdown of a comment, a label's name, the old and new title, a branch. */
  text?: string;
  to?: string;
  sha?: string;
  reason?: CloseReason;
  editedAt?: Ms;
  /** Emoji to the logins that chose it. */
  reactions?: Record<string, string[]>;
  /** A review comment on one line of the diff. */
  line?: { path: string; side: 'before' | 'after'; number: number };
}

export interface PullInfo {
  base: string;
  /** Branch name; with `fork` it lives in somebody else's copy. */
  head: string;
  fork?: string;
  /** Tip of the proposed change. Its objects are in this repository, under refs/pull/<num>/head. */
  sha: string;
  draft?: boolean;
  mergedSha?: string;
  /** Where the base branch stood when it was merged, so the page still shows what was changed. */
  baseSha?: string;
}

export interface Thread {
  /** `${RepoKey}#${num}` */
  id: string;
  repo: RepoKey;
  num: number;
  kind: 'issue' | 'pull';
  title: string;
  author: Person;
  at: Ms;
  updatedAt: Ms;
  state: ThreadState;
  reason?: CloseReason;
  closedAt?: Ms;
  labels: string[];
  assigned: boolean;
  locked?: boolean;
  pinned?: boolean;
  /** The first one is the description. */
  events: ThreadEvent[];
  pull?: PullInfo;
  /** Began on the real GitHub, where it is open or closed; it goes on here. */
  real?: 'open' | 'closed';
  /** Colours of labels whose repository is only mirrored. */
  colors?: Record<string, string>;
}

export type TokenScope = 'repo' | 'workflow' | 'gist' | 'read:org' | 'delete_repo';
export interface AccessToken {
  id: Id;
  owner: string;
  note: string;
  scopes: TokenScope[];
  hash: string;
  createdAt: Ms;
  expiresAt?: Ms;
  lastUsedAt?: Ms;
  /** Found in public code: GitHub revokes its own tokens at once. */
  revoked?: 'leaked';
}

export interface InboxItem {
  id: Id;
  at: Ms;
  title: string;
  repo: string;
  num?: number;
  path: string;
  kind: 'issue' | 'pull' | 'star' | 'fork' | 'release' | 'alert';
  reason: string;
  unread: boolean;
  done?: boolean;
}

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };
