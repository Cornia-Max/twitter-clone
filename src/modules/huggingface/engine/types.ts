import type { Id, Ms, Provenance } from '@/contracts/common';
import type { Removal } from '@/world/published';
import type { RepoType } from '@/contracts/hub';
import type { Growth } from './growth';

/** 'model:owner/name'. Models, datasets and Spaces have separate namespaces, as on the real Hub. */
export type RepoKey = string;

export interface RepoFile {
  path: string;
  size: number;
  /** Stored through git-lfs/Xet on the real Hub: big or binary. */
  lfs?: boolean;
  /** Commit that touched it last. */
  sha: string;
  /** The volume holds only a stand-in, not the bytes. */
  nominal?: boolean;
}

/** What README.md says about the repo in its YAML header. */
export interface CardMeta {
  license?: string;
  licenseName?: string;
  licenseLink?: string;
  languages: string[];
  tags: string[];
  pipeline?: string;
  library?: string;
  baseModels: string[];
  relation?: Relation;
  datasets: string[];
  metrics: string[];
  arxiv: string[];
  prettyName?: string;
  sizeCategories: string[];
  taskCategories: string[];
  /** Numbers the author claims for themselves. Shown as such: nobody has checked them. */
  results: { task?: string; dataset: string; metric: string; value: string }[];
  /** Spaces. */
  title?: string;
  emoji?: string;
  colorFrom?: string;
  colorTo?: string;
  sdk?: string;
  appFile?: string;
  short?: string;
  pinned?: boolean;
  gatedPrompt?: string;
  gatedFields: string[];
}

export type Relation = 'finetune' | 'adapter' | 'quantized' | 'merge';

/** What the files themselves say, read from their headers. */
export interface Inspection {
  params?: number;
  /** Parameters per tensor type: { BF16: 8_190_735_360 }. */
  dtypes?: Record<string, number>;
  architecture?: string;
  modelType?: string;
  contextLength?: number;
  chatTemplate?: string;
  quantization?: string;
}

/** A line of work beside main, with files of its own. `refs/pr/3` holds what a pull request brings. */
export interface Branch {
  volume: string;
  files: RepoFile[];
  readme?: string;
  head: string;
  updatedAt: Ms;
}
export interface Tag {
  sha: string;
  at: Ms;
  message?: string;
}

export interface RepoRecord {
  key: RepoKey;
  id: string;
  type: RepoType;
  owner: string;
  by: Exclude<Provenance, 'mirrored' | 'system'>;
  /** Who made it, when that is somebody of this world. */
  actorId?: Id;
  private: boolean;
  gated: false | 'auto' | 'manual';
  createdAt: Ms;
  updatedAt: Ms;
  /** First time it was public. */
  publishedAt?: Ms;
  volume: string;
  files: RepoFile[];
  readme?: string;
  meta: CardMeta;
  inspection: Inspection;
  growth: Growth;
  head: string;
  artifactId?: Id;
  /** Nobody has ever said how large the real model is: its size was made up for this world. */
  sizeInvented?: true;
  /** Duplicated from another repository, and the commit that brought its files. */
  copyOf?: { id: string; sha: string };
  discussionsOff?: boolean;
  /** Taken down by Hugging Face. `cause` when a notice or a court asked for it, `noticeUrl` where that can be read. */
  disabled?: { reason: string; at: Ms; cause?: Removal['reason']; noticeUrl?: string };
  deletedAt?: Ms;
  /** How somebody who knows the field saw it, 0..1. Missing until anyone has. */
  verdict?: { card: number; interest: number; at: Ms; sha: string };
  hardware?: string;
  announced?: boolean;
  /** First time it stood on the trending page. */
  trendedAt?: Ms;
  /** All but main. */
  branches?: Record<string, Branch>;
  tags?: Record<string, Tag>;
  /** Only while a branch is looked at in the place of main: the disk of the repo itself. */
  base?: string;
}

export interface CommitChange {
  path: string;
  kind: 'added' | 'modified' | 'deleted' | 'renamed';
  from?: string;
  /** Address of the text before and after, when it is text worth keeping. */
  before?: string;
  after?: string;
  sizeBefore: number;
  sizeAfter: number;
}

export interface Commit {
  sha: string;
  at: Ms;
  title: string;
  body?: string;
  author: Person;
  changes: CommitChange[];
  /** Came in through a pull request. */
  pr?: number;
}

export interface Person {
  name: string;
  avatarUrl?: string;
  actorId?: Id;
  provenance: Provenance;
}

export interface ThreadEvent {
  id: Id;
  at: Ms;
  author: Person;
  kind: 'comment' | 'status' | 'title' | 'pin' | 'commit' | 'lock';
  text: string;
  hidden?: boolean;
  editedAt?: Ms;
  reactions?: Record<string, string[]>;
}

export interface Thread {
  id: Id;
  key: RepoKey;
  num: number;
  title: string;
  author: Person;
  pull: boolean;
  /** Began on the real Hub, before somebody of the house took it in hand here. */
  real?: boolean;
  status: 'open' | 'closed' | 'merged';
  pinned?: boolean;
  locked?: boolean;
  createdAt: Ms;
  events: ThreadEvent[];
  /** The change a pull request proposes. */
  patch?: { path: string; before: string; after: string }[];
  /** What it brings that is no text: weights, pictures. */
  files?: { path: string; size: number }[];
}

export interface AccessToken {
  id: Id;
  name: string;
  role: 'read' | 'write' | 'fine-grained';
  /** Only the salted hash is kept, so it really is shown once. */
  hash: string;
  tail: string;
  owner: string;
  createdAt: Ms;
  lastUsedAt?: Ms;
  revoked?: 'player' | 'leaked';
  scopes?: string[];
}

export interface HubOrg {
  name: string;
  fullName: string;
  kind: string;
  website?: string;
  interests?: string;
  avatarUrl?: string;
  ownerId: Id;
  companyId?: Id;
  createdAt: Ms;
  /** Hugging Face checked that it belongs to the company behind this website. */
  verified?: { at: Ms; domain: string };
  /** Everybody but the player, who owns it. */
  members?: OrgMember[];
  invites?: OrgMember[];
}
export type OrgRole = 'read' | 'write' | 'admin';
export interface OrgMember {
  actorId: Id;
  /** Their username on the Hub. */
  name: string;
  avatarUrl?: string;
  role: OrgRole;
  at: Ms;
}
