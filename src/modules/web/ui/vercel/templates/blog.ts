import { nextProject } from './next-files';
import type { Template } from './types';

export const blog: Template = {
  id: 'blog-starter',
  name: 'Blog Starter',
  description: 'Next.js with posts in one file, a page per post and an RSS feed.',
  framework: 'Next.js',
  useCase: 'Blog',
  env: [],
  tint: ['#fffdf8', '#b4482c'],
  files: {
    ...nextProject('blog-starter'),
    '/app/layout.tsx': `import type { Metadata } from 'next';
import Link from 'next/link';
import { site } from '@/lib/site';
import './globals.css';

export const metadata: Metadata = {
  title: { default: site.name, template: \`%s | \${site.name}\` },
  description: site.description
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header><Link href="/">{site.name}</Link><a href="/feed.xml">RSS</a></header>
        {children}
        <footer>Written by {site.author}. <a href={\`mailto:\${site.email}\`}>{site.email}</a></footer>
      </body>
    </html>
  );
}
`,
    '/app/globals.css': `:root { --ink: #221c18; --soft: #6f645b; --line: #e6ddd0; --accent: #b4482c; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 660px; padding: 0 24px 64px; background: #fffdf8; color: var(--ink); font: 19px/1.65 Charter, 'Iowan Old Style', Georgia, serif; }
header { display: flex; justify-content: space-between; padding: 28px 0 56px; font-weight: 600; }
header a { color: inherit; text-decoration: none; }
header a:last-child { color: var(--soft); font-weight: 400; }
h1 { font-size: clamp(32px, 7vw, 46px); line-height: 1.12; letter-spacing: -0.02em; margin: 0 0 12px; text-wrap: balance; }
time { color: var(--soft); font-size: 16px; }
.posts { list-style: none; padding: 0; margin: 40px 0 0; }
.posts li { border-top: 1px solid var(--line); padding: 22px 0; }
.posts a { color: inherit; text-decoration: none; font-size: 23px; font-weight: 600; line-height: 1.3; }
.posts a:hover { color: var(--accent); }
.posts p { margin: 6px 0 0; color: var(--soft); }
article a { color: var(--accent); }
article p { margin: 1.1em 0; }
footer { border-top: 1px solid var(--line); margin-top: 64px; padding-top: 20px; font-size: 16px; color: var(--soft); }
footer a { color: inherit; }
`,
    '/app/page.tsx': `import Link from 'next/link';
import { posts } from '@/lib/posts';
import { day, site } from '@/lib/site';

export default function Home() {
  return (
    <main>
      <h1>{site.headline}</h1>
      <ul className="posts">
        {posts.map((post) => (
          <li key={post.slug}>
            <Link href={\`/posts/\${post.slug}\`}>{post.title}</Link>
            <p>{post.summary}</p>
            <time dateTime={post.date}>{day(post.date)}</time>
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
    '/app/posts/[slug]/page.tsx': `import { notFound } from 'next/navigation';
import { posts } from '@/lib/posts';
import { day } from '@/lib/site';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return posts.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const post = posts.find((p) => p.slug === slug);
  return { title: post?.title, description: post?.summary };
}

export default async function Post({ params }: Props) {
  const { slug } = await params;
  const post = posts.find((p) => p.slug === slug);
  if (!post) notFound();
  return (
    <main>
      <article>
        <h1>{post.title}</h1>
        <time dateTime={post.date}>{day(post.date)}</time>
        {post.body.trim().split(/\\n\\s*\\n/).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </article>
    </main>
  );
}
`,
    '/app/feed.xml/route.ts': `import { posts } from '@/lib/posts';
import { site } from '@/lib/site';

const escape = (text: string) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export function GET(request: Request) {
  const { origin } = new URL(request.url);
  const items = posts.map((post) => \`<item><title>\${escape(post.title)}</title><link>\${origin}/posts/\${post.slug}</link><pubDate>\${new Date(post.date).toUTCString()}</pubDate><description>\${escape(post.summary)}</description></item>\`);
  return new Response(
    \`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>\${escape(site.name)}</title><link>\${origin}</link><description>\${escape(site.description)}</description>\${items.join('')}</channel></rss>\`,
    { headers: { 'content-type': 'application/xml; charset=utf-8' } }
  );
}
`,
    '/lib/site.ts': `export const site = {
  name: 'Notes',
  author: 'Your name',
  email: 'hello@example.com',
  headline: 'What I learned while building things',
  description: 'Short posts about software, written when there is something to say.'
};

export const day = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
`,
    '/lib/posts.ts': `export interface Post { slug: string; title: string; date: string; summary: string; body: string }

/** Newest first. Paragraphs are separated by an empty line. */
export const posts: Post[] = [
  {
    slug: 'smallest-useful-version',
    title: 'Ship the smallest version somebody would miss',
    date: '2026-12-14',
    summary: 'A test for when to stop cutting features.',
    body: \`
Cutting scope is easy to agree with and hard to do, because every feature has somebody who argues for it.

The question that works for me: if we turned this off a week after launch, would one person write to us? If nobody would, it can wait. If somebody would, it belongs in the first version, even when it is small and dull.

The answer is often surprising. People write about the export button, not about the dashboard.
\`
  },
  {
    slug: 'read-the-logs',
    title: 'Read your logs before your charts',
    date: '2026-11-30',
    summary: 'Ten requests tell you more than an average.',
    body: \`
Averages hide the visitor who tried the form four times.

Once a week I open the raw log and follow ten people from their first request to their last. It takes twenty minutes and has started almost every fix that mattered.
\`
  }
];
`,
    '/README.md': `# Blog starter\n\nPosts are in \`lib/posts.ts\`, the name of the blog in \`lib/site.ts\`. The feed is at \`/feed.xml\`.\n`
  }
};
