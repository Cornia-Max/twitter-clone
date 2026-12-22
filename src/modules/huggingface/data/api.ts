import type { RepoType } from '@/contracts/hub';

/** Shapes of the real Hub's JSON, as far as we read them. All of it is optional in practice. */
export interface AuthorData {
  avatarUrl?: string;
  fullname?: string;
  name?: string;
  user?: string;
  type?: 'org' | 'user';
  isPro?: boolean;
  isHf?: boolean;
  plan?: string;
  followerCount?: number;
}

export interface ListedModel {
  id: string;
  author?: string;
  authorData?: AuthorData;
  downloads?: number;
  likes?: number;
  gated?: false | string;
  private?: boolean;
  lastModified?: string;
  pipeline_tag?: string;
  numParameters?: number;
  availableInferenceProviders?: unknown[];
  repoType?: string;
}
export interface ListedDataset {
  id: string;
  author?: string;
  authorData?: AuthorData;
  downloads?: number;
  likes?: number;
  gated?: false | string;
  private?: boolean;
  lastModified?: string;
  datasetsServerInfo?: {
    viewer?: string;
    numRows?: number;
    libraries?: string[];
    formats?: string[];
    modalities?: string[];
  };
  isBenchmark?: boolean;
  isTraces?: boolean;
}
export interface ListedSpace {
  id: string;
  author?: string;
  authorData?: AuthorData;
  title?: string;
  emoji?: string;
  colorFrom?: string;
  colorTo?: string;
  likes?: number;
  sdk?: string;
  pinned?: boolean;
  private?: boolean;
  lastModified?: string;
  shortDescription?: string;
  ai_short_description?: string;
  ai_category?: string;
  featured?: boolean;
  tags?: string[];
  trendingScore?: number;
  runtime?: { stage?: string; hardware?: { current?: string | null; requested?: string | null } };
}
export interface ModelsPage {
  models: ListedModel[];
  numTotalItems?: number;
  numItemsPerPage?: number;
}
export interface DatasetsPage {
  datasets: ListedDataset[];
  numTotalItems?: number;
  numItemsPerPage?: number;
}
export interface SpacesPage {
  spaces: ListedSpace[];
  numTotalItems?: number;
  numItemsPerPage?: number;
}

export interface Safetensors {
  parameters?: Record<string, number>;
  total?: number;
}
export interface RepoInfo {
  id: string;
  author?: string;
  sha?: string;
  lastModified?: string;
  createdAt?: string;
  private?: boolean;
  gated?: false | 'auto' | 'manual';
  disabled?: boolean;
  downloads?: number;
  downloadsAllTime?: number;
  likes?: number;
  library_name?: string;
  pipeline_tag?: string;
  tags?: string[];
  config?: { architectures?: string[]; model_type?: string; tokenizer_config?: { chat_template?: string } };
  cardData?: Record<string, unknown>;
  siblings?: { rfilename: string; size?: number }[];
  safetensors?: Safetensors;
  gguf?: { total?: number; architecture?: string; context_length?: number; chat_template?: string };
  spaces?: string[];
  usedStorage?: number;
  trendingScore?: number;
  sdk?: string;
  runtime?: ListedSpace['runtime'];
  citation?: string;
  description?: string;
}
export interface RepoExtras {
  baseModels?: { relation?: string; models?: { id: string }[] };
  childrenModelCount?: Record<string, number>;
  downloadsAllTime?: number;
  evalResults?: {
    verified?: boolean;
    data?: {
      dataset?: { id?: string; task_id?: string };
      value?: number;
      date?: string;
      source?: { url?: string; name?: string };
    };
    pullRequest?: number;
  }[];
  inferenceProviderMapping?: { provider: string; status?: string; providerId?: string; task?: string }[];
}
export interface TreeEntry {
  type: 'file' | 'directory';
  path: string;
  size: number;
  oid?: string;
  lfs?: { oid?: string; size?: number };
  xetHash?: string;
  lastCommit?: { id: string; title: string; date: string };
}
export interface ApiCommit {
  id: string;
  title: string;
  message?: string;
  date: string;
  authors?: { user?: string; avatar?: string }[];
}
export interface ApiDiscussion {
  num: number;
  title: string;
  status: 'open' | 'closed' | 'merged' | 'draft';
  isPullRequest: boolean;
  createdAt: string;
  numComments?: number;
  numReactionUsers?: number;
  pinned?: boolean;
  author?: { name?: string; avatarUrl?: string; fullname?: string; type?: string; isPro?: boolean };
  repoOwner?: { name?: string; isParticipating?: boolean };
}
export interface ApiDiscussionPage {
  discussions: ApiDiscussion[];
  count?: number;
  numClosedDiscussions?: number;
  start?: number;
}
export interface ApiThread extends ApiDiscussion {
  locked?: boolean;
  filesWithConflicts?: string[] | boolean;
  events?: {
    id: string;
    type: string;
    createdAt: string;
    author?: {
      name?: string;
      avatarUrl?: string;
      fullname?: string;
      isOwner?: boolean;
      isOrgMember?: boolean;
    };
    data?: {
      latest?: { raw?: string; html?: string; updatedAt?: string };
      edited?: boolean;
      hidden?: boolean;
      from?: string;
      to?: string;
      status?: string;
      subject?: string;
      oid?: string;
      reactions?: { reaction: string; users: string[]; count: number }[];
      reason?: string;
    };
  }[];
}
export interface Overview {
  name?: string;
  user?: string;
  fullname?: string;
  type?: string;
  avatarUrl?: string;
  details?: string;
  isVerified?: boolean;
  isPro?: boolean;
  isFollowing?: boolean;
  numModels?: number;
  numDatasets?: number;
  numSpaces?: number;
  numPapers?: number;
  numDiscussions?: number;
  numUpvotes?: number;
  numLikes?: number;
  numFollowers?: number;
  numFollowing?: number;
  numUsers?: number;
  plan?: string;
  orgs?: { id?: string; name: string; fullname?: string; avatarUrl?: string }[];
  createdAt?: string;
}
export interface Paper {
  title?: string;
  summary?: string;
  thumbnail?: string;
  publishedAt?: string;
  numComments?: number;
  submittedBy?: { user?: string; fullname?: string; avatarUrl?: string; name?: string };
  organization?: { name?: string; fullname?: string; avatar?: string };
  mediaUrls?: string[];
  paper: {
    id: string;
    title: string;
    summary?: string;
    ai_summary?: string;
    ai_keywords?: string[];
    upvotes?: number;
    publishedAt?: string;
    submittedOnDailyAt?: string;
    githubRepo?: string;
    githubStars?: number;
    projectPage?: string;
    authors?: {
      name: string;
      hidden?: boolean;
      user?: { user?: string; avatarUrl?: string; fullname?: string };
    }[];
  };
}
export interface Collection {
  slug: string;
  title: string;
  description?: string;
  lastUpdated?: string;
  gating?: boolean;
  theme?: string;
  private?: boolean;
  upvotes?: number;
  owner?: { name?: string; avatarUrl?: string; fullname?: string };
  items?: (ListedModel &
    ListedDataset &
    ListedSpace & { type: 'model' | 'dataset' | 'space' | 'paper'; title?: string })[];
  numberItems?: number;
}
export interface QuickSearch {
  models?: { id: string; trendingWeight?: number; authorData?: AuthorData }[];
  modelsCount?: number;
  datasets?: { id: string }[];
  datasetsCount?: number;
  spaces?: { id: string; emoji?: string; title?: string }[];
  spacesCount?: number;
  orgs?: { name: string; fullname?: string; avatarUrl?: string }[];
  users?: { user: string; fullname?: string; avatarUrl?: string }[];
  papers?: { id: string; title?: string; _id?: string }[];
  collections?: { slug?: string; title?: string; owner?: string }[];
}

export const apiOf = (type: RepoType, id: string): string => `/api/${type}s/${id}`;
export const EXTRAS =
  '?expand[]=baseModels&expand[]=childrenModelCount&expand[]=downloadsAllTime&expand[]=evalResults&expand[]=inferenceProviderMapping';
export const time = (iso: string | undefined): number => (iso ? Date.parse(iso) || 0 : 0);
