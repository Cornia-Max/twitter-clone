import { nextProject } from './next-files';
import type { Template } from './types';

export const api: Template = {
  id: 'nextjs-boilerplate',
  name: 'Next.js Boilerplate',
  description: 'App Router with a page and two API routes: a guestbook you can write into.',
  framework: 'Next.js',
  useCase: 'Starter',
  env: [],
  tint: ['#0b0b0c', '#ededed'],
  files: {
    ...nextProject('nextjs-boilerplate'),
    '/app/layout.tsx': `import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Guestbook', description: 'A page, two API routes and nothing else.' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
`,
    '/app/globals.css': `:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 48px 20px; background: light-dark(#fafafa, #0b0b0c); color: light-dark(#18181a, #ededed); font: 16px/1.6 'Helvetica Neue', Arial, sans-serif; }
main { width: 100%; max-width: 520px; }
h1 { font-size: 40px; letter-spacing: -0.03em; line-height: 1.1; margin: 0; }
code { font-family: Menlo, Consolas, monospace; font-size: 0.88em; }
form { display: flex; gap: 8px; margin: 28px 0 12px; }
input, button { font: inherit; padding: 10px 14px; border-radius: 8px; border: 1px solid light-dark(#d5d5d8, #333338); background: transparent; color: inherit; min-width: 0; }
input { flex: 1; }
button { background: light-dark(#18181a, #ededed); color: light-dark(#fff, #0b0b0c); font-weight: 600; cursor: pointer; }
ul { list-style: none; padding: 0; margin: 0; }
li { padding: 12px 0; border-top: 1px solid light-dark(#e4e4e7, #26262a); }
`,
    '/app/page.tsx': `import { Guestbook } from '@/components/guestbook';

export default function Home() {
  return (
    <main>
      <h1>Guestbook</h1>
      <p>Edit <code>app/page.tsx</code> and push to see your change here.</p>
      <Guestbook />
    </main>
  );
}
`,
    '/components/guestbook.tsx': `'use client';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

interface Entry { id: number; text: string }

export function Guestbook() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/entries').then((r) => r.json()).then(setEntries, () => setError('The entries could not be loaded.'));
  }, []);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const response = await fetch('/api/entries', { method: 'POST', body: JSON.stringify({ text: new FormData(form).get('text') }) });
    const data = await response.json();
    if (!response.ok) return setError(data.error);
    setError('');
    setEntries(data);
    form.reset();
  };

  return (
    <>
      <form onSubmit={add}><input name="text" aria-label="Your entry" placeholder="Say hello" required maxLength={200} /><button>Sign</button></form>
      {error && <p role="alert">{error}</p>}
      <ul>{entries.map((entry) => <li key={entry.id}>{entry.text}</li>)}</ul>
    </>
  );
}
`,
    '/app/api/hello/route.ts': `export function GET() {
  return Response.json({ message: 'Hello from a function', time: new Date().toISOString() });
}
`,
    '/app/api/entries/route.ts': `// Lives as long as the function instance. Put a database here to keep entries for good.
const entries: { id: number; text: string }[] = [];

export function GET() {
  return Response.json(entries);
}

export async function POST(request: Request) {
  const { text } = await request.json();
  if (typeof text !== 'string' || !text.trim()) return Response.json({ error: 'Write something first.' }, { status: 400 });
  entries.unshift({ id: Date.now(), text: text.trim().slice(0, 200) });
  console.log('guestbook entry', entries.length);
  return Response.json(entries);
}
`,
    '/README.md': `# Next.js boilerplate\n\n- \`app/page.tsx\` the page\n- \`app/api/entries/route.ts\` GET and POST\n- \`app/api/hello/route.ts\` the smallest possible route\n`
  }
};
