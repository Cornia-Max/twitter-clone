import { getApi } from '../../data/client';
import { personOfApi } from '../../data/source';
import { changeOf } from '../../engine/changes';
import { commentCount } from '../../engine/threads';
import { github, threadsOf } from '../../engine/state';
import type { ApiIssue, ApiSearch } from '../../data/api';
import type { RepoView } from '../../data/source';
import type { Label, Person, Thread, ThreadState } from '../../engine/types';

export interface ThreadRow {
  id: string;
  num: number;
  kind: 'issue' | 'pull';
  title: string;
  author: Person;
  at: number;
  updatedAt: number;
  state: ThreadState;
  notPlanned?: boolean;
  draft?: boolean;
  labels: Label[];
  comments: number;
  assigned?: boolean;
  pinned?: boolean;
  text?: string;
}
export const rowOf = (thread: Thread): ThreadRow => {
  const known = github.get().repos[thread.repo]?.labels ?? [];
  return {
    ...thread,
    notPlanned: thread.reason === 'not_planned' || thread.reason === 'duplicate',
    draft: thread.pull?.draft,
    labels: thread.labels.map(
      (name) =>
        known.find((l) => l.name === name) ?? {
          name,
          color: thread.colors?.[name] ?? 'ededed',
          description: ''
        }
    ),
    comments: commentCount(thread),
    text: thread.events.map(({ text }) => text ?? '').join('\n')
  };
};
export const rowOfApi = (issue: ApiIssue, repo: string): ThreadRow => ({
  id: `${repo}#${issue.number}`,
  num: issue.number,
  kind: issue.pull_request ? 'pull' : 'issue',
  title: issue.title,
  author: personOfApi(issue.user),
  at: Date.parse(issue.created_at),
  updatedAt: Date.parse(issue.created_at),
  state: issue.pull_request?.merged_at ? 'merged' : issue.state,
  notPlanned: issue.state_reason === 'not_planned' || issue.state_reason === 'duplicate',
  draft: issue.draft,
  labels: issue.labels.map(({ name, color, description }) => ({
    name,
    color,
    description: description ?? ''
  })),
  comments: issue.comments
});

/** "is:issue state:open label:bug crash" */
export interface Query {
  state?: 'open' | 'closed';
  label: string[];
  author?: string;
  assigned?: boolean;
  sort?: string;
  words: string;
}
export function parseQuery(text: string): Query {
  const query: Query = { label: [], words: '' };
  query.words = text
    .replace(/(\w+):("[^"]*"|\S+)/g, (all, key: string, raw: string) => {
      const value = raw.replace(/"/g, '');
      if ((key === 'state' || key === 'is') && /^(open|closed)$/.test(value))
        query.state = value as 'open' | 'closed';
      else if (key === 'is' || key === 'type') return '';
      else if (key === 'label') query.label.push(value);
      else if (key === 'author') query.author = value;
      else if (key === 'assignee') query.assigned = true;
      else if (key === 'sort') query.sort = value;
      else return all;
      return '';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return query;
}
/** Replaces one part of the query, or takes it out. */
export function withPart(text: string, key: string, value: string | null): string {
  const clean = text
    .replace(new RegExp(`(^|\\s)${key}:("[^"]*"|\\S+)`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (value === null) return clean;
  return `${clean} ${key}:${/\s/.test(value) ? `"${value}"` : value}`.trim();
}

const SORTS: Record<string, (a: ThreadRow, b: ThreadRow) => number> = {
  'created-asc': (a, b) => a.at - b.at,
  'comments-desc': (a, b) => b.comments - a.comments,
  'updated-desc': (a, b) => b.updatedAt - a.updatedAt
};
export function filterRows(rows: ThreadRow[], query: Query): ThreadRow[] {
  const words = query.words.toLowerCase();
  return rows
    .filter(
      (row) =>
        (!query.state || (query.state === 'open') === (row.state === 'open')) &&
        query.label.every((name) =>
          row.labels.some((label) => label.name.toLowerCase() === name.toLowerCase())
        ) &&
        (!query.author || row.author.login.toLowerCase() === query.author.toLowerCase()) &&
        (!query.assigned || row.assigned) &&
        (!words || `${row.title}\n${row.text ?? ''}`.toLowerCase().includes(words))
    )
    .sort(SORTS[query.sort ?? ''] ?? ((a, b) => b.at - a.at));
}

export interface ThreadPageData {
  rows: ThreadRow[];
  /** Totals over the whole project, where they are known. */
  open?: number;
  closed?: number;
  offline?: boolean;
}
const PER_PAGE = 25;
/** Issues of a real project, newest first, with what the player wrote there on top. */
export async function loadThreads(
  repo: RepoView,
  kind: 'issue' | 'pull',
  query: Query
): Promise<ThreadPageData> {
  const all = threadsOf(changeOf(repo.fullName)?.key ?? repo.fullName.toLowerCase());
  const mine = new Set(all.map(({ num }) => num));
  const local = all
    .filter((thread) => thread.kind === kind)
    .map(rowOf);
  const search = (state: string): string =>
    `/search/issues?per_page=${PER_PAGE}&q=${encodeURIComponent(
      [
        `repo:${repo.fullName}`,
        `is:${kind === 'pull' ? 'pr' : 'issue'}`,
        `state:${state}`,
        ...query.label.map((name) => `label:"${name}"`),
        query.author && `author:${query.author}`,
        query.words
      ]
        .filter(Boolean)
        .join(' ')
    )}&sort=${query.sort?.startsWith('comments') ? 'comments' : query.sort?.startsWith('updated') ? 'updated' : 'created'}`;
  const state = query.state ?? 'open';
  const { data } = await getApi<ApiSearch<ApiIssue>>(search(state));
  const plain = data
    ? null
    : (await getApi<ApiIssue[]>(`/repos/${repo.fullName}/issues?state=${state}&per_page=100`)).data;
  const remote = (data?.items ?? plain ?? [])
    .map((issue) => rowOfApi(issue, repo.fullName))
    // One that somebody of the house took in hand goes on here.
    .filter((row) => row.kind === kind && !mine.has(row.num));
  return {
    rows: [...filterRows(local, query), ...(data ? remote : filterRows(remote, query))],
    open: state === 'open' ? data?.total_count : undefined,
    closed: state === 'closed' ? data?.total_count : undefined,
    offline: !data && !plain
  };
}
