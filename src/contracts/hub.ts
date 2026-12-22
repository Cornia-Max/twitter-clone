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

export interface HubService {
  /** Signed-in Hub user, or null. */
  whoami(): { username: string; orgs: string[] } | null;
  /** Access tokens created in Settings > Access Tokens; what `huggingface-cli login` checks. */
  verifyToken(token: string): { username: string; role: 'read' | 'write' | 'fine-grained' } | null;
  repo(id: string, type: RepoType): Promise<HubRepo | null>;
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
  }): Promise<{ ok: true; commit: string } | { ok: false; error: string }>;
}
