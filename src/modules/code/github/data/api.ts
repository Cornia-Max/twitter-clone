/** The parts of GitHub's REST answers that are shown. */
export interface ApiUser {
  login: string;
  avatar_url: string;
  type?: 'User' | 'Organization' | 'Bot';
}
export interface ApiProfile extends ApiUser {
  name: string | null;
  bio: string | null;
  company: string | null;
  blog: string | null;
  location: string | null;
  twitter_username: string | null;
  followers: number;
  following: number;
  public_repos: number;
  created_at: string;
}
export interface ApiRepo {
  id: number;
  name: string;
  full_name: string;
  owner: ApiUser;
  description: string | null;
  homepage: string | null;
  fork: boolean;
  parent?: { full_name: string };
  stargazers_count: number;
  forks_count: number;
  subscribers_count?: number;
  open_issues_count: number;
  language: string | null;
  topics?: string[];
  license: { spdx_id: string | null; name: string } | null;
  default_branch: string;
  archived: boolean;
  /** Only of a company the player runs, when it was hidden in this world. */
  private?: boolean;
  has_issues?: boolean;
  created_at: string;
  pushed_at: string;
  updated_at: string;
}
export interface ApiCommit {
  sha: string;
  commit: {
    message: string;
    author: { name: string; email: string; date: string };
    committer: { name: string; date: string };
  };
  author: ApiUser | null;
  parents: { sha: string }[];
}
export interface ApiCommitDetail extends ApiCommit {
  stats?: { additions: number; deletions: number };
  files?: ApiFile[];
}
export interface ApiFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}
export interface ApiTree {
  sha: string;
  truncated: boolean;
  tree: { path: string; mode: string; type: 'blob' | 'tree' | 'commit'; size?: number; sha: string }[];
}
export interface ApiIssue {
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: string | null;
  user: ApiUser | null;
  labels: { name: string; color: string; description?: string | null }[];
  comments: number;
  created_at: string;
  closed_at: string | null;
  draft?: boolean;
  pull_request?: { merged_at: string | null };
}
export interface ApiComment {
  id: number;
  user: ApiUser | null;
  body: string;
  created_at: string;
}
export interface ApiRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  prerelease: boolean;
  published_at: string;
  author: ApiUser;
  assets: { name: string; size: number; download_count: number }[];
}
export interface ApiBranch {
  name: string;
  commit: { sha: string };
}
export interface ApiSearch<T> {
  total_count: number;
  items: T[];
}
