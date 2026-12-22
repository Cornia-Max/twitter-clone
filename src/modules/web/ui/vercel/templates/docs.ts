import { nextProject } from './next-files';
import type { Template } from './types';

export const docs: Template = {
  id: 'documentation',
  name: 'Documentation',
  description: 'Next.js docs site with a sidebar, search, and code samples that copy.',
  framework: 'Next.js',
  useCase: 'Documentation',
  env: [],
  tint: ['#ffffff', '#0f62c4'],
  files: {
    ...nextProject('documentation'),
    '/app/layout.tsx': `import type { Metadata } from 'next';
import { Sidebar } from '@/components/sidebar';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Documentation', template: '%s | Documentation' },
  description: 'How to install, configure and use the project.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Sidebar /><main>{children}</main></body>
    </html>
  );
}
`,
    '/app/globals.css': `:root { color-scheme: light dark; --page: light-dark(#fff, #101418); --side: light-dark(#f5f7f9, #161b21); --ink: light-dark(#1a2430, #e4e9ee); --soft: light-dark(#5a6774, #97a3af); --line: light-dark(#dfe5ea, #2a323b); --accent: light-dark(#0f62c4, #6cb0ff); }
* { box-sizing: border-box; }
body { margin: 0; display: grid; grid-template-columns: 264px 1fr; min-height: 100vh; background: var(--page); color: var(--ink); font: 16px/1.65 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
aside { background: var(--side); border-right: 1px solid var(--line); padding: 24px 16px; }
aside strong { display: block; padding: 0 8px 16px; font-size: 18px; }
aside input { width: 100%; font: inherit; font-size: 15px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--page); color: inherit; margin-bottom: 16px; }
aside a { display: block; padding: 6px 8px; border-radius: 6px; color: var(--soft); text-decoration: none; }
aside a:hover { color: var(--ink); }
aside a[aria-current] { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); font-weight: 600; }
aside p { padding: 0 8px; color: var(--soft); }
main { padding: 48px clamp(20px, 6vw, 72px) 80px; max-width: 860px; min-width: 0; }
h1 { font-size: 38px; line-height: 1.15; letter-spacing: -0.02em; margin: 0 0 12px; }
h2 { font-size: 23px; margin: 40px 0 8px; }
main > p:first-of-type { font-size: 19px; color: var(--soft); }
.code { position: relative; margin: 16px 0; }
pre { margin: 0; overflow-x: auto; padding: 16px; border-radius: 8px; border: 1px solid var(--line); background: var(--side); font: 14px/1.6 Menlo, Consolas, monospace; }
.code button { position: absolute; top: 8px; right: 8px; font: inherit; font-size: 13px; padding: 3px 10px; border-radius: 5px; border: 1px solid var(--line); background: var(--page); color: var(--soft); cursor: pointer; }
.next { display: flex; justify-content: space-between; margin-top: 56px; padding-top: 20px; border-top: 1px solid var(--line); }
.next a { color: var(--accent); text-decoration: none; }
@media (max-width: 720px) { body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; } aside { border-right: 0; border-bottom: 1px solid var(--line); } }
`,
    '/app/page.tsx': `import { Article } from '@/components/article';
import { pages } from '@/lib/pages';

export default function Home() {
  return <Article page={pages[0]} />;
}
`,
    '/app/docs/[slug]/page.tsx': `import { notFound } from 'next/navigation';
import { Article } from '@/components/article';
import { pages } from '@/lib/pages';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return { title: pages.find((p) => p.slug === slug)?.title };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const page = pages.find((p) => p.slug === slug);
  if (!page) notFound();
  return <Article page={page} />;
}
`,
    '/components/article.tsx': `import Link from 'next/link';
import { Code } from './code';
import { hrefOf, pages } from '@/lib/pages';
import type { DocPage } from '@/lib/pages';

export function Article({ page }: { page: DocPage }) {
  const at = pages.indexOf(page);
  const [before, after] = [pages[at - 1], pages[at + 1]];
  return (
    <article>
      <h1>{page.title}</h1>
      <p>{page.intro}</p>
      {page.sections.map((section) => (
        <section key={section.title}>
          <h2>{section.title}</h2>
          <p>{section.text}</p>
          {section.code && <Code text={section.code} />}
        </section>
      ))}
      <nav className="next">
        {before ? <Link href={hrefOf(before)}>{before.title}</Link> : <span />}
        {after && <Link href={hrefOf(after)}>{after.title}</Link>}
      </nav>
    </article>
  );
}
`,
    '/components/code.tsx': `'use client';
import { useState } from 'react';

export function Code({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return <div className="code"><pre><code>{text}</code></pre><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>;
}
`,
    '/components/sidebar.tsx': `'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { hrefOf, pages } from '@/lib/pages';

const textOf = (page: (typeof pages)[number]) =>
  [page.title, page.intro, ...page.sections.flatMap((s) => [s.title, s.text])].join(' ').toLowerCase();

export function Sidebar() {
  const path = usePathname();
  const [query, setQuery] = useState('');
  const found = pages.filter((page) => textOf(page).includes(query.trim().toLowerCase()));
  return (
    <aside>
      <strong>Documentation</strong>
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search" />
      {found.map((page) => <Link key={page.slug} href={hrefOf(page)} aria-current={path === hrefOf(page) ? 'page' : undefined}>{page.title}</Link>)}
      {!found.length && <p>Nothing found for "{query}".</p>}
    </aside>
  );
}
`,
    '/lib/pages.ts': `export interface DocPage {
  slug: string;
  title: string;
  intro: string;
  sections: { title: string; text: string; code?: string }[];
}

export const pages: DocPage[] = [
  {
    slug: 'introduction',
    title: 'Introduction',
    intro: 'What the project does, in two sentences. Replace this text in lib/pages.ts.',
    sections: [
      { title: 'Before you start', text: 'You need Node.js 20 or newer and an API key from your account page.' },
      { title: 'First call', text: 'Send one request to see that the key works.', code: "curl https://api.example.com/v1/items \\\\\\n  -H 'Authorization: Bearer $API_KEY'" }
    ]
  },
  {
    slug: 'installation',
    title: 'Installation',
    intro: 'Add the client to a project you already have.',
    sections: [
      { title: 'Install', text: 'The client has no dependencies.', code: 'npm install @example/client' },
      { title: 'Configure', text: 'Read the key from the environment. Never put it into code that runs in a browser.', code: "import { Client } from '@example/client';\\n\\nconst client = new Client({ apiKey: process.env.API_KEY });" }
    ]
  },
  {
    slug: 'errors',
    title: 'Errors',
    intro: 'Every failed request has a status, a code and a message you can show.',
    sections: [
      { title: 'Rate limits', text: 'Status 429 means too many requests. Wait for the number of seconds in the Retry-After header.' },
      { title: 'Wrong key', text: 'Status 401 means that the key is missing, was deleted, or belongs to another account.' }
    ]
  }
];

export const hrefOf = (page: DocPage) => (page === pages[0] ? '/' : \`/docs/\${page.slug}\`);
`,
    '/README.md': `# Documentation\n\nAll pages are in \`lib/pages.ts\`. The first one is the home page.\n`
  }
};
