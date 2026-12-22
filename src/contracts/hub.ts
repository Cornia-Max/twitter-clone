import type { Id, Ms, Provenance } from './common';

export type RepoType = 'model' | 'dataset' | 'space';

export interface HubFile {
  path: string;
  size: number;
  lfs?: boolean;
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
}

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

/** A repo at another moment than now. */
export interface HubRevision {
  sha: string;
  title: string;
  author: string;
  at: Ms;
  files: HubFile[];
  /** Files whose words are not the ones of today, by path. */
  texts: Record<string, string>;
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

export interface HubService {
  gradio?: GradioCall;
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
  /** May this account download the files? Public repos: 'granted'. Gated ones go through the form on the page. */
  access(id: string, type: RepoType): 'granted' | 'pending' | 'rejected' | 'required';
  discussions(id: string, type: RepoType): HubDiscussion[];
  /** The repo after a commit (its number or how it begins) or with a pull request ('refs/pr/3'). Null: no such revision. */
  at?(id: string, type: RepoType, revision: string): Promise<HubRevision | null>;
  /** Secrets that were readable by everyone, newest first. */
  exposures(): HubExposure[];
  createRepo(input: {
    id: string;
    type: RepoType;
    private?: boolean;
    license?: string;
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
  }): Promise<{ ok: true; commit: string } | { ok: false; error: string }>;
  /**
   * The same Hub for whoever sends this token, whoever is signed in on the player's phone: what they see, may change, and
   * whose name stands on it. Null: a stranger, who sees what is public. `volume` is the disk it is done from.
   */
  as?(token: string | null, from?: { volume?: string }): HubService;
  /** What was committed there, newest first. Repos of this world only. */
  commits?(id: string, type: RepoType): HubCommit[];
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
  }): Promise<{ ok: true; commit: string } | { ok: false; error: string }>;
}
