import type { Id, Ms, Provenance } from './common';

export type RepoType = 'model' | 'dataset' | 'space';

export interface HubFile {
  path: string;
  size: number;
  lfs?: boolean;
  /** An old version of which only the size is known. */
  lost?: boolean;
}

export interface HubRepo {
  /** 'owner/name' */
  id: string;
  type: RepoType;
  owner: string;
  ownerAvatarUrl?: string;
  /** 'mirrored' for the real Hub, 'player' for repos created in this world, 'simulated'/'fictional' for rivals. */
  provenance: Provenance;
  private: boolean;
  gated: boolean;
  likes: number;
  downloads: number;
  trendingScore: number;
  tags: string[];
  pipeline?: string;
  library?: string;
  license?: string;
  createdAt: Ms;
  updatedAt: Ms;
  readme?: string;
  files: HubFile[];
  params?: number;
  /** Player repos: files live in this vfs volume. */
  volume?: string;
  artifactId?: Id;
  likedByPlayer?: boolean;
  /** The newest commit on main. Repos of this world only. */
  head?: string;
}

export interface HubRefs {
  /** main first. */
  branches: { name: string; sha: string; at: Ms }[];
  tags: { name: string; sha: string; at: Ms; message?: string }[];
  /** Open pull requests: 'refs/pr/3'. */
  pulls: { name: string; sha: string; at: Ms }[];
}
export type HubDone = { ok: true } | { ok: false; error: string };
export type HubCommitted = { ok: true; commit: string; pull?: string } | { ok: false; error: string };

/** One comment of a thread in a Community tab, oldest first. */
export interface HubComment {
  author: string;
  provenance: Provenance;
  text: string;
  at: Ms;
}

/** A discussion or pull request that exists in this world (the real ones are only shown, never listed here). */
export interface HubDiscussion {
  repoId: string;
  type: RepoType;
  num: number;
  title: string;
  author: string;
  provenance: Provenance;
  isPullRequest: boolean;
  status: 'open' | 'closed' | 'merged';
  createdAt: Ms;
  comments: HubComment[];
  /** Deep link inside huggingface.co. */
  path: string;
}

/** A secret the player committed to a public repository. */
export interface HubExposure {
  repoId: string;
  type: RepoType;
  file: string;
  /** 'Hugging Face', 'OpenAI', 'AWS'... */
  issuer: string;
  /** Exactly what was in the file. */
  secret: string;
  at: Ms;
}

/**
 * A Gradio app in a Space talks to its page: `launch` shows it, `next` waits for what a visitor does there, `emit` and
 * `done` answer. Null when no Space runs from this volume.
 */
export type GradioCall = (
  name: 'launch' | 'next' | 'emit' | 'done' | 'toast',
  payload: unknown,
  from: { volume: string; onEnd: (kind: 'interrupt' | 'exit', cleanup: () => void) => () => void }
) => unknown;

/**
 * The program that serves a model in a container talks to whoever asks it: `next` waits for a question, `emit` and `done`
 * answer, `ready` and `failed` say how loading went. Null when no such container runs from this volume.
 */
export type ServeCall = (
  name: 'ready' | 'failed' | 'next' | 'emit' | 'done',
  payload: unknown,
  from: Parameters<GradioCall>[2]
) => unknown;

/** A repo at another moment than now. */
export interface HubRevision {
  sha: string;
  title: string;
  author: string;
  at: Ms;
  files: HubFile[];
  /** Files whose words are not the ones of today, by path. */
  texts: Record<string, string>;
  /** Where the bytes of the other files are: a branch has a disk of its own. */
  volume?: string;
}

export interface HubCommit {
  sha: string;
  title: string;
  body?: string;
  author: string;
  at: Ms;
  changes?: {
    path: string;
    kind: 'added' | 'modified' | 'deleted' | 'renamed';
    /** Where a renamed file was before. */
    from?: string;
    sizeBefore: number;
    /** The text as it was before, when it was text. */
    before?: () => Promise<string>;
  }[];
}

/** A repository of the real Hub that somebody changed in this world. */
export interface HubChange {
  /** Deleted, or private and none of this visitor's business. */
  gone?: boolean;
  /** Its name on the real Hub, where the files that are the same are. */
  original: string;
  /** The files of its own are here. */
  volume: string;
  /** Paths that are different here. */
  own: string[];
  /** The number of its newest commit in this world. */
  sha?: string;
  /** Closed on the real Hub as well. */
  closed: boolean;
}

export type SpaceSdk = 'gradio' | 'docker' | 'static';

export interface HubService {
  /** What became of a repository of the real Hub here. Null: it is as it really is. */
  changed?(id: string, type: RepoType): HubChange | null;
  /** The real Hub's answer to a question to its API ('/api/models/Qwen/Qwen3-8B') with everything that was changed here. */
  ask?(path: string): Promise<{ status: number; data: unknown }>;
  gradio?: GradioCall;
  serve?: ServeCall;
  /** Who answers for a model over Inference Providers, as the Hub's API lists it. Null: this visitor cannot see it. */
  providers?(id: string, username: string | null): Promise<object[] | null>;
  /** Signed-in Hub user, or null. */
  whoami(): { username: string; orgs: string[] } | null;
  /** Access tokens created in Settings > Access Tokens; what `huggingface-cli login` checks. */
  verifyToken(
    token: string
  ): { username: string; role: 'read' | 'write' | 'fine-grained'; name?: string } | null;
  /** Repos of this world first, then the real Hub. Null when there is none, or when a private one is not the player's. */
  repo(id: string, type: RepoType): Promise<HubRepo | null>;
  /** Every repo that exists only in this world, newest first. `mine` limits it to the player's and their orgs'. */
  repos(filter?: { owner?: string; type?: RepoType; mine?: boolean }): HubRepo[];
  /**
   * May this account download the files of a gated repo? 'required': it never asked, the form is on the page. Of a real
   * repo only the requests are known here, not whether it is gated: ask when `HubRepo.gated` says so.
   */
  access(id: string, type: RepoType): 'granted' | 'pending' | 'rejected' | 'required';
  discussions(id: string, type: RepoType): HubDiscussion[];
  /** The repo at a branch, a tag, a commit (its number or how it begins) or a pull request ('refs/pr/3'). Null: none such. */
  at?(id: string, type: RepoType, revision: string): Promise<HubRevision | null>;
  /** Secrets that were readable by everyone, newest first. */
  exposures(): HubExposure[];
  createRepo(input: {
    id: string;
    type: RepoType;
    private?: boolean;
    license?: string;
    /** What a Space runs on. Left out: Gradio. */
    sdk?: SpaceSdk;
  }): { ok: true; repo: HubRepo } | { ok: false; error: string };
  /** Copies files from another volume into the repo (what push_to_hub / upload_folder do). */
  uploadFolder(input: {
    repoId: string;
    type: RepoType;
    volume: string;
    dir: string;
    message: string;
    artifactId?: Id;
    /** Real sizes of files whose bytes are not kept ('model.safetensors': 4_976_698_672), by path below `dir`. */
    sizes?: Record<string, number>;
    /** Left out: main. It has to exist. */
    branch?: string;
    /** Propose it in place of committing it. This works for repos of others too. */
    createPr?: boolean;
    body?: string;
    /** Files and folders of the repo that go away with the same commit. */
    remove?: string[];
  }): Promise<HubCommitted>;
  /** What an upload would be refused with, before a single byte is sent. Null: it may begin. */
  mayUpload?(input: { repoId: string; type: RepoType; createPr?: boolean }): string | null;
  /**
   * The same Hub for whoever sends this token, whoever is signed in on the player's phone: what they see, may change, and
   * whose name stands on it. Null: a stranger, who sees what is public. `volume` is the disk it is done from.
   */
  as?(token: string | null, from?: { volume?: string }): HubService;
  /** What was committed there, newest first. Repos of this world only. */
  commits?(id: string, type: RepoType, revision?: string): HubCommit[];
  /** Null: not a repo of this world, or not one this account may see. */
  refs?(id: string, type: RepoType): HubRefs | null;
  createBranch?(input: { repoId: string; type: RepoType; name: string; from?: string }): Promise<HubDone>;
  deleteBranch?(input: { repoId: string; type: RepoType; name: string }): Promise<HubDone>;
  createTag?(input: {
    repoId: string;
    type: RepoType;
    name: string;
    revision?: string;
    message?: string;
  }): HubDone;
  deleteTag?(input: { repoId: string; type: RepoType; name: string }): HubDone;
  updateRepo?(input: {
    repoId: string;
    type: RepoType;
    private?: boolean;
    gated?: 'auto' | 'manual' | false;
  }): HubDone;
  moveRepo?(input: { from: string; to: string; type: RepoType }): HubDone;
  deleteRepo?(input: { repoId: string; type: RepoType }): HubDone;
  /** Threads of a Community tab, for whoever this service speaks for. Whoever it concerns may answer. */
  openDiscussion?(input: {
    repoId: string;
    type: RepoType;
    title: string;
    text: string;
  }): Promise<{ ok: true; num: number } | { ok: false; error: string }>;
  comment?(input: { repoId: string; type: RepoType; num: number; text: string }): Promise<HubDone>;
  settle?(input: {
    repoId: string;
    type: RepoType;
    num: number;
    to: 'open' | 'closed' | 'merged';
    text?: string;
  }): Promise<HubDone>;
  /** One commit with files added, changed and removed: what a `git push` leaves. */
  commit?(input: {
    repoId: string;
    type: RepoType;
    title: string;
    body?: string;
    add: { path: string; content: Uint8Array }[];
    remove: string[];
    /** git worked it out already. */
    sha?: string;
    branch?: string;
    createPr?: boolean;
  }): Promise<HubCommitted>;
}

/* -------------------------------------------------- Weights & Biases ------------------------------------------------ */

/** A run that a script really made, as it reported it with the wandb library. */
export interface TrackedRun {
  id: Id;
  /** The name in the address: whose workspace it is in. */
  entity: string;
  project: string;
  name: string;
  group?: string;
  config: Record<string, string | number | boolean | null>;
  state: 'running' | 'finished' | 'failed' | 'crashed';
  startedAt: Ms;
  finishedAt?: Ms;
  /** Only numbers. What was not computed is not in it. Long runs keep every n-th row. */
  history: { step: number; at: Ms; values: Record<string, number> }[];
  summary: Record<string, string | number>;
  machineId?: Id;
  /** What `wandb-metadata.json` says about the machine and the program. */
  about?: Record<string, unknown>;
}

/** wandb.ai: takes the runs of scripts that log in with a key made on its settings page. */
export interface WandbService {
  /** Whose key this is. Null: no key of this world. */
  viewer(key: string): { username: string; name: string } | null;
  /** `wandb sync`: a run that was recorded without a connection. `dir` is its folder on the volume. */
  sync(key: string, from: { volume: string; dir: string; machineId?: Id }): Promise<TrackedRun>;
  /** Everything in one workspace, oldest first. Without a name: of whoever is signed in on the player's phone. */
  runs(entity?: string): TrackedRun[];
}

declare module '@/kernel/services' {
  interface Services {
    wandb: WandbService;
  }
}
